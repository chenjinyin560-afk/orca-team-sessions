/**
 * An agent waits for its owner, who is not at their computer: they hear so in their own private chat, of the sessions that
 * answer in Feishu, and of the others only once they want that. Nobody else hears it, and nobody can say yes there.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pass } from '../clock.mjs'
import { botTeam, FOR_NOBODY } from './feishu-bots.mjs'
import { teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const MINUTE = 60_000

async function sessions() {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const [inGroup, inPrivate, own] = [await li.session('群里的'), await li.session('私聊选的'), await li.session('只有我能看的', { access: FOR_NOBODY })]
  const bot = await play.bot(li)
  const chat = await bot.group('订单群', [li, wang], { session: inGroup })
  await bot.privately(li, inPrivate)
  return { li, wang, bot, chat, inGroup, inPrivate, own }
}
const told = (bot, who) => play.feishu.messagesIn(play.feishu.privateChat(bot.app, who.person))
const isTold = (bot, who, title) => told(bot, who).some((said) => said.includes(`「${title}」等你批准`))
const wants = (who, isOn) => who.link.call('PUT', '/api/feishu/bot/me/tells-all', { isOn })

// Against: what the first hand-over says is to be tested.
test('sessions that answer in Feishu wait for their owner: after a minute they are told, with the whole command, and nobody else is', async () => {
  const { li, wang, bot, chat, inGroup, inPrivate } = await sessions()
  await inGroup.waitsForOwner('rm -r build && npm ci')
  await inPrivate.waitsForOwner('git push')
  await play.soon(() => isTold(bot, li, '群里的') && isTold(bot, li, '私聊选的'))
  assert.ok(told(bot, li).some((said) => said.includes('rm -r build && npm ci')))
  assert.ok(!told(bot, wang).concat(play.feishu.messagesIn(chat)).some((said) => said.includes('rm -r build')))
  const card = play.feishu.privateChat(bot.app, li.person).messages.find((message) => play.feishu.wordsOf(message).includes('rm -r build'))
  assert.deepEqual(play.feishu.buttonsOf(card), [], 'only Orca itself takes a yes')
  assert.match(play.feishu.wordsOf(card), /在 Orca 里点/)
  await inGroup.is('idle')
  await play.soon(() => play.feishu.wordsOf(card).includes('已经处理过了'))
})

// Against: 4 of the review of the manuals.
test('any other session: nothing of it goes to Feishu before its owner has turned that on, and nothing any more once they have turned it off', async () => {
  const { li, bot, own } = await sessions()
  await own.waitsForOwner('谁也不该看到的命令')
  pass(5 * MINUTE)
  await play.never(() => told(bot, li).some((said) => said.includes('只有我能看的') || said.includes('谁也不该看到的命令')))
  assert.equal((await li.link.call('GET', '/api/feishu/bot/all')).tellsAll, false)
  await wants(li, true)
  assert.equal((await li.link.call('GET', '/api/feishu/bot/all')).tellsAll, true)
  await play.soon(() => isTold(bot, li, '只有我能看的'))
  await wants(li, false)
  const other = await li.session('后来的')
  await other.waitsForOwner('第二条命令')
  pass(5 * MINUTE)
  await play.never(() => told(bot, li).some((said) => said.includes('第二条命令')))
})

// Against: 4 of the review of the manuals, and 2 of the last review.
test('it is turned off again while the card is on its way: it does not go out', async () => {
  const { li, bot, own } = await sessions()
  await wants(li, true)
  // Something else for their private chat is on its way, and the card waits behind that.
  const before = play.feishu.hold(({ method, path, body }) => method === 'POST' && path.endsWith('/messages') && String(body.content).includes('想问你的 AI 一句'))
  bot.asks(play.feishu.person('客户'), null, '在吗')
  await before.reached
  await own.waitsForOwner('来不及发的命令')
  pass(2 * MINUTE)
  await play.never(() => false, 20)
  await wants(li, false)
  before.release()
  await play.never(() => told(bot, li).some((said) => said.includes('来不及发的命令')))
})

// Against: 4 of the review of the manuals.
test('a session that was connected in a group does not answer there any more: from then on it is like any other', async () => {
  const { li, bot, chat, inGroup } = await sessions()
  await li.link.call('DELETE', `/api/feishu/bot/places/${(await bot.place(chat)).id}/tie`)
  await inGroup.waitsForOwner('断开以后的命令')
  pass(5 * MINUTE)
  await play.never(() => told(bot, li).some((said) => said.includes('断开以后的命令')))
})
