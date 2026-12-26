/**
 * How often Feishu is asked something while nobody does anything. A company with the free version has 10 000 requests a month for all of its own
 * apps together, and once these are used up none of them works until the month is over: also those that have nothing to do with this server.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { pass } from '../clock.mjs'
import { botTeam } from './feishu-bots.mjs'
import { teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const [MINUTE, DAY] = [60_000, 24 * 60 * 60_000]

/** What counts of what was asked since then, by what it asks: signing in and the contacts do not, as Feishu's manual says. */
function counted(from) {
  const all = play.feishu.asked.slice(from).filter(({ path }) => path.startsWith('/open-apis/') && !/^\/open-apis\/(auth|contact)\//.test(path))
  return Object.fromEntries([...Map.groupBy(all, ({ path }) => path.replace(/^\/open-apis\//, '').replace(/oc_[^/]+|chat\w+/g, ':id'))].map(([path, { length }]) => [path, length]))
}
const sum = (by) => Object.values(by).reduce((all, one) => all + one, 0)

/** A day goes by, minute by minute: whatever is due is done. */
async function aDay() {
  const from = play.feishu.asked.length
  for (let at = 0; at < DAY; at += MINUTE) {
    pass(MINUTE)
    await sleep(5)
  }
  await sleep(300)
  return counted(from)
}

/** One bot of 小李's in two groups, in which it answers. */
async function quiet(change = () => {}) {
  const li = await play.colleague('小李')
  const bot = await play.bot(li)
  const orders = await li.session('订单', { isHere: true })
  await bot.binds(orders)
  const chats = [await bot.group('订单群', [li]), await bot.group('退款群', [li])]
  change(bot)
  await sleep(100)
  return { li, bot, chats }
}

// The number that this is about is the one below: whoever makes it larger has it counted for a month, and for a few bots.
test('one bot, two groups, and nobody says anything for a day: Feishu is asked 16 times', async () => {
  await quiet()
  const by = await aDay()
  assert.ok(sum(by) <= 16, JSON.stringify(by))
  assert.ok(sum(by) > 0, 'it is asked at all')
})

// Against: every ten seconds for each group of which it was not known who is in it: 8 640 times a day.
test('Feishu does not say who is in the groups, for a day: it is asked every minute for the first hour, and every hour after that', async () => {
  await quiet(({ app }) => { app.scopes = new Set(play.feishu.allScopes.filter((scope) => scope !== 'im:chat:read')) })
  const by = await aDay()
  // For the first hour it is also looked every minute whether that is allowed by now. It can take six hours until it is seen that it is not.
  assert.ok(sum(by) <= 2 * 60 + 8 + 2 * (60 + 24), JSON.stringify(by))
})

// Against: that all groups are read each time that the connection breaks, however often that is.
test('the connection breaks twenty times in an hour: in which groups the bot is, is read at most every ten minutes, and in the end', async () => {
  const { bot } = await quiet()
  const from = play.feishu.asked.length
  for (let nth = 0; nth < 20; nth++) {
    play.feishu.cut(bot.app)
    await play.soon(async () => (await bot.page()).state.is === 'online')
    pass(3 * MINUTE)
  }
  pass(11 * MINUTE)
  await sleep(300)
  const lists = play.feishu.asked.slice(from).filter(({ path }) => path === '/open-apis/im/v1/chats').length
  assert.ok(lists >= 1 && lists <= 8, `${lists}`)
})

test('its owner opens the page of a group: Feishu is asked at once how that is, and not again when the page is only read', async () => {
  const { li, bot, chats: [chat] } = await quiet()
  const { id } = await bot.place(chat)
  pass(MINUTE)
  chat.name = '改过名字的群'
  const opened = () => li.link.call('GET', `/api/feishu/bot/one/${bot.id}?opens=${id}`)
  await opened()
  await play.soon(async () => (await bot.place(chat)).name === '改过名字的群')
  const from = play.feishu.asked.length
  pass(MINUTE)
  await bot.page()
  await sleep(100)
  assert.deepEqual(counted(from), {})
})
