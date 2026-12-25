/**
 * 飞书项目 from one end to the other: the panel of 小李 with the real worker behind it, a real team server, a stand-in for
 * Feishu and its tool, and 小王 on another computer, who tests what 小李 repairs. Each command starts a program, and a
 * round has several, so these wait for longer than other flows do.
 * Against, in the reviews of 飞书项目: Codex 1 and 4 (who sees a defect), Codex 7 (whose drafts they are), Codex 11 and Gemini 12
 * (two at once), Codex 6 and Gemini 14 (the connection is lost), and a comment on the wrong defect.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import http from 'node:http'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { seenMark } from '../../../host/feishu/seen-mark.mjs'
import type { ServerLink } from '../../../host/link.mjs'
import { pass } from '../../../server/clock.mjs'
import { fakeFeishu, FIXER, LI, NEXT_SPRINT, SPACE, SPRINT, WANG } from '../../../test/fake-meegle.mjs'
import { computerOf } from '../../../test/feishu-colleague.mjs'
import { startClaude } from '../../../test/stand-ins.mjs'
import { openFlow, SESSION, type Flow } from './flow'

let flow: Flow
let folder: string
let feishu: ReturnType<typeof fakeFeishu>
let meegle: ReturnType<typeof feishu.install>
let wang: ReturnType<typeof computerOf>
let linkOfWang: ServerLink
const PATH = process.env.PATH

beforeEach(async () => {
  flow = await openFlow()
  folder = mkdtempSync(path.join(tmpdir(), 'flow-feishu-'))
  feishu = fakeFeishu(folder)
  meegle = feishu.install(homedir(), LI)
  process.env.PATH = `${meegle.path}${path.delimiter}${PATH}`
  linkOfWang = await flow.colleague('小王')
  wang = computerOf(linkOfWang, feishu, WANG)
})
afterEach(async () => {
  const { errors } = flow.page
  meegle.go()
  await flow.close()
  process.env.PATH = PATH
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  assert.deepEqual(errors, [])
})

async function until<T>(check: () => T | Promise<T>, limit = 20_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + limit; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) {
    const found = await check()
    if (found) return found as NonNullable<T>
  }
  throw new Error(`Did not happen: ${check}\nOn screen: ${flow.page.text()}`)
}
const shows = (words: string | RegExp) => until(() => flow.page.shows(words))
const press = async (what: string): Promise<void> => {
  await until(() => {
    const found = flow.page.find(what) as HTMLButtonElement | null
    return found && !found.disabled
  })
  await flow.page.click(what)
}
/** Lists tell of a change to the second. */
const later = (ms = 2_100) => new Promise((resolve) => setTimeout(resolve, ms))

/** 小李 joins the team with this computer, on which they have one session. */
async function join(): Promise<void> {
  const { page } = flow
  await page.click('分开填')
  await page.type('#join-server', flow.server)
  await page.type('#join-name', '小李')
  await page.type('#join-code', await flow.invite())
  await page.click('加入')
  await until(() => page.root.querySelector('[role=tab]'))
  await page.click('我的')
  await shows('修登录')
}
async function openList(): Promise<void> {
  await press('飞书') // it is there once the server has said what it can do
  await press('项目')
  await until(() => flow.page.find('[aria-label^="迭代："]') && flow.page.find('.feishu-subline'))
}
async function openDefect(number: string): Promise<void> {
  await press(`[data-key="feishu defect ${SPACE.key}/${number}"]`)
  await until(() => box() && beside().includes(feishu.defect(number).title))
}
const beside = () => flow.page.root.querySelector('.right')?.textContent ?? ''
const box = () => flow.page.root.querySelector<HTMLTextAreaElement>('.right .feishu-say textarea')
const saidOn = (number: string) => feishu.defect(number).comments.map(({ text }: { text: string }) => text)
/** The Orca of 小李 has looked at the iteration once. */
const isLooked = () => until(async () => (await flow.ask('feishu.project.told', { space: SPACE.key, iteration: SPRINT }) as { value: { readAt: number | null } }).value.readAt !== null)
/** As 小王 subscribes to the same iteration: their computer looks when the test says so. */
const OF_WANG = { space: SPACE.key, iteration: SPRINT, name: '第一个迭代', link: '', id: null, kind: 'session', edit: { place: 'of 小王' } }
/** 小李 has the iteration told to their session. */
async function subscribe(): Promise<void> {
  await press('.feishu-subline')
  await press('[aria-label^="发进哪个会话："]')
  await press('.pick-one[title="修登录"]')
  await until(() => flow.page.find('[aria-label="发进哪个会话：修登录"]') && flow.page.find('[aria-label="做什么：收到以后：只告诉我，先不动手"]'))
  await isLooked()
}
/** Both have subscribed to it: what one computer reads, the other one need not. */
async function follow(): Promise<void> {
  await wang.call('subs', OF_WANG)
  await subscribe()
}

