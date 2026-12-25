/** A bot is its maker's alone: to nobody else is there one, not to an administrator either; and it answers everybody all the same. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { SPACE, SPRINT } from '../../test/fake-meegle.mjs'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)

/** 小李 joined first, and is an administrator; each of the three has made a bot, which is in a group of its own with nobody who answers. */
async function three() {
  const people = [await play.colleague('小李'), await play.colleague('小王'), await play.colleague('小周')]
  const bots = []
  for (const who of people) {
    const bot = await play.bot(who, `${who.name}的助手`)
    const chat = await bot.group(`${who.name}的群`, people)
    bot.asks(who, null, '你好') // with that, it is ready
    await play.soon(async () => (await bot.page()).step === 'answer')
    bots.push({ bot, who, chat })
  }
  return { people, bots }
}
const get = (who, path) => who.link.call('GET', `/api/feishu/bot${path}`)

// Against: “why can my colleagues see my assistant?”
test('everybody reads of their own bot and its groups, and of no other, wherever bots are listed; an administrator as well', async () => {
  const { bots } = await three()
  for (const { bot, who, chat } of bots) {
    const { bots: listed, groups } = await get(who, '/all')
    assert.deepEqual([listed.map(({ name }) => name), groups.map(({ name }) => name)], [[bot.name], [`${who.name}的群`]])
    assert.deepEqual((await get(who, '/groups')).map(({ chat: id }) => id), [chat.id])
    assert.deepEqual((await get(who, '/todo')).groups.map(({ bot: { id } }) => id), [bot.id])
  }
})

test('asked for by its number, somebody else’s bot is as one that is not there: to read it, to change it, to connect its empty group, to stop or to delete it', async () => {
  const { people, bots } = await three()
  const no = 'e0000000-0000-4000-8000-000000000000'
  for (const { bot, who, chat } of bots) {
    const place = await bot.place(chat)
    for (const other of people.filter((one) => one !== who)) {
      const mine = await other.session('我的')
      const tries = (botId, placeId) => [
        ['GET', `/one/${botId}`], ['PATCH', `/one/${botId}`, { isOn: false }], ['DELETE', `/one/${botId}`], ['POST', `/one/${botId}/link`], ['PUT', `/one/${botId}/secret`, { appId: bot.app.id, secret: 'x' }], ['POST', `/one/${botId}/maker`, { isMe: true }],
        ['POST', `/one/${botId}/own/tie`, { session: mine.id }], ['POST', '/me/sign-in', { bot: botId }],
        ['GET', `/places/${placeId}/asks`], ['PATCH', `/places/${placeId}`, { style: 'steps' }], ['POST', `/places/${placeId}/tie`, { session: mine.id }], ['DELETE', `/places/${placeId}/tie`], ['POST', `/places/${placeId}/like-this`]
      ]
      const said = (all) => Promise.all(all.map(([method, path, body]) => other.link.call(method, `/api/feishu/bot${path}`, body).then(() => `${method} ${path} worked`, ({ status, code, message }) => `${status} ${code} ${message}`)))
      assert.deepEqual(await said(tries(bot.id, place.id)), await said(tries(no, no)))
    }
    assert.equal((await bot.place(chat)).answerer, null)
    assert.equal((await bot.page(who)).state.is, 'online')
  }
})

test('an app that a colleague has connected is not connected once more: whoever has its key hears whom to ask', async () => {
  const { people: [, , zhou], bots: [{ bot }] } = await three()
  await assert.rejects(zhou.link.call('POST', '/api/feishu/bot/existing', { appId: bot.app.id, secret: bot.app.secret }), refused('taken', /已经由 小李 接进来了/))
})

test('nobody says anything in a group by somebody else’s bot, and is told no more than that none of theirs is there', async () => {
  const { bots: [, { chat }, { who }] } = await three()
  await assert.rejects(who.link.call('POST', '/api/feishu/bot/tell', { chat: chat.id, about: 'x', text: '大家好' }), refused('not_in_group', /你的机器人不在这个群里/))
  assert.ok(!play.feishu.messagesIn(chat).some((said) => said.includes('大家好')))
})

