/** What 消息 in the panel is made of: every group and private chat of somebody's bots, what was asked there last, and what of it they have not read. */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { test } from 'node:test'
import { now, pass } from '../clock.mjs'
import { botTeam } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const chatsOf = async (who) => (await who.link.call('GET', '/api/feishu/bot/all')).chats
const askedIn = (who, place) => who.link.call('GET', `/api/feishu/bot/places/${place}/asks`)

/** 小李 has a bot that a session of theirs answers for, in a group with 小王, who is in the team, and 小陈, who is not. */
async function scene() {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const guest = play.feishu.person('小陈')
  const orders = await li.session('订单', { isHere: true })
  const bot = await play.bot(li)
  await bot.binds(orders)
  const chat = await bot.group('订单群', [li, wang])
  chat.people.add(guest)
  const line = async (name = '订单群') => (await chatsOf(li)).find((one) => one.name === name || one.who?.name === name)
  return { li, wang, guest, orders, bot, chat, line }
}

test('27 号：a line for each group and private chat: who answers there, what was asked last and what became of it, and how much is new', async () => {
  const { li, wang, guest, bot, chat, line } = await scene()
  assert.deepEqual([(await line()).last, (await line()).unseen], [null, 0])
  await bot.answered(bot.asks(wang, chat, '第一句'))
  pass(60_000)
  await bot.answered(bot.asks(guest, chat, '第二句'))
  await bot.answered(bot.asks(guest, null, '私聊的'))
  const { last, unseen, follows, answerer, people, canAct } = await line()
  assert.deepEqual([last.words, last.name, last.how, unseen, follows, people, canAct], ['第二句', '小陈', 'ok', 2, true, 3, false])
  assert.equal(answerer.isMine, true)
  assert.deepEqual([(await line('小陈')).kind, (await line('小陈')).last.words, (await line('小陈')).unseen], ['own', '私聊的', 1])
  await bot.answered(bot.asks(li, chat, '自己问的'))
  assert.deepEqual([(await line()).last.words, (await line()).unseen], ['自己问的', 2], 'what its owner asked is nothing new to them')
})

test('27 号：it was read until one of them: that and what is before it is not new any more, what comes after is; also after a new start of the server', async () => {
  const { li, wang, bot, chat, line } = await scene()
  await bot.answered(bot.asks(wang, chat, '看过的'))
  const { id, last } = await line()
  pass(60_000)
  await bot.answered(bot.asks(wang, chat, '后来的'))
  await li.link.call('PUT', `/api/feishu/bot/places/${id}/seen`, { until: last.at })
  assert.equal((await line()).unseen, 1)
  await li.link.call('PUT', `/api/feishu/bot/places/${id}/seen`, { until: (await line()).last.at })
  await li.link.call('PUT', `/api/feishu/bot/places/${id}/seen`, { until: last.at })
  assert.equal((await line()).unseen, 0, 'an older word of it does not take it back')
  await li.link.call('PUT', `/api/feishu/bot/places/${id}/seen`, { until: now() + 24 * 3_600_000 })
  pass(60_000)
  await bot.answered(bot.asks(wang, chat, '再后来的'))
  assert.equal((await line()).unseen, 1, 'nobody has read what was not asked yet')
  await play.startsAnew()
  assert.equal((await line()).unseen, 1)
})

test('20 号：nobody else reads of it, an administrator neither: not the lines, not what was asked, and nobody else says that it was read', async () => {
  const { li, wang, bot, chat, line } = await scene()
  await bot.answered(bot.asks(wang, chat, '群里问的'))
  const { id } = await line()
  assert.deepEqual(await chatsOf(wang), [])
  await assert.rejects(askedIn(wang, id), refused('not_found'))
  await assert.rejects(wang.link.call('PUT', `/api/feishu/bot/places/${id}/seen`, { until: now() }), refused('not_found'))
  assert.equal((await line()).unseen, 1)
  assert.equal((await askedIn(li, id))[0].answer, '「订单」答：群里问的')
})

// Against: a line in the list with words that were nowhere once it was opened.
test('nobody answered when it was asked, in a group and in private: both stand there, and once a session is chosen each is sent once more', async () => {
  const { li, wang, guest, orders, bot, chat, line } = await scene()
  await li.link.call('DELETE', `/api/feishu/bot/one/${bot.id}/bound`)
  const [asked, alone] = [bot.asks(wang, chat, '没人答的时候问的'), bot.asks(guest, null, '私聊里没人答的时候问的')]
  await play.soon(async () => (await line()).last?.how === 'left' && (await line('小陈'))?.last?.how === 'left')
  const [group, own] = [await askedIn(li, (await line()).id), await askedIn(li, (await line('小陈')).id)]
  assert.deepEqual([group[0].words, group[0].answerer, own[0].words], ['没人答的时候问的', null, '私聊里没人答的时候问的'])
  await bot.binds(orders)
  for (const [message, { id }] of [[asked, group[0]], [alone, own[0]]]) {
    await assert.rejects(wang.link.call('POST', `/api/feishu/bot/asks/${id}/again`, { isTied: true }))
    await li.link.call('POST', `/api/feishu/bot/asks/${id}/again`, { isTied: true })
    assert.equal(await bot.answered(message), `「订单」答：${message.words}`)
  }
  await assert.rejects(li.link.call('POST', `/api/feishu/bot/asks/${group[0].id}/again`, { isTied: true }), refused('settled'))
})

test('the server is another version than before: what was asked until then counts as read', async () => {
  const { wang, bot, chat, line } = await scene()
  await bot.answered(bot.asks(wang, chat, '换服务器以前问的'))
  await team.end()
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  db.exec('ALTER TABLE feishu_bot_places DROP COLUMN seen_at')
  db.close()
  pass(1_000)
  await team.start()
  assert.equal((await line()).unseen, 0)
  await play.soon(async () => (await bot.page()).state.is === 'online' && !(await line()).answerer.isAway)
  await bot.answered(bot.asks(wang, chat, '换了以后问的'))
  assert.equal((await line()).unseen, 1)
})
