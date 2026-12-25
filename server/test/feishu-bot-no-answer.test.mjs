/** Somebody asks in Feishu, and the agent cannot answer: they hear why, in the sentence that stands in the panel, too. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { now, pass } from '../clock.mjs'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)

const CASES = [
  ['its server cannot be reached', 'API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)', '小李 的 AI 没能回答：连不上它的服务器，连接被拒绝。'],
  ['nobody is signed in', 'Not logged in · Please run /login', '小李 的 AI 没能回答：没有登录，或者登录过期了。'],
  ['something that nobody has a sentence for', 'It rains.', '小李 的 AI 出错了，没能回答。原因在他的会话里。']
]

test('whoever asked reads why there is no answer, and not the words of the program as if they were one; what is asked after that is answered', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  const bot = await play.bot(li)
  const group = await bot.group('订单群', [li, wang], { session: orders, hands: true })
  for (const [what, words, told] of CASES) {
    orders.failsWith = words
    const asked = bot.asks(wang, group, `问：${what}`)
    await play.soon(() => bot.says(asked).some((said) => said.includes(told)))
    assert.deepEqual(bot.answers(asked), [], what)
  }
  orders.failsWith = ''
  assert.equal(await bot.answered(bot.asks(wang, group, '好了吗')), '「订单」答：好了吗')
})

// Against: the address of a proxy inside a company, in a group that people of another one can be in.
test('11 号、20 号：an error that nobody has a sentence for is said in the agent’s own words to its owner alone, in their panel, and nowhere in Feishu', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  const bot = await play.bot(li)
  const group = await bot.group('订单群', [li, wang], { session: orders, hands: true })
  const [first, second] = ['API Error: 404 Not Found (https://proxy.internal.example:8443/anthropic/v1/messages)', 'team “示例科技-研发” has no such deployment']
  orders.failsWith = `${first}\n${second}`
  const asked = bot.asks(wang, group, '在吗')
  await play.soon(() => bot.says(asked).some((said) => said.includes('小李 的 AI 出错了，没能回答。原因在他的会话里。')))
  const inFeishu = JSON.stringify([bot.says(asked), play.feishu.messagesIn(group)])
  assert.ok(!/internal|8443|示例科技/.test(inFeishu), inFeishu)
  const logged = async (who) => (await bot.page(who)).log.find(({ words }) => words === '在吗')
  assert.deepEqual([(await logged(li)).why, (await logged(li)).detail], ['小李 的 AI 出错了，没能回答。原因在他的会话里。', `它说：${first} ${second}`])
})

/** What a copy says of a try: with which number its server refused it, null where that was not reached. */
const TRIES = [[null, '连不上它的服务器'], [401, '没有登录，或者登录过期了'], [429, '它的服务器暂时限流了'], [500, '它的服务器太忙，或者出错了'], [408, '模型那边还没有回答']]

// Against: “正在看这个会话，比较长” for two minutes, and then that it was not done yet, while the agent did not get through to its model.
test('11 号：a copy tries again to reach its model: whoever asked reads what is in the way and which try it is, in a group and in private, and never that the session is long; the answer takes the place of that', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单')
  const bot = await play.bot(li)
  const group = await bot.group('订单群', [li, wang], { session: orders })
  for (const [status, why] of TRIES) {
    orders.holds()
    orders.copyTries = [{ nth: 3, status, wait: 2_000 }, { nth: 4, status, wait: 60_000 }]
    const asked = bot.asks(wang, group, `问：${status}`)
    const says = (words) => bot.says(asked).some((said) => said.includes(words))
    await play.soon(() => says(`${why}，正在自己重试，第 4 次`))
    await play.never(() => says('正在看这个会话'), 20)
    orders.goesOn()
    assert.equal(await bot.answered(asked), `「订单」答：问：${status}`)
    assert.ok(!says('正在自己重试'))
  }
})

test('11 号：it got through with the last try, and thinks: it is not said any more that it tries', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单')
  const bot = await play.bot(li)
  const group = await bot.group('订单群', [li, wang], { session: orders })
  orders.holds()
  orders.copyTries = [{ nth: 3, status: null, wait: 2_000 }]
  const asked = bot.asks(wang, group, '在吗')
  const says = (words) => bot.says(asked).some((said) => said.includes(words))
  await play.soon(() => says('第 3 次'))
  pass(20_000)
  await play.soon(() => says('正在看这个会话') && !says('正在自己重试'))
  orders.goesOn()
  await bot.answered(asked)
})

test('11 号：the session itself tries again, in a chat of Orca’s: the group reads the same as its page says', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  const bot = await play.bot(li)
  const group = await bot.group('订单群', [li, wang], { session: orders, hands: true })
  orders.holds()
  const asked = bot.asks(wang, group, '改一下')
  await play.soon(() => orders.heard.length === 1 && orders.state === 'working')
  const failed = { text: 'Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)', retry: { nth: 5, most: 10, until: now() + 60_000 } }
  await li.link.call('PUT', `/api/sessions/${orders.id}/state`, { hostId: li.hostId, state: 'working', inChat: true, failed })
  await play.soon(() => bot.says(asked).some((said) => said.includes('连不上它的服务器，连接被拒绝，正在自己重试，第 5 次')))
  orders.goesOn()
  assert.equal(await bot.answered(asked), '「订单」答：改一下')
  assert.ok(!bot.says(asked).some((said) => said.includes('正在自己重试')))
})

test('a program that goes on saying that it is at work after that does not keep them waiting', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  const bot = await play.bot(li)
  const group = await bot.group('订单群', [li, wang], { session: orders, hands: true })
  Object.assign(orders, { failsWith: 'Not logged in · Please run /login', staysAtWork: true })
  const asked = bot.asks(wang, group, '在吗')
  await play.soon(() => bot.says(asked).some((said) => said.includes('没能回答：没有登录')))
})
