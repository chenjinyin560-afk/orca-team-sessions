/** Where a bot may have its session do something, for whom, and that nobody else gets to see that session by it. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { pass } from '../clock.mjs'
import { botTeam, mayWrite, onlyFor } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const says = (bot, asked, words) => play.soon(() => bot.says(asked).some((said) => said.includes(words)))
const nameOf = ({ person }) => person.name

/** 小李's bot answers from a session that is only on their computer; 小王 and 小周 are in its group. */
async function group(how = { isHere: true }) {
  const [li, wang, zhou] = [await play.colleague('小李'), await play.colleague('小王'), await play.colleague('小周')]
  const orders = await li.session('订单', how)
  const bot = await play.bot(li)
  await bot.binds(orders)
  const chat = await bot.group('订单群', [li, wang, zhou])
  const patch = (where, what, by = li) => by.link.call('PATCH', `/api/feishu/bot/places/${where.id}`, what)
  /** `actors`: these are named then, and nobody else, each by a press of its own. */
  const put = async (where, { actors, ...what }, by = li) => {
    if (Object.keys(what).length > 0) await patch(where, what, by)
    for (const { openId, name, isNamed } of actors ? await people() : []) if (isNamed !== actors.some((one) => one.openId === openId)) await patch(where, { actor: { openId, name, isNamed: !isNamed } }, by)
  }
  /** As the panel offers them to be named. */
  const people = async () => li.link.call('GET', `/api/feishu/bot/places/${(await bot.place(chat)).id}/people`)
  const named = async (...who) => (await people()).filter(({ name }) => who.some((one) => nameOf(one) === name))
  const own = (who) => play.soon(async () => (await bot.page(li)).people.find((one) => one.who.id === who.id))
  return { li, wang, zhou, orders, bot, chat, put, patch, people, named, own }
}

// Against: “I can control in each group whether the bot only answers, or can do more, as write and change code”.
test('its owner says that a group can have it do something, and names who: what they say goes into the session itself, and everybody else is answered by a copy; the group hears both', async () => {
  const { li, wang, zhou, orders, bot, chat, put, people, named } = await group()
  await put(await bot.place(chat), { canAct: true, actors: await named(wang) })
  await play.soon(() => play.feishu.messagesIn(chat).some((said) => said.includes('现在能叫我动手了') && said.includes('小李、小王')))
  assert.deepEqual((await people()).filter(({ isNamed }) => isNamed).map(({ name }) => name), ['小王'])
  assert.equal(await bot.answered(bot.asks(wang, chat, '把超时改成 30 秒')), '「订单」答：把超时改成 30 秒')
  assert.equal(await bot.answered(bot.asks(li, chat, '再改一处')), '「订单」答：再改一处')
  assert.equal(await bot.answered(bot.asks(zhou, chat, '也帮我改')), '「订单」答：也帮我改')
  assert.deepEqual([orders.heard, orders.copies.length], [['【小王（飞书）】把超时改成 30 秒', '再改一处'], 1])
  assert.deepEqual((await bot.page(li)).waiting, [], 'and the owner is asked nothing')
  await put(await bot.place(chat), { canAct: false })
  await play.soon(() => play.feishu.messagesIn(chat).some((said) => said.includes('现在我只回答，不动代码')))
  await bot.answered(bot.asks(wang, chat, '还能改吗'))
  assert.equal(orders.heard.length, 2)
})

// Against: somebody who had been removed was in the group in Feishu still, and had the agent on a colleague’s computer do what they said.
test('小李 has named 小王 in a group, and 陈工 removes 小王 from the team: a copy answers what he says there after that, nothing of it gets into the session, and he is not named when he is back', async () => {
  const chen = await play.colleague('陈工')
  const { wang, zhou, orders, bot, chat, put, people, named } = await group()
  await put(await bot.place(chat), { canAct: true, actors: await named(wang, zhou) })
  await bot.answered(bot.asks(wang, chat, '把超时改成 30 秒'))
  assert.equal(orders.heard.length, 1)

  const at = `/api/users/${wang.id}`
  await chen.link.call('POST', `${at}/remove`, { goes: await chen.link.call('GET', `${at}/leaving`) })
  assert.equal(await bot.answered(bot.asks(wang, chat, '再改成 60 秒')), '「订单」答：再改成 60 秒')
  assert.equal(await bot.answered(bot.asks(zhou, chat, '小周还能改')), '「订单」答：小周还能改')
  assert.deepEqual(orders.heard, ['【小王（飞书）】把超时改成 30 秒', '【小周（飞书）】小周还能改'])
  await team.join('', (await chen.link.call('POST', `${at}/relogin`)).code)
  assert.deepEqual((await people()).filter(({ isNamed }) => isNamed).map(({ name }) => name), ['小周'])
})

