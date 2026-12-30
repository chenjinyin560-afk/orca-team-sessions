/** Sessions that answer in a group and are not shared: they stay on their owner's computer, and the team server knows only which one it is. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { botTeam, onlyFor } from './feishu-bots.mjs'
import { HERE_WORDS } from '../feishu/bot/words.mjs'
import { refused, teamServer } from './team-server.mjs'

const logged = []
const team = teamServer({ log: (line) => logged.push(line) }, { started: false })
const play = botTeam(team)
/** 小李 has a session that is only on their computer, and a group. */
async function group(how) {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const bot = await play.bot(li)
  return { li, wang, bot, chat: await bot.group('订单群', [li, wang]), orders: await li.session('订单', { isHere: true, ...how }) }
}
/** What stands in the database of the server. */
function rows(asked) {
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  try {
    return db.prepare(asked).all()
  } finally {
    db.close()
  }
}
/** In which tables of the server these words stand, and whether they do in its log. */
function placesOf(words) {
  const tables = rows(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'words%'`).map(({ name }) => name).filter((name) => JSON.stringify(rows(`SELECT * FROM "${name}"`)).includes(words))
  return [...tables, ...(logged.join('\n').includes(words) ? ['the log'] : [])]
}
const shared = async (who) => (await who.link.call('GET', '/api/sessions')).length

// Against: a session of 9,314 parts had to be shared first, which took so long that it seemed to be stuck; and then all of the team could read it.
test('a session that is on nobody’s server is connected to a group and answers there: nothing of it is shared, and it stays its owner’s alone', async () => {
  const { li, wang, bot, chat, orders } = await group()
  await bot.connects(chat, orders)
  assert.equal(await bot.answered(bot.asks(wang, chat, '怎么退款')), '「订单」答：怎么退款')
  assert.deepEqual([orders.heard, orders.copies.length, await shared(li), await shared(wang)], [[], 1, 0, 0])
  const mine = (await bot.place(chat)).answerer
  assert.deepEqual([mine.title, mine.here, mine.isAway], [HERE_WORDS, orders.sourceId, false], 'its title is for its own computer to say')
  const [choice] = await li.link.call('GET', '/api/feishu/bot/choices')
  assert.equal(choice.here, orders.sourceId)
  assert.deepEqual(await Promise.all([li, wang].map((who) => who.link.call('GET', '/api/feishu/bot/here'))), [[orders.sourceId], []])
})

// Against: after 回溯到此处 its agent goes on in another file, under another name, and the group would go on hearing from the file of before.
test('the chat of such a session was rewound, and its computer calls it otherwise now: it answers where it did, and only its owner can say that', async () => {
  const { li, wang, bot, chat, orders } = await group()
  await bot.connects(chat, orders, { hands: true })
  assert.equal(await bot.answered(bot.asks(li, chat, '回溯以前')), '「订单」答：回溯以前')
  const before = orders.sourceId
  orders.sourceId = '99999999-2222-4333-8444-555555555555'
  const goesOn = (who) => who.link.call('POST', '/api/feishu/bot/here/goes-on', { host: li.hostId, before, now: orders.sourceId })
  await assert.rejects(goesOn(wang), refused('forbidden'))
  for (const _ of ['once', 'once more, as when the answer was lost']) await goesOn(li)
  assert.deepEqual([await li.link.call('GET', '/api/feishu/bot/here'), (await bot.place(chat)).answerer.here], [[orders.sourceId], orders.sourceId])
  assert.equal(await bot.answered(bot.asks(li, chat, '回溯以后')), '「订单」答：回溯以后')
  assert.deepEqual([orders.heard.length, await shared(li)], [2, 0])
})

test('the computer that it is on is off: whoever asks hears so, as with any other', async () => {
  const { li, wang, bot, chat, orders } = await group()
  await bot.connects(chat, orders)
  li.computerGoes()
  await play.soon(async () => (await bot.place(chat)).answerer.isAway)
  const asked = bot.asks(wang, chat, '电脑关着')
  await play.soon(() => bot.says(asked).some((said) => said.includes('小李 的电脑没连上')))
  assert.equal(orders.copies.length, 0)
})

test('it answers in another group as well', async () => {
  const { li, wang, bot, chat, orders } = await group()
  const other = await bot.group('另一个群', [li, wang])
  await bot.connects(chat, orders)
  await bot.connects(other, orders)
  assert.deepEqual([(await bot.place(chat)).answerer.here, (await bot.place(other)).answerer.here], [orders.sourceId, orders.sourceId])
})

// Against: 1 and 3 of the audit of the functions, and that a session stayed open to the whole team after its group was disconnected.
test('whatever a session is connected to, nobody else can open it then: not for its owner’s private chat, not for a group that may have it do something', async () => {
  const { li, wang, bot, chat } = await group()
  const orders = await li.session('只给小周看的', { access: onlyFor(await play.colleague('小周')) })
  const isOpen = () => wang.link.call('GET', `/api/sessions/${orders.id}`).then(() => true, () => false)
  await bot.privately(li, orders)
  assert.equal(await bot.answered(bot.asks(li, null, '私聊问的')), '「只给小周看的」答：私聊问的')
  await bot.connects(chat, orders, { hands: true })
  assert.equal(await bot.answered(bot.asks(li, chat, '群里问的')), '「只给小周看的」答：群里问的')
  assert.equal(await isOpen(), false)
})

test('it is shared later, with somebody else: it goes on answering there as the same one, with what was asked before', async () => {
  const { wang, bot, chat, orders } = await group()
  await bot.connects(chat, orders)
  const first = bot.asks(wang, chat, '第一句')
  await bot.answered(first)
  await orders.upload(onlyFor(await play.colleague('小周')))
  await play.soon(async () => (await bot.place(chat)).answerer.key === orders.id)
  await bot.answered(bot.asks(wang, chat, '第二句', { thread: bot.answerTo(first).thread }))
  assert.deepEqual(orders.copies.at(-1).recent.map(({ words }) => words), ['第一句'])
  assert.equal((await bot.place(chat)).answerer.here, undefined)
  await assert.rejects(wang.link.call('GET', `/api/sessions/${orders.id}`), 'and whoever asks there cannot open it for that')
})

// Against: to answer in a group, a session was opened to the whole team; and once it was not to be any more, the group was cut off.
test('its owner stops sharing a session that answers in a group, and one for the whole bot: both go on answering, from their computer, and nothing of them is left on the server', async () => {
  const { li, wang, bot, chat, orders } = await group({ isHere: false })
  const other = await bot.group('另一个群', [li, wang])
  await bot.connects(chat, orders)
  await bot.binds(orders)
  await bot.answered(bot.asks(wang, chat, '共享着的时候'))
  await li.link.call('DELETE', `/api/sessions/${orders.id}`)
  orders.id = '' // it is only on their computer from here on
  assert.deepEqual([(await bot.place(chat)).answerer.here, (await bot.page()).bound.here], [orders.sourceId, orders.sourceId])
  const [one, two] = [bot.asks(wang, chat, '停了以后'), bot.asks(wang, other, '另一个群里')]
  assert.deepEqual([await bot.answered(one), await bot.answered(two)], ['「订单」答：停了以后', '「订单」答：另一个群里'])
  assert.deepEqual([await shared(li), rows('SELECT session_title AS title FROM feishu_bot_ties UNION SELECT session_title FROM feishu_bot_bound').map(({ title }) => title)], [0, ['']])
})

// Against: an older server had such a session brought for the bot, and shared with nobody. Nothing more of it is taken in now, and whoever wrote into it would have waited for a day.
test('what an older server had stored of a session for the bot, for nobody to see, does not keep it from answering: it does so from its owner’s computer, in private and in a group that may have it do something (items 7 and 22)', async () => {
  const { li, wang, bot, chat, orders } = await group({ isHere: false })
  await bot.connects(chat, orders, { hands: true })
  await bot.binds(orders)
  const { id } = orders
  await team.end()
  const old = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  old.prepare(`UPDATE sessions SET visibility = 'people' WHERE id = ?`).run(id)
  old.close()
  orders.id = '' // its computer lets go of it, as the server says no more that it is there
  await team.start()
  await play.soon(async () => (await bot.page()).state.is === 'online' && (await li.link.call('GET', '/api/hosts')).some(({ online }) => online))
  await play.soon(async () => (await bot.place(chat)).answerer.here === orders.sourceId && (await bot.page()).bound.here === orders.sourceId)
  assert.equal(await bot.answered(bot.asks(li, null, '私聊问的')), '「订单」答：私聊问的')
  assert.equal(await bot.answered(bot.asks(wang, chat, '群里问的')), '「订单」答：群里问的')
  assert.deepEqual([orders.heard, orders.copies], [['私聊问的', '【小王（飞书）】群里问的'], []])
  assert.equal((await li.link.call('GET', `/api/sessions/${id}/items`)).length, 1, 'what was stored stays as it was, for its owner to delete')
  await assert.rejects(wang.link.call('GET', `/api/sessions/${id}`), refused('not_found'))
  const later = await bot.group('后来的群', [li, wang])
  await bot.ties(later, { session: id })
  assert.equal((await bot.place(later)).answerer.here, orders.sourceId)
  const said = play.feishu.messagesIn(later)
  assert.deepEqual([said.some((one) => one.includes('来答')), said.some((one) => one.includes('订单'))], [true, false], 'the group does not read what it is called')
})

test('it is shared with somebody else than before: a group that only reads what a copy answers is answered all the same', async () => {
  const { wang, bot, chat, orders } = await group({ isHere: false })
  await bot.connects(chat, orders)
  await orders.share(onlyFor(await play.colleague('小周')))
  assert.equal(await bot.answered(bot.asks(wang, chat, '收回以后问的')), '「订单」答：收回以后问的')
})

test('before it is connected, its owner alone hears whether a copy of it can look things up; nobody knows while the computer is off', async () => {
  const { li, wang, orders } = await group()
  const reach = (who, host = li.hostId) => who.link.call('POST', '/api/feishu/bot/reach', { local: { host, session: orders.sourceId, title: '订单' } }) // as an older plugin asks
  orders.reads = false
  assert.deepEqual(await reach(li), { reads: false })
  await assert.rejects(reach(wang), refused('forbidden'))
  assert.deepEqual(rows('SELECT * FROM feishu_bot_sessions'), [], 'and nothing of it is written down: they have only looked')
  li.computerGoes()
  await play.soon(async () => (await reach(li)).reads === null)
})

// Against: “only when they press 共享 does anything of a session go to the server”.
test('what it is called gets into no table of the server and into no message in the group, also when an older plugin says it, or an older server had written it down', async () => {
  const { li, wang, bot, chat, orders } = await group()
  await li.link.call('POST', `/api/feishu/bot/places/${(await bot.place(chat)).id}/tie`, { local: { host: li.hostId, session: orders.sourceId, title: '谈薪水' } })
  orders.answersWith = () => '答：好了'
  const asked = bot.asks(wang, chat, '问一句')
  await play.soon(() => bot.says(asked).some((said) => said.includes('答：好了')))
  const everywhere = () => JSON.stringify([...rows(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'feishu_bot%'`)].map(({ name }) => rows(`SELECT * FROM ${name}`)))
  assert.ok(!everywhere().includes('谈薪水'))
  assert.ok(!play.feishu.messagesIn(chat).some((said) => /谈薪水|订单」/.test(said)))
  assert.ok(play.feishu.messagesIn(chat).some((said) => said.includes('由 小李 的 AI 来答')))
  await team.end()
  const old = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  for (const [table, column] of [['feishu_bot_sessions', 'title'], ['feishu_bot_ties', 'session_title'], ['feishu_bot_asks', 'session_title']]) old.exec(`UPDATE ${table} SET ${column} = '谈薪水'`)
  old.close()
  await team.start()
  assert.ok(!everywhere().includes('谈薪水'))
})

