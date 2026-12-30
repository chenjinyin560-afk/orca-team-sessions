/** What a member has the bot say in a group, where Feishu does not answer: whether it stands there, only Feishu knows. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { botTeam } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)

const isSaid = ({ method, path, body }) => method === 'POST' && path === '/open-apis/im/v1/messages' && body.content.includes('可以测了')
async function group() {
  const li = await play.colleague('小李')
  const bot = await play.bot(li)
  const chat = await bot.group('发布群', [li])
  const { chat: named } = (await li.link.call('GET', '/api/feishu/bot/groups'))[0]
  return { li, bot, chat, says: (text) => li.link.call('POST', '/api/feishu/bot/tell', { chat: named, about: 'defect 5012345', text }), there: () => play.feishu.messagesIn(chat).filter((words) => words.includes('可以测了')) }
}

test('the answer to it gets lost: nobody is told that it was not sent, and with the same words it is there once', async () => {
  const { says, there } = await group()
  play.feishu.loseNext(isSaid)
  // What it says when it is asked again does not say what became of the first time.
  play.feishu.refuseNext(isSaid, { code: 230099 })
  await assert.rejects(says('登录可以测了'), refused('unsure', /不确定/))
  assert.equal(there().length, 1)
  await says('登录可以测了')
  assert.equal(there().length, 1)
})

test('what Feishu refuses, and what never got as far as that, was surely not sent', async () => {
  const { says, there } = await group()
  play.feishu.refuseNext(isSaid, { code: 230099 })
  await assert.rejects(says('登录可以测了'), refused('not_sent', /没有发出去/))
  assert.equal(there().length, 0)
})

// Against: one more message in the group after its owner had stopped the bot.
test('the bot is stopped while something waits behind another: that is not said any more', async () => {
  const { li, bot, says, there } = await group()
  const first = play.feishu.hold(isSaid)
  const [one, two] = [says('登录可以测了'), says('导出可以测了')]
  two.catch(() => {})
  await first.reached
  await li.link.call('PATCH', `/api/feishu/bot/one/${bot.id}`, { isOn: false })
  first.release()
  await one.catch(() => {}) // it was on its way to Feishu already
  await assert.rejects(two, refused('no_bot', /停着/))
  assert.ok(!there().some((words) => words.includes('导出')))
})