test('小王 sends two defects back, and 小李 sees one of them in Feishu: that one is among what happened today, and nothing of the other is anywhere', async () => {
  const seen = feishu.put({ state: '已修复' })
  const hidden = feishu.put({ state: '已修复', title: '只有小王看得到的', hiddenFrom: [LI] })
  await join()
  await openList()
  await follow()
  await wang.round()
  await later()
  for (const number of [hidden, seen]) feishu.does(WANG, number, { to: '重新打开', comment: `没修好 ${number}` })
  await wang.round()
  await shows(`…${seen.slice(-4)} 退回来了（小王）`)
  assert.ok(!flow.page.shows('只有小王看得到的') && !flow.page.shows(`…${hidden.slice(-4)}`), flow.page.text())
  await flow.page.click('待办')
  assert.equal(flow.page.root.querySelector('[role=tab][aria-selected=true]')?.textContent, '待办', 'nothing counts there')
  assert.ok(flow.page.root.querySelectorAll('.u-stack').length === 0 && flow.page.shows('现在没有等你的事'), `60 号：nothing of 飞书项目 is in 待办: ${flow.page.text()}`)
  assert.equal(feishu.calls('comment add').length + feishu.calls('workflow transition-state').length, 0, 'nothing was written in Feishu by all this')
})

test('a comment goes to the defect that it was written on, once, though another is open by the time that it is there; what is written on that one is there again when the panel is opened anew', async () => {
  const [one, two] = [feishu.put(), feishu.put()]
  await join()
  await openList()
  await openDefect(one)
  await flow.page.type('写评论', '给第一张的')
  meegle.mood('late comment add')
  await flow.page.click('发表评论')
  await until(() => meegle.waits())
  await openDefect(two)
  assert.equal(box()!.value, '')
  await flow.page.type('写评论', '给第二张的')
  meegle.go()
  await shows('评论发表了。')
  assert.deepEqual([saidOn(one), saidOn(two), box()!.value], [['给第一张的'], [], '给第二张的'])
  await later(1_500)
  await flow.reopen()
  await until(() => box()?.value === '给第二张的')
  meegle.mood()
  await flow.page.click('发表评论')
  await until(() => saidOn(two).length > 0)
  assert.deepEqual([saidOn(one), saidOn(two)], [['给第一张的'], ['给第二张的']])
})

test('两人同时改: neither the status nor the text of 小王 is written over, and what both wrote is there in the end', async () => {
  const number = feishu.put({ note: '第一行\n第二行\n第三行' })
  await join()
  await openList()
  await openDefect(number)
  await flow.page.click('.right .feishu-statebtn')
  await until(() => flow.page.find('已修复'))
  feishu.does(WANG, number, { to: '已关闭' })
  await flow.page.click('已修复')
  await shows('没有改：小王 刚刚已经改成了 已关闭。')
  assert.equal(feishu.defect(number).state, '已关闭')

  await flow.page.click('.right [role=alert] .btn.ghost')
  await press('改备注')
  await flow.page.type('备注', '第一行\n第二行\n第三行，小李改的')
  feishu.does(WANG, number, { note: '第一行，小王改的\n第二行\n第三行' })
  await flow.page.click('存到飞书')
  const both = '第一行，小王改的\n第二行\n第三行，小李改的'
  await until(() => (flow.page.find('备注') as HTMLTextAreaElement | null)?.value === both)
  assert.equal(feishu.defect(number).note, '第一行，小王改的\n第二行\n第三行', 'nothing is written before 小李 has seen the whole of it')
  await press('存到飞书')
  await until(() => feishu.defect(number).note === both)
})