// Against: what the owner said (item 20), and an administrator who read in 操作记录 that 小王 had connected a session to a group.
test('20 号：what somebody does with their bot stands in the log for them alone, an administrator reads nothing of it; also what a server from before has written down, and nothing of it is gone', async () => {
  const { people: [li, wang, zhou], bots: [mine, theirs] } = await three()
  await li.link.call('POST', `/api/users/${zhou.id}/promote`)
  for (const { bot, who, chat } of [mine, theirs]) {
    await bot.connects(chat, await who.session(`${who.name}的订单`))
    await who.link.call('POST', '/api/feishu/bot/tell', { chat: chat.id, about: 'x', text: '大家好' })
  }
  await team.end()
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  const older = (who, text) => db.prepare(`INSERT INTO deeds (at, user_id, kind, text) VALUES (?, ?, 'manage', ?)`).run(Date.now(), who.id, text)
  for (const who of [li, wang]) for (const text of ['把自己电脑上的一个会话接到了飞书群「旧群」，群里 2 人看得到回答，每个人都能问', '把「订单」接到了飞书群「旧群」，群里 3 人看得到回答', '让机器人在飞书群「旧群」里说了一句']) older(who, text)
  older(wang, '删除了 小李 的会话「把「订单」接到了飞书群「旧群」」') // what somebody has called a session takes nothing out of the log
  const all = db.prepare(`SELECT count(*) AS count FROM deeds WHERE text LIKE '%飞书群「%'`).get().count
  db.close()
  await team.start()
  assert.equal(all, 11, 'all of it is written down')
  const read = async (who, at) => (await who.link.call('GET', at)).filter(({ text }) => text.includes('飞书群「'))
  for (const at of ['/api/log', '/api/deeds']) {
    assert.deepEqual((await read(li, at)).map(({ name, text }) => `${name} ${text.slice(0, 3)}`).sort(), ['小李 把「小', '小李 把「订', '小李 把自己', '小李 让机器', '小李 让机器', '小王 删除了'], at)
    assert.deepEqual((await read(zhou, at)).map(({ name, text }) => `${name} ${text.slice(0, 3)}`), ['小王 删除了'], at)
    await assert.rejects(wang.link.call('GET', at), refused('forbidden'))
  }
  // Once they are an administrator themselves, they read their own there.
  await li.link.call('POST', `/api/users/${wang.id}/promote`)
  assert.deepEqual((await read(wang, '/api/log')).map(({ name }) => name), Array(6).fill('小王'))
})

// Against: that a colleague is not answered any more by a bot that they cannot see.
test('a colleague who sees nothing of the bot asks it in its group and in private, and is answered', async () => {
  const { bots: [, { bot, who, chat }], people: [, , zhou] } = await three()
  const orders = await who.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(zhou) } })
  await bot.connects(chat, orders)
  assert.equal(await bot.answered(bot.asks(zhou, chat, '群里问的')), '「订单」答：群里问的')
  const groupOf = async (person) => (await person.link.call('GET', '/api/feishu/bot/choices')).find(({ key }) => key === orders.id).answersIn?.name ?? null
  assert.deepEqual([await groupOf(who), await groupOf(zhou)], [`${who.name}的群`, null], '20 号: who may write into the session does not learn in which group it answers')
  await bot.privately(zhou, orders)
  assert.equal(await bot.answered(bot.asks(zhou, null, '私聊问的')), '「订单」答：私聊问的')
  await assert.rejects(bot.privately(zhou, await who.session('只有我能写的')), refused('forbidden', /小周 不能往这个会话里发话/))
})

/** As a server of before let it be: from now on, the bot is of somebody else. */
async function nowOf(who, bot) {
  await team.end()
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  db.prepare('UPDATE feishu_bots SET made_by = ? WHERE id = ?').run(who.id, bot.id)
  db.close()
  await team.start()
}