// Against: he could still have it do something, out of a group in Feishu that nobody had thought of.
test('陈工 is about to remove somebody: where they could have a colleague’s agent do something in a group in Feishu also after that, he is told that there is such a group, and not which', async () => {
  const chen = await play.colleague('陈工')
  const { li, wang, zhou, bot, chat, put, named } = await group()
  const stays = async (who) => (await chen.link.call('GET', `/api/users/${who.id}/leaving`)).stillActs ?? false
  const place = await bot.place(chat)
  await put(place, { canAct: true, actors: await named(wang) })
  assert.deepEqual([await stays(wang), await stays(zhou)], [false, false], 'that somebody was named goes with them')

  await put(place, { canAct: true, actAll: true })
  assert.deepEqual([await stays(wang), await stays(li)], [true, false], 'the bot of 小李 goes with 小李')
  chat.people.delete(wang.person)
  assert.equal(await stays(wang), false, 'he is not in it any more')
  assert.ok(!JSON.stringify(await chen.link.call('GET', `/api/users/${zhou.id}/leaving`)).includes('订单'))

  const zhao = await play.colleague('小赵', { isSignedIn: false })
  chat.people.add(zhao.person)
  assert.equal(await stays(zhao), true)
  await put(place, { canAct: true, actAll: false })
  await put(place, { actors: await named(wang, zhao) })
  assert.equal(await stays(zhao), false, 'also of those whom nobody here knows')
})

// Against: seen in real Orcas on 12-24. 小王 was signed in to Feishu, and his address there is another one, so nobody here knew which of those in the group he is: after he was removed, one word in the group had the agent of 小李 do something.
test('小李 has named 小张, whom the bot does not know, and lets somebody else in private have it do something whom nobody here knows; 陈工 removes 小张 from the team: copies answer both after that, and 小周, who is known, is named as before', async () => {
  const chen = await play.colleague('陈工')
  const { li, zhou, orders, bot, chat, put, people, named } = await group()
  const zhang = await play.colleague('小张', { isSignedIn: false })
  chat.people.add(zhang.person)
  zhang.person.email = null
  await zhang.link.call('PUT', '/api/feishu/bot/me/email', { email: zhang.email })
  const guest = play.feishu.person('小赵')
  await bot.answered(bot.asks(guest, null, '私聊先问一句'))
  const alone = async () => (await bot.page(li)).people.find(({ who }) => who.id === null)
  await put(await alone(), { canAct: true })
  await put(await bot.place(chat), { canAct: true, actors: await named(zhang, zhou) })
  for (const [who, where] of [[zhang, chat], [guest, null], [zhou, chat]]) await bot.answered(bot.asks(who, where, '移除以前'))
  assert.equal(orders.heard.length, 3)

  const at = `/api/users/${zhang.id}`
  await chen.link.call('POST', `${at}/remove`, { goes: await chen.link.call('GET', `${at}/leaving`) })
  const after = [[zhang, chat], [guest, null], [zhou, chat]].map(([who, where]) => bot.asks(who, where, `${who.name} 移除以后`))
  for (const asked of after) await bot.answered(asked)
  assert.deepEqual(orders.heard.slice(3), ['【小周（飞书）】小周 移除以后'])
  assert.deepEqual([(await people()).filter(({ isNamed }) => isNamed).map(({ name }) => name), (await alone()).canAct], [['小周'], false])
})

// Against: 小李 had named 小赵, who has no plugin. Somebody else was removed, and 小赵 got nothing but answers from then on, without 小李 knowing of it.
test('小张 is removed, whom the bot does not know: 小李 reads whose names went with that, in the group and in private, until he has named them again or has read it', async () => {
  const chen = await play.colleague('陈工')
  const { li, zhou, bot, chat, put, patch, named } = await group()
  const zhang = await play.colleague('小张', { isSignedIn: false })
  const [zhao, guest] = [play.feishu.person('小赵'), play.feishu.person('客户')]
  for (const person of [zhang.person, zhao]) chat.people.add(person)
  await bot.answered(bot.asks(guest, null, '私聊先问一句'))
  const alone = async () => (await bot.page(li)).people.find(({ who }) => who.id === null)
  const note = async () => (await bot.place(chat)).unnamed
  await put(await alone(), { canAct: true })
  await put(await bot.place(chat), { canAct: true, actors: await named(zhang, { person: zhao }, zhou) })
  assert.deepEqual([await note(), (await alone()).unnamed], [undefined, undefined])

  const at = `/api/users/${zhang.id}`
  await chen.link.call('POST', `${at}/remove`, { goes: await chen.link.call('GET', `${at}/leaving`) })
  const { removed, people } = await note()
  assert.deepEqual([removed, people.map(({ name }) => name).sort()], [['小张'], ['小张', '小赵'].sort()], 'and not 小周, who is known')
  await patch(await bot.place(chat), { actor: { ...people.find(({ name }) => name === '小赵'), isNamed: true } })
  assert.deepEqual((await note()).people.map(({ name }) => name), ['小张'])
  await patch(await bot.place(chat), { isUnnamedRead: true })
  assert.equal(await note(), undefined)

  assert.deepEqual((await alone()).unnamed.removed, ['小张'])
  await patch(await alone(), { canAct: true })
  assert.deepEqual([(await alone()).unnamed, (await alone()).canAct], [undefined, true])
})