test('换人登录: what 小李 wrote is not there for 小王 on the same computer, and is there again for 小李', async () => {
  const number = feishu.put()
  await join()
  await openList()
  await openDefect(number)
  await flow.page.type('写评论', '小李写到一半')
  await later(1_000)
  const change = async (to: string, name: string) => {
    await press('账号')
    await press('退出登录')
    await press('[aria-modal=true] .btn.danger')
    await press('登录飞书')
    await shows('正在等待扫码')
    assert.equal(box(), null, 'nothing of the defect is there for nobody')
    meegle.agrees(to)
    await until(() => flow.page.shows('我的飞书账号') && flow.page.shows(name))
    await press('项目')
    await openList()
    await openDefect(number)
    await until(() => beside().includes(`以 ${name} 的名义写在飞书的单子上`))
  }
  await change(WANG, '小王')
  await later(1_000)
  assert.equal(box()!.value, '')
  await change(LI, '小李')
  await until(() => box()!.value === '小李写到一半')
})

test('断线: Feishu is still there while the team server is not, and what happened meanwhile is told once that is back', async () => {
  const number = feishu.put({ state: '已修复' })
  await join()
  await openList()
  await follow()
  await wang.round()
  flow.away()
  await shows('连不上团队服务器，正在重试。')
  await openDefect(number)
  await flow.page.type('写评论', '断线的时候写的')
  await flow.page.click('发表评论')
  await until(() => saidOn(number).length === 1)
  await later()
  feishu.does(WANG, number, { to: '重新打开' })
  await wang.round()
  flow.back()
  await until(() => !flow.page.shows('连不上团队服务器，正在重试。'))
  await press('.feishu-subline')
  await shows(/…\d{4} 退回来了/)
  assert.deepEqual(saidOn(number), ['断线的时候写的'], 'once')
})

test('小王 has an agent at it, in a session that is shared: 小李 reads that on the defect', async () => {
  const number = feishu.put()
  const { title, updatedAt } = feishu.defect(number)
  await join()
  const { id: hostId } = await linkOfWang.call('POST', '/api/hosts', { name: '小王的电脑', place: 'local' })
  await linkOfWang.call('POST', '/api/sessions', { hostId, sourceId: 'of-wang', title: '修导出', project: 'web', shared: true, access: { visibility: 'team', role: 'view' } })
  await wang.call('work', { number, mark: seenMark({ number, title, updatedAt }), sourceId: 'of-wang', state: 'working' })
  await openList()
  await openDefect(number)
  await shows('小王 的 Claude 正在修')
})

// ----- in his own words: 40 to 43 of what he asked for -----

/** A press on something that opens a list, and on one of that. */
async function choose(field: string, name: string): Promise<void> {
  await press(`[aria-label^="${field}："]`)
  await press(`.pick-one[title="${name}"]`)
}

/** An Orca looks once a minute; the rest is for a slow computer. */
const WITHIN_A_MINUTE = 90_000

