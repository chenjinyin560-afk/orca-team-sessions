/** Which bot says in a group what changes in an iteration, once somebody has chosen it: that one, or none, and then it is said why. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SPACE, SPRINT } from '../../test/fake-meegle.mjs'
import { botTeam } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const HERE = { space: SPACE.key, iteration: SPRINT, name: '第一个迭代', link: '' }

/** 小李 has two bots; both are in the first group, and only the second one in the other. */
async function twoBots() {
  const li = await play.colleague('小李')
  const [one, two] = [await play.bot(li, '甲'), await play.bot(li, '乙')]
  const both = await one.group('两个都在', [li])
  await play.feishu.addBot(both, two.app)
  const other = await two.group('只有乙在', [li])
  await play.soon(async () => (await two.place(both))?.isExternal === false)
  const set = async (edit, id = null) => {
    const { subId, told } = await li.link.call('POST', '/api/feishu/project/subs', { ...HERE, id, kind: 'group', edit })
    return { id: subId, sub: told.subs.find((sub) => sub.id === subId), groups: told.groups }
  }
  const tries = (id) => li.link.call('POST', `/api/feishu/project/subs/${id}/try`)
  /** Who has said something in a group, by the name of the bot. */
  const saidIn = (chat) => chat.messages.filter(({ by }) => [one.app, two.app].includes(by)).map(({ by }) => by.name)
  return { li, one, two, both, other, set, tries, saidIn }
}

test('two bots are in a group: the one that was chosen says it; when that one is stopped the other does not speak in its place, and it is said why', async () => {
  const { li, one, two, both, set, tries, saidIn } = await twoBots()
  const { id, sub, groups } = await set({ chat: both.id, bot: two.id })
  assert.deepEqual([sub.bot, sub.every], [two.id, 5])
  assert.deepEqual(groups.filter(({ chat }) => chat === both.id).map(({ bot }) => bot.name).sort(), ['乙', '甲'].sort())
  await tries(id)
  assert.deepEqual(saidIn(both), ['乙'])
  await li.link.call('PATCH', `/api/feishu/bot/one/${two.id}`, { isOn: false })
  await assert.rejects(tries(id), refused('not_sent', /「乙」停着，没有说/))
  assert.deepEqual(saidIn(both), ['乙'])
  assert.equal((await set({ bot: one.id }, id)).sub.bot, one.id)
  await tries(id)
  assert.deepEqual(saidIn(both), ['乙', '甲'])
})

test('a bot is not chosen for a group that it is not in: nothing changes by that; and another group is not spoken to by the bot of the one before', async () => {
  const { one, two, both, other, set } = await twoBots()
  const { id } = await set({ chat: other.id, bot: two.id })
  await assert.rejects(set({ bot: one.id }, id), refused('not_in_group', /不在这个群里，重新选一个群/))
  const { sub } = await set({ on: true }, id)
  assert.deepEqual([sub.bot, sub.chat], [two.id, other.id])
  const moved = (await set({ chat: both.id }, id)).sub
  assert.deepEqual([moved.chat, 'bot' in moved], [both.id, false], 'as a panel of before chooses only the group')
})

test('the bot was taken out of the group: what was chosen can still be saved as it is, and be turned off', async () => {
  const { two, other, set, tries } = await twoBots()
  const { id } = await set({ chat: other.id, bot: two.id })
  await play.feishu.removeBot(other, two.app)
  await play.soon(async () => !await two.place(other))
  await assert.rejects(tries(id), refused('not_sent', /「乙」不在这个群里/))
  assert.equal((await set({ chat: other.id, bot: two.id, on: false }, id)).sub.on, false)
})

test('it is said again after five minutes, half an hour or an hour, and after nothing else', async () => {
  const { both, set } = await twoBots()
  const { id } = await set({ chat: both.id, every: 30 })
  assert.equal((await set({ on: true }, id)).sub.every, 30)
  await assert.rejects(set({ every: 1 }, id), refused('bad_input', /every 不对/))
})

test('91-41 小李 has a bot of theirs subscribe: it says it to them alone, in their private chat, or in a group that they choose; once it does not know them any more it says nothing, and the line says why', async () => {
  const { li, one, two, both, set, tries, saidIn } = await twoBots()
  const { id, sub } = await set({ chat: null, bot: one.id })
  assert.deepEqual([sub.chat, sub.bot, sub.everyones, sub.what], [null, one.id, false, ['new', 'reopen', 'state', 'comment']])
  const alone = () => play.feishu.messagesIn(play.feishu.privateChat(one.app, li.person)).filter((said) => said.includes('缺陷 · 第一个迭代'))
  await tries(id)
  assert.deepEqual([alone().length, saidIn(both)], [1, []])
  // Another bot, in a group: the same one of theirs, and all of it again.
  const moved = await set({ chat: both.id, bot: two.id })
  assert.deepEqual([moved.id, moved.sub.everyones], [id, true])
  await tries(id)
  assert.deepEqual([alone().length, saidIn(both)], [1, ['乙']])
  await set({ chat: null, bot: one.id })
  await li.link.call('DELETE', '/api/feishu/bot/me')
  await assert.rejects(tries(id), refused('not_sent', /「甲」认不出你了，没法私聊/))
  await assert.rejects(set({ chat: null, bot: one.id, on: true }), refused('not_known', /还认不出你/))
  assert.equal(alone().length, 1)
})

// Against: “缺陷 · 第一个迭代 · 13:30 · 13:30” over what a bot said in a group. What goes to an address, feishu-telling.test.mjs looks at.
test('41 号：over what a bot says of an iteration the time stands once, in a group and to its owner alone', async () => {
  const { li, one, both, set, tries } = await twoBots()
  const over = (chat) => play.feishu.messagesIn(chat).flatMap((said) => said.split('\n')).filter((line) => line.includes('第一个迭代'))
  for (const [chosen, chat] of [[{ chat: both.id, bot: one.id }, both], [{ chat: null, bot: one.id }, play.feishu.privateChat(one.app, li.person)]]) {
    await tries((await set(chosen)).id)
    assert.equal(over(chat).length, 1)
    assert.match(over(chat)[0], /^\*\*缺陷 · 第一个迭代 · \d\d:\d\d\*\*$/)
  }
})
