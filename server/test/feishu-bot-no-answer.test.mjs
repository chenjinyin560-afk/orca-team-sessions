/** Somebody asks in Feishu, and the agent cannot answer: they hear why, in the sentence that stands in the panel, too. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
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
    await play.never(() => says('可能这个会话比较长'), 20)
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
  await play.soon(() => says('可能这个会话比较长') && !says('正在自己重试'))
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

test('11 号：a session that is not shared tries again, or says nothing at all in its terminal: that is read in a group, and by its owner in private; and the answer takes the place of it', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { isHere: true })
  const bot = await play.bot(li)
  await bot.binds(orders)
  const group = await bot.group('订单群', [li, wang], { session: orders, hands: true })
  for (const [who, where] of [[wang, group], [li, null]]) {
    orders.holds()
    const asked = bot.asks(who, where, '改一下')
    const says = (words) => bot.says(asked).some((said) => said.includes(words))
    await play.soon(() => says('半分钟没有动静了：可能连不上模型'))
    orders.failed = { from: 'agent', text: 'Connection refused (ECONNREFUSED)', failed: true, retry: { nth: 4, most: 10, until: now() + 3_600_000 } }
    await play.soon(() => says('连不上它的服务器，连接被拒绝，正在自己重试，第 4 次'))
    orders.failed = null
    orders.goesOn()
    assert.equal(await bot.answered(asked), '「订单」答：改一下')
    assert.ok(!says('没有动静') && !says('正在自己重试'))
  }
})

// Against: a card that said for a day that it was worked on, as the agent had not even started.
test('11 号：only Orca knows why there is no answer: that is said as well, of a session that is shared and of one that is not; of the latter, its words stay on the computer', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const bot = await play.bot(li)
  const its = 'spawn claude ENOENT at /home/li/某个项目'
  for (const [name, how] of [['没共享的', { isHere: true }], ['共享的', { access: { visibility: 'team', role: 'view', ...mayWrite(wang) } }]]) {
    const session = await li.session(name, how)
    const group = await bot.group(`${name}群`, [li, wang], { session, hands: true })
    session.holds()
    const asked = bot.asks(wang, group, `叫${name}改`)
    await play.soon(() => session.heard.length === 1 && session.state === 'working')
    if (how.isHere) Object.assign(session, { state: 'idle', failed: { from: 'agent', text: its, failed: true } })
    else await li.link.call('PUT', `/api/sessions/${session.id}/state`, { hostId: li.hostId, state: 'idle', inChat: true, failed: { text: its } })
    await play.soon(() => bot.says(asked).some((said) => said.includes('小李 的 AI 出错了，没能回答。原因在他的会话里。')))
    assert.ok(!bot.says(asked).some((said) => said.includes('ENOENT')))
    const { detail = '' } = (await bot.page(li)).log.find(({ words }) => words === `叫${name}改`)
    assert.equal(detail, how.isHere ? '' : `它说：${its}`)
    if (how.isHere) assert.ok(!kept(`叫${name}改`).includes('某个项目'))
  }
})

/** All that the server has written down of a question. */
const kept = (words) => {
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  const row = JSON.stringify(db.prepare('SELECT * FROM feishu_bot_asks WHERE words = ?').get(words))
  db.close()
  return row
}

// Against: the folder of a session that is not shared, at the server.
test('7 号：a copy of a session that is not shared gives no answer: its owner reads what helps, and nothing of the session is written down at the server; of one that is shared they read the very words', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const bot = await play.bot(li)
  const fails = { code: 'no_folder', message: '这个会话的文件夹不在了', detail: '没有找到 /home/li/某个项目。\n把它的文件夹放回去，或者换一个会话来答。', next: '把它的文件夹放回去，或者换一个会话来答。' }
  for (const [name, how, detail] of [['没共享的', { isHere: true }, fails.next], ['共享的', {}, fails.detail]]) {
    const session = await li.session(name, how)
    const group = await bot.group(`${name}群`, [li, wang], { session })
    session.copyFails = fails
    const asked = bot.asks(wang, group, `问${name}`)
    await play.soon(() => bot.says(asked).some((said) => said.includes('没有答成：这个会话的文件夹不在了')))
    assert.equal((await bot.page(li)).log.find(({ words }) => words === `问${name}`).detail, detail)
    assert.equal(kept(`问${name}`).includes('某个项目'), how.isHere !== true)
  }
})

// Against: “复制出来的那一份没有答成”, of which nobody who asked knew what it was, nor where to look.
test('an error of the agent that nobody has sorted: whoever asked reads whose agent it was, and that its owner can see why; the owner reads the very words, or where they are, and nobody else does', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const bot = await play.bot(li)
  const its = 'claude 说：upstream 10.0.0.7 went away'
  for (const [nth, [how, message, detail]] of [[{}, '主人的 claude 出错了', its], [{ isHere: true }, '主人的 claude 出错了', 'AI 的原话没有传到服务器，记在那台电脑上：Orca 左边“插件 → 团队会话”的日志里。'], [{}, '复制出来的那一份没有答成', its]].entries()) {
    const session = await li.session(`会话${nth}`, how)
    const group = await bot.group(`群${nth}`, [li, wang], { session })
    session.copyFails = { code: 'failed', message, detail: its, next: '' }
    const asked = bot.asks(wang, group, `问${nth}`)
    const whose = message.includes('claude') ? 'claude' : 'AI'
    await play.soon(() => bot.says(asked).some((said) => said.includes(`没有答成：小李 的 ${whose} 出错了。原因 小李 在 Orca 的“飞书 → 消息”里看得到。`)))
    assert.ok(!play.feishu.messagesIn(group).some((said) => said.includes('10.0.0.7')))
    const logged = (await bot.page(li)).log.find(({ words }) => words === `问${nth}`)
    assert.deepEqual([logged.why, logged.detail], [`小李 的 ${whose} 出错了`, detail])
    assert.equal(kept(`问${nth}`).includes('10.0.0.7'), how.isHere !== true)
  }
})

// Against: “ENOENT: no such file or directory, open '/home/…'” in a group.
test('something fails on the computer that nobody thought of: the group reads that, and nowhere the words of the system, which name folders', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { isHere: true })
  const bot = await play.bot(li)
  const group = await bot.group('订单群', [li, wang], { session: orders })
  orders.copyThrows = "ENOENT: no such file or directory, open '/home/li/某个项目/notes.txt'"
  const asked = bot.asks(wang, group, '在吗')
  await play.soon(() => bot.says(asked).some((said) => said.includes('没有答成：那台电脑上出了没有想到的问题，原因在它的日志里')))
  assert.ok(!JSON.stringify([bot.says(asked), await bot.page(li)]).includes('某个项目') && !kept('在吗').includes('某个项目'))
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
