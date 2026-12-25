/**
 * 飞书项目 from one end to the other: the panel of 小李 with the real worker behind it, a real team server, a stand-in for
 * Feishu and its tool, and 小王 on another computer, who tests what 小李 repairs. Each command starts a program, and a
 * round has several, so these wait for longer than other flows do.
 * Against, in the reviews of 飞书项目: Codex 1 and 4 (who sees a defect), Codex 7 (whose drafts they are), Codex 11 and Gemini 12
 * (two at once), Codex 6 and Gemini 14 (the connection is lost), and a comment on the wrong defect.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { seenMark } from '../../../host/feishu/seen-mark.mjs'
import { fakeFeishu, LI, SPACE, SPRINT, WANG } from '../../../test/fake-meegle.mjs'
import { computerOf } from '../../../test/feishu-colleague.mjs'
import { openFlow, type Flow } from './flow'

let flow: Flow
let folder: string
let feishu: ReturnType<typeof fakeFeishu>
let meegle: ReturnType<typeof feishu.install>
let wang: ReturnType<typeof computerOf>
let linkOfWang: Awaited<ReturnType<Flow['colleague']>>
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

async function until<T>(check: () => T | Promise<T>): Promise<NonNullable<T>> {
  for (const end = Date.now() + 20_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) {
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
  await press(`[data-key="iteration ${SPRINT}"]`)
}
async function openDefect(number: string): Promise<void> {
  await press(`[data-key="feishu defect ${SPACE.key}/${number}"]`)
  await until(() => box() && beside().includes(feishu.defect(number).title))
}
const beside = () => flow.page.root.querySelector('.right')?.textContent ?? ''
const box = () => flow.page.root.querySelector<HTMLTextAreaElement>('.right .feishu-say')
const saidOn = (number: string) => feishu.defect(number).comments.map(({ text }: { text: string }) => text)
/** 小李 has the iteration told to their session, and their Orca has looked at it once. */
async function follow(): Promise<void> {
  await press('.feishu-subline')
  await press('[aria-label^="发进哪个会话："]')
  await press('.pick-one[title="修登录"]')
  await shows('关于我的缺陷 → 会话「修登录」，只告诉我')
  await until(async () => (await wang.toldIn(SPRINT, SPACE.key)).readAt !== null)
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
  await shows(`小王 退回了：…${seen.slice(-4)}`)
  assert.ok(!flow.page.shows('只有小王看得到的') && !flow.page.shows(`…${hidden.slice(-4)}`), flow.page.text())
  await flow.page.click('待办')
  assert.ok(![...flow.page.root.querySelectorAll('.item.need')].some(({ textContent }) => /缺陷|退回/.test(textContent ?? '')), 'nothing of 飞书项目 is in 待办')
  assert.equal(feishu.calls('comment add').length + feishu.calls('workflow transition-state').length, 0, 'nothing was written in Feishu by all this')
})

test('a comment goes to the defect that it was written on, once, though another is open by the time that it is there; what is written on that one is there again when the panel is opened anew', async () => {
  const [one, two] = [feishu.put(), feishu.put()]
  await join()
  await openList()
  await openDefect(one)
  await flow.page.type('写评论', '给第一张的')
  meegle.mood('late comment add')
  await flow.page.click('写上去')
  await until(() => meegle.waits())
  await openDefect(two)
  assert.equal(box()!.value, '')
  await flow.page.type('写评论', '给第二张的')
  meegle.go()
  await shows('写上去了。')
  assert.deepEqual([saidOn(one), saidOn(two), box()!.value], [['给第一张的'], [], '给第二张的'])
  await later(1_500)
  await flow.reopen()
  await until(() => box()?.value === '给第二张的')
  meegle.mood()
  await flow.page.click('写上去')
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
  await press('改')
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
    if (flow.page.find('全部的迭代')) await flow.page.click('全部的迭代')
    await press('账号')
    await press('飞书的更多操作')
    await flow.page.click('退出登录')
    await flow.page.click('退出')
    await press('登录飞书')
    await shows('正在等待扫码')
    assert.equal(box(), null, 'nothing of the defect is there for nobody')
    meegle.agrees(to)
    await shows(`${name} · `) // since when
    await press('迭代')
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
  await flow.page.click('写上去')
  await until(() => saidOn(number).length === 1)
  await later()
  feishu.does(WANG, number, { to: '重新打开' })
  await wang.round()
  flow.back()
  await until(() => !flow.page.shows('连不上团队服务器，正在重试。'))
  await press('.feishu-subline')
  await shows(/退回了.*…/)
  assert.deepEqual(saidOn(number), ['断线的时候写的'], 'once')
})

test('小王 has an agent at it, in a session that is shared: 小李 reads that on the defect', async () => {
  const number = feishu.put()
  const { title, updatedAt } = feishu.defect(number)
  await join()
  const { id: hostId } = await linkOfWang.call('POST', '/api/hosts', { name: '小王的电脑', place: 'local' })
  await linkOfWang.call('POST', '/api/sessions', { hostId, sourceId: 'of-wang', title: '修导出', project: 'web', shared: true, access: { visibility: 'team', role: 'view' } })
  await wang.call('work', { number, mark: seenMark({ number, title, updatedAt }), agent: { kind: 'claude', name: 'Claude' }, sourceId: 'of-wang', state: 'working' })
  await openList()
  await openDefect(number)
  await shows('小王 的 Claude 正在修')
})