// Against: a session was opened to the whole team for that.
test('nobody else can open the session by that, and it is not on the server', async () => {
  const { li, wang, bot, chat, put, named } = await group()
  await put(await bot.place(chat), { canAct: true, actors: await named(wang) })
  await bot.answered(bot.asks(wang, chat, '改一下'))
  for (const who of [li, wang]) assert.deepEqual(await who.link.call('GET', '/api/sessions'), [])
})

test('nor when it is shared with somebody else alone: everybody in the group can have it do something, and none of them can open it', async () => {
  const { li, zhou, bot, chat, put } = await group()
  const orders = await li.session('只给小陈看的', { access: onlyFor(await play.colleague('小陈')) })
  await bot.binds(orders)
  await put(await bot.place(chat), { canAct: true, actAll: true })
  assert.equal(await bot.answered(bot.asks(zhou, chat, '改这里')), '「只给小陈看的」答：改这里')
  assert.equal(orders.heard.length, 1)
  await assert.rejects(zhou.link.call('GET', `/api/sessions/${orders.id}`))
})

// Against: “in private the bot can only answer … but the permission can be changed as well”.
test('somebody who is named in a group gets only answers in private; once that is changed for them, it does something for them alone, and not any more as soon as it is taken back', async () => {
  const { wang, zhou, orders, bot, chat, put, named, own } = await group()
  await put(await bot.place(chat), { canAct: true, actors: await named(wang, zhou) })
  await bot.answered(bot.asks(wang, null, '私聊里改一下'))
  await bot.answered(bot.asks(zhou, null, '小周的私聊'))
  assert.deepEqual(orders.heard, [])
  await put(await own(wang), { canAct: true })
  assert.equal(await bot.answered(bot.asks(wang, null, '现在改')), '「订单」答：现在改')
  await bot.answered(bot.asks(zhou, null, '我也要改'))
  assert.deepEqual(orders.heard, ['【小王（飞书）】现在改'])
  await put(await own(wang), { canAct: false })
  await bot.answered(bot.asks(wang, null, '又改'))
  assert.equal(orders.heard.length, 1)
})

test('nobody but the owner lets it do something, by whatever they send to the server', async () => {
  const { li, wang, bot, chat, put, own } = await group()
  await bot.answered(bot.asks(wang, null, '你好'))
  for (const place of [await bot.place(chat), await own(wang)]) await assert.rejects(put(place, { canAct: true, actAll: true }, wang), refused('not_found'))
  await assert.rejects(wang.link.call('GET', `/api/feishu/bot/places/${(await bot.place(chat)).id}/people`), refused('not_found'))
  assert.equal((await bot.place(chat, li)).canAct, false)
})

test('it is taken back from somebody while their words wait behind others: a copy answers them, and the session does not hear them', async () => {
  const { li, wang, orders, bot, chat, put, named } = await group()
  await put(await bot.place(chat), { canAct: true, actors: await named(wang) })
  orders.holds()
  const [first, second] = [bot.asks(li, chat, '先做这个'), bot.asks(wang, chat, '再改那个')]
  await says(bot, second, '前面还有 1 句')
  await put(await bot.place(chat), { canAct: true, actors: [] })
  orders.goesOn()
  assert.deepEqual([await bot.answered(first), await bot.answered(second)], ['「订单」答：先做这个', '「订单」答：再改那个'])
  assert.deepEqual([orders.heard, orders.copies.length], [['先做这个'], 1])
})