// Against: that a line which used somebody else’s bot is silent, or gone, without a word.
test('an iteration was to be told of by a bot that is somebody else’s: nothing goes out any more, the line stays and says why, and with a bot of their own it goes on', async () => {
  const { people, bots: [{ bot, who: li, chat }, { who: wang }] } = await three()
  const set = async (edit, id = null) => (await li.link.call('POST', '/api/feishu/project/subs', { space: SPACE.key, iteration: SPRINT, name: '第一个迭代', link: '', id, kind: 'group', edit }))
  const { subId } = await set({ chat: chat.id, bot: bot.id })
  const line = (told) => told.subs.find(({ id }) => id === subId)
  await nowOf(wang, bot)
  for (const who of people) await who.signsIn() // as each of their computers says again
  const before = play.feishu.messagesIn(chat).length
  const { told } = await set({ on: true }, subId)
  assert.match(line(told).failed.why, /不是你建的，已经停下/)
  assert.deepEqual([told.groups, told.bots], [[], []])
  await assert.rejects(li.link.call('POST', `/api/feishu/project/subs/${subId}/try`), refused('not_sent', /换一个你自己的机器人/))
  assert.equal(play.feishu.messagesIn(chat).length, before)
  const mine = await play.bot(li, '新的助手')
  await play.feishu.addBot(chat, mine.app)
  await play.soon(async () => (await mine.place(chat))?.isExternal === false)
  assert.equal(line((await set({ chat: chat.id, bot: mine.id }, subId)).told).failed, null)
  await li.link.call('POST', `/api/feishu/project/subs/${subId}/try`)
  assert.equal(play.feishu.messagesIn(chat).filter((said) => said.includes('第一个迭代')).length, 1)
})

// Against: that somebody's session goes on answering where they can neither see nor end it.
test('a colleague’s session answered in a group of somebody else’s bot: it does not any more, its owner reads so in their panel, and nothing is said in Feishu', async () => {
  const { people: [, , zhou], bots: [{ bot, who: li, chat }, { who: wang }] } = await three()
  const orders = await li.session('订单')
  await bot.connects(chat, orders)
  await bot.answered(bot.asks(zhou, chat, '以前问的'))
  await nowOf(wang, bot)
  await play.soon(async () => (await bot.page(wang)).state.is === 'online')
  assert.deepEqual((await bot.page(wang)).groups.map(({ name, answerer }) => [name, answerer]), [['小李的群', null]])
  const news = async (who) => (await who.link.call('GET', '/api/session-circle/inbox')).filter(({ kind }) => kind === 'bot.parted').map(({ text }) => text)
  assert.deepEqual([await news(li), await news(wang)], [['你的会话「订单」原来接在 小王 的机器人上，现在断开了：机器人改成各人用各人的。还要在飞书里答，就接到你自己的机器人上'], []])
  await play.never(() => play.feishu.messagesIn(chat).some((said) => /不再在这里答|断开/.test(said)))
  assert.deepEqual([orders.copies.length, (await get(li, '/groups'))], [1, []])
})

test('20 号：whoever made it leaves the team: it is stopped, and nobody else gets to see it, whoever removed them neither; it is theirs when they are back', async () => {
  const { people: [li, wang], bots: [, { bot, chat }] } = await three()
  await li.link.call('POST', `/api/users/${wang.id}/remove`, { successorId: li.id })
  assert.equal((await get(li, '/all')).bots.some(({ id }) => id === bot.id), false)
  await assert.rejects(get(li, `/one/${bot.id}`), refused('not_found'))
  const asked = bot.asks(li, chat, '还在吗')
  await play.soon(() => bot.says(asked).some((said) => said.includes('我现在停着')))
  const back = await team.join('', (await li.link.call('POST', `/api/users/${wang.id}/relogin`)).code)
  assert.deepEqual((await back.call('GET', '/api/feishu/bot/all')).bots.map(({ id, state }) => [id, state.is]), [[bot.id, 'stopped']])
})