// Against: “only when they press 共享 does anything of a session go to the server”. What was asked and answered in Feishu is kept for the page of that group.
test('the server keeps what was asked in Feishu and what was answered there, and not a word else of a session that is not shared, whoever asks and whether a copy answers or the session itself (item 7)', async () => {
  logged.length = 0
  const { li, wang, bot, chat, orders } = await group()
  const other = await bot.group('只问的群', [li, wang])
  await bot.connects(chat, orders, { hands: true })
  await bot.connects(other, orders)
  orders.ownerSays('zebrawords of its owner')
  await play.soon(() => orders.state === 'idle' && orders.items.length > 1)
  orders.answersWith = (question) => `otterwords about ${question}`
  for (const [who, where, words] of [[wang, chat, 'first'], [wang, other, 'second'], [li, null, 'third']]) {
    if (!where) await bot.privately(li, orders)
    const asked = bot.asks(who, where, words)
    await play.soon(() => bot.says(asked).some((said) => said.includes(`otterwords about ${words}`)))
  }
  assert.deepEqual([orders.heard.length, orders.copies.length], [3, 1])
  assert.deepEqual(placesOf('zebrawords'), [])
  assert.deepEqual(placesOf('otterwords'), ['feishu_bot_asks'])
})

test('nobody can connect a session of somebody else’s computer', async () => {
  const { li, wang, orders } = await group()
  const bot = await play.bot(wang, '小王的助手')
  const chat = await bot.group('小王的群', [li, wang])
  await assert.rejects(bot.ties(chat, { local: { host: li.hostId, session: orders.sourceId, title: '订单' } }), refused('forbidden'))
})