test('91-40 “在迭代上选我的一个会话去订阅关于我的缺陷，不是在 bug 上选会话”：小李 chooses their session on the iteration; 小王 gives them a defect in Feishu, and within a minute it is in that session; when 小王 sends it back, that is there too; 小王 finds nothing of what 小李 has chosen; on a defect there is no session to be chosen', async () => {
  const claude = await startClaude({ root: folder, home: homedir(), sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'terminal' } })
  try {
    await claude.become('idle')
    flow.host.respond('terminal.focus', () => ({ focused: true }))
    const inSession = async () => (await claude.commands({ keep: true })).filter((what: string) => what.startsWith('send 飞书里的缺陷'))
    const number = feishu.put({ title: '登录报 500', roles: { [FIXER]: [WANG] } })
    await join()
    await openList()
    await subscribe()
    await later()
    // Nobody else has subscribed, and nothing is pressed: the Orca of 小李 finds it by itself.
    feishu.does(WANG, number, { roles: { [FIXER]: [LI] } })
    await until(async () => (await inSession()).length === 1, WITHIN_A_MINUTE)
    assert.match((await inSession())[0], new RegExp(`…${number.slice(-4)} 有动静：.*指给了 小李.*先不要动手`))

    const theirs = await wang.toldIn(SPRINT, SPACE.key)
    assert.deepEqual(theirs.subs, [])
    assert.ok(!/小李|修登录/.test(JSON.stringify(theirs)), JSON.stringify(theirs))

    // 小王 subscribes as well: what their computer reads first, 小李 need not wait for.
    await wang.call('subs', OF_WANG)
    await wang.round()
    await claude.become('idle')
    feishu.does(WANG, number, { to: '已修复' })
    await later()
    feishu.does(WANG, number, { to: '重新打开', comment: '还是报错' })
    await wang.round()
    await until(async () => (await inSession()).some((what: string) => what.includes('退回来了')))

    await flow.page.click('刷新')
    await openDefect(number)
    assert.ok(!/选一个会话|交给会话|发进哪个会话/.test(beside()) && !flow.page.root.querySelector('.right [aria-label*="会话"]'), beside())
  } finally {
    claude.end()
  }
})

// Guards beta.5: the plugin gave what it had read within the last minute also to whoever pressed 刷新.
test('42 号：小王 files a ticket in Feishu while 小李 has the list open: 刷新 brings it at once, though the list was read a moment ago', async () => {
  feishu.put({ title: '登录报 500' })
  await join()
  await openList()
  await shows('登录报 500')
  feishu.put({ title: '刚提的一张' })
  await flow.page.click('刷新')
  await shows('刚提的一张')
  assert.ok(flow.page.shows('刚刚看过飞书'), flow.page.text())
})

test('91-42 “看到全部迭代、缺陷、成员，能改状态、备注、评论”：小李 finds both iterations, the defects of one and who has them, and what they change there is so in Feishu', async () => {
  const [number, other] = [feishu.put({ title: '登录报 500', note: '点登录' }), feishu.put({ title: '导出是空的', roles: { [FIXER]: [WANG] } })]
  const later2 = feishu.put({ title: '下一轮的', iterations: [NEXT_SPRINT] })
  await join()
  await openList()
  await press('[aria-label^="迭代："]')
  assert.deepEqual([...flow.page.root.querySelectorAll('.pick-one')].map((one) => one.getAttribute('title')), ['第一个迭代', '第二个迭代'])
  await press('.pick-one[title="第二个迭代"]')
  await shows('下一轮的')
  assert.ok(flow.page.root.querySelector(`[data-key$="${later2}"]`))
  await choose('迭代', '第一个迭代')
  await shows('导出是空的')
  await press('[aria-label^="处理人："]')
  assert.deepEqual([...flow.page.root.querySelectorAll('.pick-one')].map((one) => one.getAttribute('title')), ['全部处理人', '小李（我）', '小王'])
  await press('.pick-one[title="小王"]')
  assert.ok(!flow.page.root.querySelector(`.left [data-key$="${number}"]`) && flow.page.root.querySelector(`.left [data-key$="${other}"]`))
  await choose('处理人', '全部处理人')

  await openDefect(number)
  await press('.right .feishu-statebtn')
  await press('已修复')
  await until(() => feishu.defect(number).state === '已修复')
  await press('改备注')
  await flow.page.type('备注', '点登录，再点一次')
  await press('存到飞书')
  await until(() => feishu.defect(number).note === '点登录，再点一次')
  await flow.page.type('写评论', '改好了，可以测')
  await press('发表评论')
  await until(() => saidOn(number).length === 1)
  assert.deepEqual([saidOn(number), feishu.defect(other).state], [['改好了，可以测'], '待处理'])
})