test('its owner writes to it in private: their words go into the session on their computer, also when it is closed and its folder is not in their Orca', async () => {
  const { li, orders, bot } = await group()
  assert.equal(await bot.answered(bot.asks(li, null, '接着改')), '「订单」答：接着改')
  await orders.closes('pay')
  assert.equal(await bot.answered(bot.asks(li, null, '再接着')), '「订单」答：再接着')
  assert.deepEqual([orders.heard, orders.copies], [['接着改', '再接着'], []])
  await play.soon(() => play.feishu.privateChat(bot.app, li.person).messages.some((message) => play.feishu.wordsOf(message).includes('已把文件夹「pay」加到 Orca')))
})

// Against: “my sessions that wait for me: will I be told of all of them?” “No.” Orca tells that itself.
test('it stops for its owner to allow a step: that is said under the question, nobody is written to, and once they have, it goes on there', async () => {
  const { li, wang, orders, bot, chat, put, named } = await group({ isHere: false })
  await put(await bot.place(chat), { canAct: true, actors: await named(wang) })
  const alone = () => play.feishu.messagesIn(play.feishu.privateChat(bot.app, li.person)).length
  const before = alone()
  orders.holds()
  const asked = bot.asks(wang, chat, '把旧的删了')
  await play.soon(() => orders.heard.length === 1)
  await orders.is('waiting')
  await says(bot, asked, '停下来了，等 小李 在 Orca 里点一下')
  pass(10 * 60_000)
  await play.never(() => alone() > before, 10)
  await orders.is('working')
  orders.goesOn()
  assert.equal(await bot.answered(asked), '「订单」答：把旧的删了')
})

// Against: somebody who was just taken back could have it do something again, as another computer still showed them as named.
test('24 号：its owner has the page open on two computers: whoever was taken back on one is not brought back by naming somebody else on the other, nor by any name once it only answers', async () => {
  const { wang, zhou, orders, bot, chat, put, patch, people, named } = await group()
  const place = await bot.place(chat)
  await put(place, { canAct: true, actors: await named(wang) })
  const [first, other] = [(await named(wang))[0], (await named(zhou))[0]] // as the second computer shows them
  await patch(place, { actor: { ...first, isNamed: false } })
  await patch(place, { actor: { ...other, isNamed: true } })
  assert.deepEqual((await people()).filter(({ isNamed }) => isNamed).map(({ name }) => name), ['小周'])
  await bot.answered(bot.asks(wang, chat, '还能改吗'))
  assert.deepEqual(orders.heard, [])
  await patch(place, { canAct: false })
  await assert.rejects(patch(place, { actor: { ...first, isNamed: true } }), refused('only_answers_now'))
  assert.equal((await bot.place(chat)).canAct, false)
  await assert.rejects(patch(place, { actor: { ...first, isNamed: true } }, wang), refused('not_found'))
})

// Against: “only what its owner shares is sent up”, while the server read the last three hundred things of a session every four seconds.
test('7 号：a session that is not shared does something for a group: the server gets nothing of what was said there before, only what came since the question', async () => {
  const { li, wang, orders, bot, chat, put, named } = await group()
  orders.ownerSays('主人以前自己说的')
  await play.soon(() => orders.items.length === 2 && orders.state === 'idle')
  await put(await bot.place(chat), { canAct: true, actors: await named(wang) })
  assert.equal(await bot.answered(bot.asks(wang, chat, '改一下')), '「订单」答：改一下')
  const handedOut = JSON.stringify(li.handedOut)
  assert.ok(handedOut.includes('改一下') && !handedOut.includes('主人以前自己说的'), handedOut)
})

// Against: what the owner said to their agent, bit by bit in a card of the group.
test('its owner speaks in between while the card of a group grows: nothing of what the agent says then stands there, also not on the way', async () => {
  const { li, wang, orders, bot, chat, put, named } = await group()
  const place = await bot.place(chat)
  await put(place, { canAct: true, style: 'stream', actors: await named(wang) })
  orders.holds()
  const asked = bot.asks(wang, chat, '改一下')
  await play.soon(() => bot.says(asked).length > 0)
  await orders.alsoSays('主人插的一句')
  orders.items.push({ seq: orders.items.length + 1, id: 'x', kind: 'assistant', at: new Date().toISOString(), blocks: [{ t: 'text', text: '说给主人听的' }] })
  await play.never(() => bot.says(asked).some((said) => said.includes('说给主人听的')), 20)
  orders.goesOn()
  await play.soon(() => bot.says(asked).some((said) => said.includes('小李 在电脑上接着说了别的')))
  assert.ok(!play.feishu.messagesIn(chat).some((said) => said.includes('说给主人听的')) && li)
})

