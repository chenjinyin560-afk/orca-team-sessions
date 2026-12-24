/**
 * The server is started anew. It ends in the middle: as a program of its own, killed at the very moment. No question is lost, no answer either,
 * and neither is there twice.
 */
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { createRecords } from '../feishu/bot/records.mjs'
import { Store } from '../store.mjs'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { teamServer } from './team-server.mjs'

const team = teamServer({}, { started: false })
const play = botTeam(team, { isProgram: true })

async function group({ hands = false } = {}) {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  const bot = await play.bot(li)
  return { li, wang, orders, bot, chat: await bot.group('订单群', [li, wang], { session: orders, hands }) }
}
const isAnswer = ({ method, path, body }) => method === 'POST' && /\/reply$/.test(path) && body.content.includes('答：')

// Against: a newer version on the data of the first one that was given to people.
test('the tables are from the first version: what was connected there still is, and has what came later as it is meant to be for them', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'feishu-bots-'))
  const file = path.join(folder, 'team-sessions.db')
  new Store(file).close()
  const old = new DatabaseSync(file)
  old.exec(`
    CREATE TABLE feishu_bot_ties (id INTEGER PRIMARY KEY AUTOINCREMENT, place_id TEXT NOT NULL, thread_id TEXT NOT NULL DEFAULT '', session_id TEXT NOT NULL, session_title TEXT, session_owner TEXT, tied_by TEXT, hands INTEGER NOT NULL DEFAULT 0, UNIQUE (place_id, thread_id));
    INSERT INTO feishu_bot_ties (place_id, session_id, session_title, tied_by) VALUES ('p1', 's1', '订单', 'li')`)
  old.close()
  for (const start of ['the first', 'the second']) {
    const store = new Store(file)
    const records = createRecords(store)
    if (start === 'the first') {
      records.addBot({ id: 'b1', name: '小助手', madeBy: 'li' })
      records.addPlace({ id: 'p1', botId: 'b1', kind: 'group', chatId: 'c1', reply: 'thread', style: 'plain', head: '', color: 'blue' })
    }
    const { sessionId, sessionTitle, tiedBy, hands, asksFirst } = records.place('p1')
    assert.deepEqual({ sessionId, sessionTitle, tiedBy, hands, asksFirst }, { sessionId: 's1', sessionTitle: '订单', tiedBy: 'li', hands: false, asksFirst: false }, start)
    store.close()
  }
  await rm(folder, { recursive: true })
})

// Against: 14 of the first review.
test('it ends right after Feishu was told that a question was heard, and before anything was done with it: the question is answered all the same, once', async () => {
  const { wang, bot, chat, orders } = await group()
  const first = bot.asks(wang, chat, '先说一句')
  await bot.answered(first)
  // What somebody quotes is fetched first, and there it stands when the server ends.
  const fetching = play.feishu.hold(({ method, path }) => method === 'GET' && path.endsWith(`/messages/${first.id}`))
  const asked = bot.asks(wang, chat, '签收以后就断了', { quotes: first })
  await Promise.all([fetching.reached, asked.heard])
  await play.dies()
  fetching.release()
  await play.starts()
  assert.equal(await bot.answered(asked), '「订单」答：签收以后就断了')
  await play.never(() => bot.answers(asked).length > 1)
  assert.equal(orders.copies.filter(({ text }) => text.startsWith('签收以后就断了')).length, 1)
})

// Against: 14 of the first review.
test('a question comes while it is not there: Feishu tells of it once more, and it is answered', async () => {
  const { wang, bot, chat } = await group()
  await play.dies()
  const asked = bot.asks(wang, chat, '没人在的时候问的')
  await play.starts()
  assert.equal(await bot.answered(asked), '「订单」答：没人在的时候问的')
})

for (const [when, isThere] of [['and Feishu had it', true], ['and Feishu never got it', false]]) {
  // Against: 14 of the first review.
  test(`it ends while the answer is on its way, ${when}: after that the answer stands there, once`, async () => {
    const { li, wang, bot, chat } = await group()
    const sending = play.feishu.hold(isAnswer)
    const asked = bot.asks(wang, chat, '发到一半断了')
    await sending.reached
    assert.equal((await bot.page(li)).log[0].how, 'unsent', 'it is not called answered as long as Feishu has not said so')
    await play.dies()
    if (isThere) {
      sending.release()
      await play.soon(() => bot.answers(asked).length === 1)
    }
    await play.starts()
    assert.equal(await bot.answered(asked), '「订单」答：发到一半断了')
    await play.soon(async () => (await bot.page(li)).log[0].how === 'ok')
    assert.equal(bot.answers(asked).length, 1)
  })
}

// Against: 14 of the first review.
test('it ends while the agent is at work in the session: its answer is found there afterwards, and gets back to where it was asked', async () => {
  const { wang, bot, chat, orders } = await group({ hands: true })
  orders.holds()
  const asked = bot.asks(wang, chat, '做到一半断了')
  await play.soon(() => orders.heard.length === 1)
  await play.dies()
  await play.starts()
  orders.goesOn()
  assert.equal(await bot.answered(asked), '「订单」答：做到一半断了')
  assert.equal(orders.heard.length, 1, 'it was not asked a second time')
})

// Against: what the first hand-over says is to be tested.
test('it ends while a copy looks something up: that cannot be waited for any more, and whoever asked hears so', async () => {
  const { wang, bot, chat, orders } = await group()
  orders.holds()
  const asked = bot.asks(wang, chat, '副本答到一半断了')
  await play.soon(() => orders.copies.length === 1)
  await play.dies()
  await play.starts()
  await play.soon(() => bot.says(asked).some((said) => said.includes('团队服务器刚刚重启')))
  orders.goesOn()
  await play.never(() => bot.answers(asked).length > 0)
})

// Against: 15 of the first review.
test('it ends while somebody answers in their own name: that is there once, and is done with', async () => {
  const { li, wang, bot, chat } = await group()
  const asked = bot.asks(wang, chat, '答错的那句')
  await bot.answered(asked)
  bot.asks(wang, chat, '不对，其实是另一个', { quotes: bot.answerTo(asked) })
  const { id } = await play.soon(async () => (await li.link.call('GET', '/api/feishu/bot/todo')).wrong[0])
  const sending = play.feishu.hold(({ body }) => String(body?.content).includes('本人：'))
  const answering = li.link.call('POST', `/api/feishu/bot/asks/${id}/answer-back`, { text: '我看过了，是另一个' }).catch(() => 'the server is gone')
  await sending.reached
  await play.dies()
  sending.release()
  assert.equal(await answering, 'the server is gone')
  await play.starts()
  await play.soon(async () => (await li.link.call('GET', '/api/feishu/bot/todo')).wrong.length === 0)
  assert.equal(bot.says(asked).filter((said) => said.includes('小李 本人：我看过了，是另一个')).length, 1)
})