test('91-43 “只能看到自己的”：小李 and 小王 have both subscribed to the iteration, and neither finds anything of the other one’s', async () => {
  await join()
  await openList()
  await wang.call('subs', OF_WANG)
  await press('刷新')
  await until(() => !(flow.page.find('刷新') as HTMLButtonElement).disabled)
  await shows('还没有，点这里选一个会话或机器人来接')
  assert.ok(!/小王/.test(flow.page.root.querySelector('.feishu-subscribed')?.textContent ?? ''))
  await follow()
  const { subs } = await wang.toldIn(SPRINT, SPACE.key)
  assert.equal(subs.length, 1)
  assert.ok(!JSON.stringify(subs).includes('小李') && !JSON.stringify(subs).includes('修登录'))
})

/** The server looks every minute what it is to tell. What happens within five goes there together, counted from what was told last. */
const [LOOKS, TOGETHER] = [60_000, 5 * 60_000]
// The clock of the server goes on for good: this one stands last.
test('91-41 “或者选择一个 bot 去订阅”“设置一个 webhook”：the three stand under one another on the iteration; what goes to an address that 小李 has put there gets there with the next look, right after it was tried, and one press on 删掉 ends it', async () => {
  const heard: { type: string; defect?: { number: string } }[] = []
  const listener = http.createServer((request, response) => {
    let text = ''
    request.on('data', (chunk) => { text += chunk }).on('end', () => { heard.push(JSON.parse(text)); response.end('{}') })
  })
  await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve))
  try {
    const address = `http://127.0.0.1:${(listener.address() as { port: number }).port}/hook`
    // It is inside: an administrator lets such addresses through once, with one of their own.
    const { id } = await flow.boss.call('POST', '/api/feishu/project/hooks', { space: SPACE.key, iteration: SPRINT, name: '第一个迭代', link: '', address, allow: true })
    await flow.boss.call('POST', `/api/feishu/project/subs/${id}/remove`)
    const number = feishu.put({ title: '导出是空的' })
    await join()
    await openList()
    for (const words of ['我的一个会话', '一个机器人', '一个网址（webhook）']) await shows(words)
    await flow.page.type('网址', address)
    heard.length = 0
    await press('试发一条并打开')
    await shows('收到了。以后有变化就发到那里。')
    assert.deepEqual(heard.map(({ type }) => type), ['test'])
    await isLooked()
    await wang.call('subs', OF_WANG)
    await wang.round()
    await later()
    feishu.does(WANG, number, { to: '已修复' })
    await wang.round()
    pass(LOOKS)
    await until(() => heard.some(({ defect }) => defect?.number === number))

    heard.length = 0
    await press('删掉')
    await until(() => flow.page.find('[aria-label="网址"]'))
    // The clock of the server is ahead by now: this happens then, too.
    feishu.does(WANG, number, { to: '重新打开', at: Date.now() + LOOKS })
    await wang.round()
    assert.ok((await wang.toldIn(SPRINT, SPACE.key)).changes.some(({ what }: { what: string }) => what === 'reopen'), 'the server knows of it')
    pass(TOGETHER)
    await later(1_000)
    assert.deepEqual(heard, [])
  } finally {
    listener.closeAllConnections()
    listener.close()
  }
})

test('90 号：小李 looked at a defect, closes Orca, and opens it again where Feishu is not reached: the list, the defect and what 小王 said on it are there, with the time; once Feishu is back, what is new takes their place', async () => {
  const number = feishu.put({ title: '登录报 500', comments: [{ id: '1', by: WANG, at: Date.now() - 60_000, text: '还是报错', file: '', notified: [] }] })
  await join()
  await openList()
  await openDefect(number)
  await until(() => beside().includes('还是报错') && beside().includes('小王'))
  await later(3_000) // it is stored a moment after it was read
  meegle.mood('offline')
  await flow.restart()
  await openList()
  assert.ok(flow.page.shows('登录报 500'), flow.page.text())
  await openDefect(number)
  assert.ok(beside().includes('还是报错') && beside().includes('小王'), beside())
  await shows(/连不上飞书，下面是 .* 读到的，现在改不了/)
  feishu.does(WANG, number, { comment: '换个账号也报错' })
  meegle.mood()
  await press('重试')
  await until(() => beside().includes('换个账号也报错') && !flow.page.shows('连不上飞书'))
})
