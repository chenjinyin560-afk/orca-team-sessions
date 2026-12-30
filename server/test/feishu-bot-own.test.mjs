/** A bot is its maker's alone: to nobody else is there one, not to an administrator either; and it answers everybody all the same. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { SPACE, SPRINT } from '../../test/fake-meegle.mjs'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'
import { removeMember } from './removing.mjs'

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
    assert.deepEqual((await read(li, at)).map(({ name, text }) => `${name} ${text.slice(0, 3)}`).sort(), ['小李 把「小', '小李 把「订', '小李 把自己', '小李 让机器', '小李 让机器'], at)
    assert.deepEqual(await read(zhou, at), [], at)
    for (const who of [li, zhou]) assert.ok((await who.link.call('GET', at)).some(({ name, text }) => name === '小王' && text === '删除了 小李 的会话'), 'what it was called is left out, and the line is there')
    await assert.rejects(wang.link.call('GET', at), refused('forbidden'))
  }
  // Once they are an administrator themselves, they read their own there.
  await li.link.call('POST', `/api/users/${wang.id}/promote`)
  assert.deepEqual((await read(wang, '/api/log')).map(({ name }) => name), Array(5).fill('小王'))
})

// Against: that a colleague is not answered any more by a bot that they cannot see.
test('a colleague who sees nothing of the bot asks it in its group and in private, and is answered', async () => {
  const { bots: [, { bot, who, chat }], people: [, , zhou] } = await three()
  const orders = await who.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(zhou) } })
  await bot.connects(chat, orders)
  assert.equal(await bot.answered(bot.asks(zhou, chat, '群里问的')), '「订单」答：群里问的')
  for (const at of ['/api/feishu/bot/choices', '/api/feishu/bot/all', '/api/sessions', `/api/sessions/${orders.id}`]) assert.ok(!JSON.stringify(await zhou.link.call('GET', at)).includes(`${who.name}的群`), `20 号: who may write into the session does not learn in which group it answers, ${at}`)
  await bot.privately(zhou, orders)
  assert.equal(await bot.answered(bot.asks(zhou, null, '私聊问的')), '「订单」答：私聊问的')
  await bot.privately(zhou, await who.session('只有我能写的', { isHere: true }))
  assert.equal(await bot.answered(bot.asks(zhou, null, '换了以后问的')), '「只有我能写的」答：换了以后问的', 'by a copy, whoever may open it')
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

test('小李 lets 小王 write into a session: 小王 cannot have it answer in a group of a bot of theirs, where everybody would read what is in it', async () => {
  const { people: [li, , zhou], bots: [, { bot, who: wang, chat }] } = await three()
  const orders = await li.session('订单', { access: { visibility: 'people', role: 'view', grants: [{ userId: wang.id, role: 'edit' }] } })
  await assert.rejects(bot.connects(chat, orders, { by: wang }), refused('forbidden', /只有机器人的主人，能让自己的会话来答/))
  const asked = bot.asks(zhou, chat, '订单里写了什么')
  await play.soon(() => bot.says(asked).length > 0)
  assert.deepEqual([bot.answers(asked), (await bot.place(chat)).answerer, orders.copies, orders.heard], [[], null, [], []])
})

// Against: an administrator who read the groups and the questions of whoever they had removed.
test('20 号：whoever made it is removed from the team: it is deleted with its groups and all that was asked, nobody takes it over, and whoever removed them hears only how many', async () => {
  const { people: [li, wang], bots: [{ bot: other }, { bot, chat }] } = await three()
  const asked = bot.asks(li, chat, '移除以前问的一句')
  await play.soon(() => bot.says(asked).length > 0)
  assert.equal((await li.link.call('GET', `/api/users/${wang.id}/leaving`)).bots, 1)
  const { heard } = await team.listening(li.link, '/api/events')
  const told = () => heard.filter(({ type }) => type === 'notice').map(({ data }) => data.text)
  await removeMember(li.link, wang.id)
  assert.deepEqual((await get(li, '/all')).bots.map(({ id }) => id), [other.id])
  await assert.rejects(get(li, `/one/${bot.id}`), refused('not_found'))
  await play.soon(() => told().includes('小王 的 1 个机器人一起删掉了。飞书里的应用还在，要停得去飞书后台'))
  assert.ok(!told().some((text) => text.includes(bot.name) || text.includes(chat.name)), told().join())
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  assert.deepEqual(['asks', 'places', 'bound'].map((table) => db.prepare(`SELECT count(*) AS n FROM feishu_bot_${table} WHERE bot_id = ?`).get(bot.id).n), [0, 0, 0])
  db.close()
  const after = bot.asks(li, chat, '还在吗')
  await play.never(() => bot.says(after).length > 0, 10)
  await li.link.call('POST', '/api/feishu/bot/existing', { appId: bot.app.id, secret: bot.app.secret })
  assert.equal((await get(li, '/all')).bots.length, 2, 'the same app can be connected by somebody else, from the beginning')
})

// Against: a bot of somebody who had just been removed, out of what they had pressed right before that.
test('20 号：somebody is removed while Feishu is still being asked about a bot that they are making, in each of the ways to one: there is none of theirs after that', async () => {
  const { people: [li] } = await three()
  const app = play.feishu.app('老应用')
  const ways = [['new', {}], ['new', { picks: true }], ['existing', { appId: app.id, secret: app.secret }]]
  const makers = []
  for (const [nth, [way, body]] of ways.entries()) {
    const maker = await play.colleague(`小陈${nth}`)
    makers.push(maker.id)
    const asking = play.feishu.hold(({ path, body }) => path.endsWith('/app/registration') || body?.app_id === app.id) // of the others’ bots something is asked from time to time
    const making = maker.link.call('POST', `/api/feishu/bot/${way}`, body)
    await asking.reached
    team.store.removeUser(maker.id)
    asking.release()
    await assert.rejects(making, refused('signed_out'), way)
  }
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  const made = db.prepare('SELECT made_by AS madeBy FROM feishu_bots').all().map(({ madeBy }) => madeBy)
  db.close()
  assert.ok(made.includes(li.id) && !made.some((id) => makers.includes(id)))
})