/** What a server of before has left in the database. */
async function wasBefore(...changes) {
  await team.end()
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  for (const [words, ...given] of changes) db.prepare(words).run(...given)
  db.close()
  await team.start()
}

// Against: that whoever was let in could only be taken back with the whole group.
test('those who could have it do something before people were named stand there by name, and one of them can be taken back alone', async () => {
  const { li, wang, zhou, orders, bot, chat, put, people } = await group({ access: { visibility: 'team', role: 'view' } })
  await orders.share(mayWrite(wang))
  await bot.connects(chat, orders)
  const { openId } = (await people()).find(({ name }) => name === '小周')
  await wasBefore(
    ['UPDATE feishu_bot_ties SET hands = 1'],
    ['INSERT INTO feishu_bot_let_in (session_id, bot_id, open_id, by_id, at, only_asks) VALUES (?, ?, ?, ?, 1, 0)', orders.id, bot.id, openId, li.id]
  )
  await play.soon(async () => (await bot.page(li)).state.is === 'online' && (await li.link.call('GET', '/api/hosts')).some(({ online }) => online))
  const named = async () => (await people()).filter(({ isNamed }) => isNamed).map(({ name }) => name).toSorted()
  assert.deepEqual([await named(), (await bot.place(chat)).canAct], [['小周', '小王'].toSorted(), true])
  assert.equal(await bot.answered(bot.asks(zhou, chat, '以前让过的')), '「订单」答：以前让过的')
  await put(await bot.place(chat), { canAct: true, actors: (await people()).filter(({ name }) => name === '小王') })
  await bot.answered(bot.asks(zhou, chat, '收回以后'))
  await bot.answered(bot.asks(wang, chat, '小王的还在'))
  assert.deepEqual([orders.heard, orders.copies.length], [['【小周（飞书）】以前让过的', '【小王】小王的还在'], 1])
})

// Against: everybody in a group read what the session is called, also those who cannot open it, and its owner had never said that they may.
test('22 号：a group reads whose agent it is and not what the session is called, though it is shared, and so does a colleague in private, but not its owner; what its owner has written into the heading stands there, and what stood there by itself is gone with the update', async () => {
  const { li, wang, bot, chat, patch } = await group({ access: { visibility: 'team', role: 'view' } })
  const heads = async (where, who = wang) => { const asked = bot.asks(who, where, '看一下'); await bot.answered(asked); return bot.says(asked).some((said) => said.includes('小李 的 AI · 订单')) }
  const introduced = (where, words) => play.soon(() => play.feishu.messagesIn(where).some((said) => said.includes(words)))
  await introduced(chat, '由 小李 的 AI 来答。')
  assert.deepEqual([await heads(chat), await heads(null), await heads(null, li)], [false, false, true])
  await patch(await bot.place(chat), { head: '{会话名}' })
  assert.equal(await heads(chat), true)
  const next = await bot.group('下一个群', [li, wang])
  await introduced(next, '由 小李 的「订单」来答。')

  const [first, second] = [await bot.place(chat), await bot.place(next)]
  await patch(second, { head: '{会话名} · 急' })
  await wasBefore([`UPDATE feishu_bot_places SET head_at = NULL, head = CASE kind WHEN 'own' THEN '{会话名}' ELSE head END`])
  const inPrivate = async () => (await bot.page(li)).people.map(({ who, head }) => [who.name, head]).toSorted()
  assert.deepEqual(await inPrivate(), [['小李', '{会话名}'], ['小王', ''], ['小周', '']].toSorted())
  const headOf = async (where) => (await bot.place(where)).head
  assert.deepEqual([await headOf(chat), await headOf(next)], ['', '{会话名} · 急'])
  await patch(first, { head: '{会话名}' })
  await wasBefore()
  assert.equal(await headOf(chat), '{会话名}', 'they have said so by now')
})

// Against: “why do I have to say yes?”, for whoever still waited for that.
test('somebody waited for the owner to say yes, at a server of before: they are answered, and nothing is left for the owner to do', async () => {
  const { li, wang, bot } = await group()
  li.computerGoes()
  await play.soon(async () => !(await li.link.call('GET', '/api/hosts')).some(({ online }) => online))
  const asked = bot.asks(wang, null, '等着点头的')
  await says(bot, asked, '小李 的电脑没连上')
  await wasBefore([`UPDATE feishu_bot_asks SET how = 'no', owner_id = ?, until = at + 86400000`, li.id])
  await li.computerComes()
  assert.equal(await bot.answered(asked), '「订单」答：等着点头的')
  assert.deepEqual((await li.link.call('GET', '/api/feishu/bot/todo')).asking, [])
})
