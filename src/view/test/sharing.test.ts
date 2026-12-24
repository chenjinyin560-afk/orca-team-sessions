/**
 * The dialog about sharing one of this person's sessions: with whom and for what, what its owner is told before and after,
 * who came by, and how it stops being shared. The worker is a stand-in that answers what each test says.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Access, Job, OwnSession, SessionDetails, Work } from '../../protocol'
import { CODEX, NOON, ann, bob, cat, colleague, fail, joined, open, opening, own, sample, session, settle, teamView, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const NOW = NOON
const MINUTE = 60_000
let jobs: Job[]
/** What the worker was asked to change, in order. */
const changes = () => page.asked.filter(([name]) => ['session.setAccess', 'session.remove', 'jobs.start'].includes(name))

/** 安's session as the server tells her alone about it. */
const details = (about: Partial<SessionDetails> = {}): SessionDetails => ({
  ...session({ id: 's9', title: '我的会话', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own', visibility: 'team', role: 'view' }), grants: [], visits: [], collected: false, ...about
})
const shared = (about: Partial<OwnSession> = {}) => own({ sharedId: 's9', visibility: 'team', role: 'view', ...about })

/** A worker that begins what it is asked to and goes on with it until the test ends it; `special` are its other answers. */
function worker(special: Answers = {}): Answers {
  jobs = []
  return sample({
    'panel.open': () => opening(joined, teamView(), jobs),
    'jobs.start': (work: Work) => {
      const job: Job = { id: `j${jobs.length + 1}`, about: work.kind === 'share' ? `${work.hostId}/${work.sessionId}` : 'x', work, startedAt: 1, state: 'running' }
      jobs = [...jobs.filter(({ about }) => about !== job.about), job]
      return job
    },
    'jobs.list': () => jobs,
    'jobs.dismiss': ({ id }: { id: string }) => {
      jobs = jobs.filter((job) => job.id !== id)
      return null
    },
    'session.setAccess': null, 'session.remove': null,
    ...special
  })
}
const end = async (id: string, how: Partial<Job>) => {
  jobs = jobs.map((job) => (job.id === id ? { ...job, state: 'done', endedAt: 2, ...how } : job))
  await page.post({ what: 'jobs' })
}
const openMine = async (answers: Answers) => {
  page = await open({ answers, storage: { panel: { tab: 'mine' } } })
}

const dialog = () => page.root.querySelector<HTMLElement>('[role=dialog]')
const words = () => dialog()?.textContent ?? ''
const inDialog = (selector: string) => dialog()?.querySelector<HTMLButtonElement>(selector) ?? null
const press = async (element: HTMLElement | null | undefined) => {
  assert.ok(element && !(element as HTMLButtonElement).disabled, `nothing to press. In the dialog: ${words()}`)
  element.click()
  await settle()
}
/** The buttons that say with whom, by what they say. */
const chip = (name: string) => [...dialog()?.querySelectorAll<HTMLButtonElement>('.chip') ?? []].find((one) => one.textContent?.endsWith(name))
const chosen = () => [...dialog()?.querySelectorAll('.chip[aria-pressed=true]') ?? []].map((one) => one.textContent)
/** The button that does what the dialog is for, and the one that begins to stop sharing. */
const button = () => inDialog('.df .pri')!
const stopButton = () => inDialog('.df .first')

test('a session can be shared once it is said with whom: the whole team, or colleagues of whom at least one is chosen, each for what they may do', async () => {
  await openMine(worker())
  await page.click('共享')
  assert.equal(dialog()?.getAttribute('aria-label'), '共享：我的会话')
  assert.deepEqual([chosen(), button().textContent, button().disabled], [[], '共享', true], 'nothing is chosen beforehand')
  assert.ok(words().includes('还没选给谁看。') && words().includes('他们看得到整段对话，以后说的也看得到。'), words())
  assert.equal(stopButton(), null, 'and what is not shared cannot stop being shared')

  await press(chip('博'))
  assert.deepEqual([chosen(), button().disabled], [['博博'], false])
  await press(chip('博'))
  assert.ok(button().disabled && words().includes('还没选给哪位同事看。'), words())
  await press(chip('博'))
  await press(chip('陈'))
  await page.choose('陈 能做什么', 'edit')
  await press(button())
  const access: Access = { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'view' }, { userId: 'cat', role: 'edit' }] }
  assert.deepEqual(changes(), [['jobs.start', { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access }]])
})

test('before anything is shared, the dialog says what others get to see and, once somebody may write, that her own Claude does what they say, and whether it asks her', async () => {
  const answers = worker({ 'session.asking': { isOpen: true, mode: 'bypassPermissions' } })
  await openMine(answers)
  await page.click('共享')
  assert.deepEqual(page.last('session.asking'), { hostId: 'h1', sessionId: 'own' })
  await press(chip('全团队'))
  assert.ok(words().includes('以后加入团队的人也一样。里面有它读过的文件和命令的输出') && words().includes('很敏感的请不要共享') && !words().includes('再说细一点') && !words().includes('你的 Claude 就在你的电脑上动手'), words())
  await press(inDialog('[role=radio][aria-checked=false]'))
  assert.ok(words().includes('谁说一句，你的 Claude 就在你的电脑上动手，用你的额度；它会直接做，不问你。'), words())
  assert.equal(words().includes('Shift+Tab'), false, 'what else there is to say is folded')
  await page.click('再说细一点')
  assert.ok(words().includes('在它的终端里按 Shift+Tab') && words().includes('“设置 → 智能体”'), words())
  await press(chip('博'))
  assert.equal(words().includes('你的 Claude 就在你的电脑上动手'), false, '博 may only look')
  await page.choose('博 能做什么', 'edit')
  assert.ok(words().includes('博说一句，你的 Claude 就在你的电脑上动手'), words())
})

test('shared with the whole team, it says what everyone may do; where there is no colleague yet, it says so', async () => {
  await openMine(worker({ 'panel.open': () => opening(joined, teamView({ people: [colleague(ann)], sessions: [] }), jobs) }))
  await page.click('共享')
  assert.ok(words().includes('团队里还没有别的同事。'), words())
  assert.deepEqual([...dialog()!.querySelectorAll('.chip')].map((one) => one.textContent), ['全团队'])
  await press(chip('全团队'))
  assert.ok(words().includes('团队里每个人都能在“会话”的“同事的”里看到，也搜得到。'))
  assert.deepEqual([...dialog()!.querySelectorAll('[role=radio]')].map((one) => [one.querySelector('span span')?.textContent, one.getAttribute('aria-checked')]), [['能看，也能复制', 'true'], ['还能往里发话', 'false']])
  await press(inDialog('[role=radio][aria-checked=false]'))
  await press(button())
  assert.deepEqual(changes(), [['jobs.start', { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'edit', grants: [] } }]])
})

test('a session of Codex is shared like any other: the same choice, and words of colleagues get in while it is closed, too', async () => {
  await openMine(worker({ 'computers.sessions': [own({ id: 'codex:c1', agent: CODEX })] }))
  await page.click('共享')
  await press(chip('全团队'))
  assert.equal(page.root.querySelectorAll('[role=dialog] [role=radio]').length, 2)
  assert.ok(words().includes('会在我的电脑上先打开它') && !words().includes('没开着不会替我打开'), words())
  await press(button())
  assert.deepEqual(changes().at(-1), ['jobs.start', { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'codex:c1', access: { visibility: 'team', role: 'view', grants: [] } }])
})

test('while a session is uploaded its dialog says so and can be left; once it is there, the dialog is still about it, and now about how it is shared', async () => {
  const answers = worker({ 'session.get': () => details() })
  await openMine(answers)
  await page.click('共享')
  await press(chip('全团队'))
  await press(button())
  assert.deepEqual([button().textContent, button().disabled, chip('全团队')?.disabled], ['正在上传…', true, true])
  assert.ok(words().includes('正在上传，长的会话要等一会儿。可以先去做别的，传完会告诉你。'), words())
  assert.equal(inDialog('.df .btn:not(.pri)')?.textContent, '关掉，后台接着做', 'which closes the dialog, not the upload')

  answers['computers.sessions'] = [shared()]
  await end('j1', { result: { id: 's9', removed: 2, changed: 1 } })
  assert.equal(page.root.querySelector('.toast span')?.textContent, '已共享「我的会话」，去掉了 2 处密钥或账号信息。有 1 个文件还没提交，复制会话的人拿不到这些改动。')
  assert.equal(dialog()?.getAttribute('aria-label'), '共享设置：我的会话')
  assert.deepEqual([chosen(), button().textContent, button().disabled, stopButton()?.textContent], [['全团队'], '保存', false, '停止共享'])
  assert.deepEqual(page.last('session.get'), { id: 's9' })
})

test('why a session was not shared is said in its dialog and stays there; the next try takes its place', async () => {
  await openMine(worker())
  await page.click('共享')
  await press(chip('全团队'))
  await press(button())
  const why = '那台电脑没有及时回应，不确定有没有共享成功。在“我的”里看一下，没有共享的话再试一次'
  await end('j1', { state: 'failed', failure: fail('unsure', why) })
  assert.equal(inDialog('.note.danger')?.textContent, why)
  assert.equal(page.root.querySelector('.toast'), null, 'not on top as well')
  assert.deepEqual([button().textContent, button().disabled], ['共享', false])
  await page.click('取消')
  await page.click('共享')
  assert.equal(inDialog('.note.danger')?.textContent, why, 'whatever was done meanwhile')
  await press(chip('全团队'))
  await press(button())
  assert.deepEqual([inDialog('.note.danger'), button().textContent, jobs.map(({ id }) => id)], [null, '正在上传…', ['j2']])
})

test('its owner decides whether to share a session whose .env cannot be read any more: nothing is shared before they say so', async () => {
  const answers = worker({ 'session.get': () => details() })
  await openMine(answers)
  await page.click('共享')
  await press(chip('博'))
  await press(button())
  await end('j1', { result: { id: null, removed: 0, changed: 0 } })
  assert.equal(inDialog('.note.danger b')?.textContent, '这个项目的 .env 已经读不到，里面的密码可能认不出来')
  assert.ok(words().includes('先看一遍对话，确认没有密码再共享。'), words())
  assert.deepEqual([button().textContent, button().disabled, chosen()], ['仍然共享', false, ['博博']])
  assert.equal(page.root.querySelector('.toast'), null, 'the dialog says it, so nothing on top does')
  await press(button())
  const access: Access = { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'view' }] }
  assert.deepEqual(changes().at(-1), ['jobs.start', { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access, confirmed: true }])
})

test('that one session is being uploaded is not said in the dialog of another', async () => {
  await openMine(worker({ 'computers.sessions': [own(), own({ id: 'other', title: '另一个会话' })] }))
  await page.click('[data-key="ann/own"] .btn')
  await press(chip('全团队'))
  await press(button())
  await page.click('关掉，后台接着做')
  assert.equal(page.root.querySelector<HTMLButtonElement>('[data-key="ann/own"] .btn')?.textContent, '正在上传…')
  await page.click('[data-key="ann/other"] .btn')
  assert.equal(dialog()?.getAttribute('aria-label'), '共享：另一个会话')
  assert.deepEqual([button().textContent, words().includes('正在上传')], ['共享', false])
  await press(chip('全团队'))
  assert.equal(button().disabled, false, 'and it can be shared meanwhile')
})

test('what was chosen in the form stays while the lists are read anew; what both its owner and someone elsewhere changed is said before it is saved', async () => {
  let now = details({ visibility: 'people', grants: [{ userId: 'cat', role: 'view' }] })
  await openMine(worker({ 'computers.sessions': [shared({ visibility: 'people' })], 'session.get': () => now }))
  await page.click('共享设置')
  assert.deepEqual([chosen(), button().textContent], [['陈陈'], '保存'])
  await press(chip('博'))
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual(chosen(), ['博博', '陈陈'], 'what was chosen is still chosen')

  // In another Orca of hers, 安 lets 博 write and takes 陈 out.
  now = details({ visibility: 'people', grants: [{ userId: 'bob', role: 'edit' }] })
  await press(button())
  assert.equal(inDialog('.note.warn[role=alert]')?.textContent?.replace(/\s+/g, ' ').trim(), '博 能做什么，在别处改成了“还能往里发话”，你这里选的是“能看，也能复制”。看过了就再点一次“保存”，按你这里选的来。')
  assert.deepEqual([changes(), chosen()], [[], ['博博']], 'nothing is saved yet; what she left alone follows the record')
  await press(button())
  assert.deepEqual(changes(), [['session.setAccess', { id: 's9', access: { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'view' }] } }]])
  assert.deepEqual([dialog(), page.root.querySelector('.toast span')?.textContent], [null, '已保存「我的会话」的共享设置。'])
})

test('when saving did not work out, the dialog says why and stays as it was filled in', async () => {
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => details(), 'session.setAccess': fail('unsure', '和服务器的连接断了，不确定保存上没有') }))
  await page.click('共享设置')
  await press(inDialog('[role=radio][aria-checked=false]'))
  await press(button())
  assert.equal(inDialog('.note.danger')?.textContent, '不确定保存了没有：和服务器的连接断了，不确定保存上没有')
  assert.deepEqual([button().textContent, button().disabled, inDialog('[role=radio][aria-checked=true] span span')?.textContent], ['保存', false, '还能往里发话'])
})

test('who may see a session is not shown before it was read; when it cannot be read, the dialog says why and tries again', async () => {
  const answers = worker({ 'computers.sessions': [shared()], 'session.get': fail('unreachable', '连不上服务器') })
  await openMine(answers)
  await page.click('共享设置')
  assert.ok(words().includes('没读到共享设置：连不上服务器') && !inDialog('.chip') && !inDialog('.df'), words())
  answers['session.get'] = () => details({ visibility: 'people', grants: [{ userId: 'bob', role: 'edit' }] })
  await page.click('重试')
  assert.deepEqual([chosen(), (page.find('博 能做什么') as HTMLSelectElement).value], [['博博'], 'edit'])
})

test('its owner reads which colleagues came by, what each did and when; and that nobody did', async () => {
  const visits = [{ name: '博', kind: 'view' as const, at: NOW - 5 * MINUTE }, { name: '陈', kind: 'message' as const, at: NOW - 3 * 3_600_000 }, { name: '博', kind: 'takeover' as const, at: NOW - 2 * 86_400_000 }]
  const answers = worker({ 'computers.sessions': [shared()], 'session.get': () => details({ visits }) })
  await openMine(answers)
  await page.click('共享设置')
  await page.click('2 位同事来过')
  assert.deepEqual([...dialog()!.querySelectorAll('.visits .row')].map((row) => [...row.children].map((one) => one.textContent)), [['博 看过', '5 分钟前'], ['陈 发过话', '3 小时前'], ['博 复制了会话', '2 天前']])
  await page.click('关闭')
  answers['session.get'] = () => details()
  await page.click('共享设置')
  assert.ok(words().includes('还没有同事打开过它（只查得到最近 180 天）。'), words())
})

test('who comes by while the dialog is open is in it by itself, and what was chosen there stays', async () => {
  let visits: SessionDetails['visits'] = []
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => details({ visits }) }))
  await page.click('共享设置')
  await press(chip('博'))
  assert.ok(words().includes('还没有同事打开过它'), words())
  const asked = page.count('session.get')
  visits = [{ name: '博', kind: 'view', at: NOW }]
  await page.post({ what: 'sessions', mine: false })
  await page.post({ what: 'items', sessionId: 's1' })
  await page.tick(5_000)
  assert.equal(page.count('session.get'), asked, 'what others do in their sessions is not about this one')
  await page.post({ what: 'sessions', mine: true })
  assert.ok(words().includes('1 位同事来过') && !words().includes('还没有同事'), words())
  visits = [{ name: '陈', kind: 'message', at: NOW }, ...visits]
  await page.post({ what: 'items', sessionId: 's9' })
  await page.post({ what: 'items', sessionId: 's9' })
  await page.tick(3_000)
  assert.ok(words().includes('2 位同事来过'), words())
  assert.equal(page.count('session.get'), asked + 2, 'however often something changes')
  assert.deepEqual([chosen(), button().disabled], [['博博'], false])
})

test('who came by while the panel was out of sight is in the open dialog once the panel is seen again', async () => {
  let visits: SessionDetails['visits'] = []
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => details({ visits }) }))
  await page.click('共享设置')
  await press(chip('博'))
  await page.putAway(true)
  visits = [{ name: '博', kind: 'takeover', at: NOW }]
  const asked = page.count('session.get')
  await page.post({ what: 'sessions', mine: true })
  await page.tick(5_000)
  assert.equal(page.count('session.get'), asked, 'out of sight nothing is read')
  await page.putAway(false)
  assert.ok(words().includes('1 位同事来过') && !words().includes('还没有同事'), words())
  assert.deepEqual([chosen(), button().disabled], [['博博'], false], 'what was chosen there stays')
})

test('before a session stops being shared, the dialog says what becomes of it on the server: one that the team does not store by itself is deleted there', async () => {
  let now: SessionDetails | null = details({ collected: false })
  const answers = worker({ 'computers.sessions': [shared()], 'session.get': () => now })
  await openMine(answers)
  await page.click('共享设置')
  await press(stopButton())
  assert.equal(dialog()?.getAttribute('aria-label'), '停止共享：我的会话')
  assert.ok(words().includes('同事马上看不到这个会话，它会从服务器删掉。你电脑上的会话不受影响。') && words().includes('最近 180 天没有人打开过，也没有人复制走。'), words())
  now = details({ collected: false, visits: [{ name: '博', kind: 'takeover', at: NOW }] })
  await page.post({ what: 'sessions', mine: true })
  assert.equal(inDialog('.note.warn')?.textContent, '博（今天 12:00）复制走过，那份收不回来。里面要是有密码，请把密码改掉。', 'also when that happens while she thinks about it')
  assert.deepEqual([inDialog('[role=checkbox]'), words().includes('自动存')], [null, false])
  await page.click('返回')
  assert.equal(dialog()?.getAttribute('aria-label'), '共享设置：我的会话')
  assert.deepEqual(changes(), [])

  await press(stopButton())
  now = null
  answers['computers.sessions'] = [own()]
  await press(button())
  assert.deepEqual(changes(), [['session.setAccess', { id: 's9', access: { visibility: 'private', role: 'view', grants: [] } }]])
  assert.deepEqual([dialog(), page.root.querySelector('.toast span')?.textContent], [null, '已停止共享「我的会话」，同事不能再看了。服务器上的那份已经删掉。博 复制走的那份收不回来。'])
  assert.ok(page.shows('一共 1 个会话') && !page.shows('已经共享') && page.find('共享'), page.text())
})

test('what is ticked before one session stops being shared is for that time only: not for the next time, nor for the next session', async () => {
  const both = [shared({ title: '甲' }), shared({ id: 'other', title: '乙', sharedId: 's10' })]
  const answers = worker({
    'computers.sessions': both,
    'session.get': ({ id }: { id: string }) => details({ id, title: id === 's9' ? '甲' : '乙', sourceId: id === 's9' ? 'own' : 'other', collected: true })
  })
  await openMine(answers)
  const tick = () => inDialog('[role=checkbox]')
  await page.click('[data-key="ann/own"] .btn')
  await press(stopButton())
  assert.ok(words().includes('同事马上看不到这个会话。你电脑上的会话不受影响') && !words().includes('会从服务器删掉'), words())
  assert.ok(words().includes('以后也不要自动存上去') && words().includes('不勾的话，服务器上会留一份，内容只有你能看，管理员看得到标题'), words())
  assert.equal(tick()?.getAttribute('aria-checked'), 'false')
  await press(tick())
  assert.equal(tick()?.getAttribute('aria-checked'), 'true')
  await page.click('返回')
  await press(stopButton())
  assert.equal(tick()?.getAttribute('aria-checked'), 'false', 'asked again, nothing is ticked')
  await press(tick())
  await press(button())
  assert.deepEqual(changes(), [['session.remove', { id: 's9' }]])
  assert.equal(page.root.querySelector('.toast span')?.textContent, '已停止共享「甲」，同事不能再看了。服务器上的那份已经删掉。')

  await page.click('[data-key="ann/other"] .btn')
  await press(stopButton())
  assert.equal(tick()?.getAttribute('aria-checked'), 'false', 'nor for another session')
  await press(button())
  assert.deepEqual(changes().at(-1), ['session.setAccess', { id: 's10', access: { visibility: 'private', role: 'view', grants: [] } }])
  assert.equal([...page.root.querySelectorAll('.toast span')].at(-1)?.textContent, '已停止共享「乙」，同事不能再看了。服务器上还留着一份，内容只有你能看。')
})

test('when a session could not stop being shared, the dialog says why and still asks', async () => {
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => details(), 'session.setAccess': fail('unreachable', '连不上服务器') }))
  await page.click('共享设置')
  await press(stopButton())
  await press(button())
  assert.equal(inDialog('.note.danger')?.textContent, '没有停止共享：连不上服务器')
  assert.deepEqual([dialog()?.getAttribute('aria-label'), button().disabled], ['停止共享：我的会话', false])
})

test('while a session is on its way to the server it does not stop being shared: the question waits for that, and says so', async () => {
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => details() }))
  await page.click('共享设置')
  await press(stopButton())
  jobs = [{ id: 'j1', about: 'h1/own', work: { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] } }, startedAt: 1, state: 'running' }]
  await page.post({ what: 'jobs' })
  assert.deepEqual([dialog()?.getAttribute('aria-label'), button().disabled, words().includes('正在上传，长的会话要等一会儿。')], ['停止共享：我的会话', true, true])
  await end('j1', { result: { id: 's9', removed: 0, changed: 0 } })
  assert.deepEqual([button().disabled, words().includes('正在上传')], [false, false])
})

test('a session that the server has no longer when its settings are saved is not put there again without being asked', async () => {
  let now: SessionDetails | null = details()
  const answers = worker({ 'computers.sessions': [shared()], 'session.get': () => now })
  await openMine(answers)
  await page.click('共享设置')
  await press(inDialog('[role=radio][aria-checked=false]'))
  now = null
  await press(button())
  assert.deepEqual(changes(), [])
  assert.equal(page.root.querySelector('.toast.warn span')?.textContent, '「我的会话」已经不在服务器上了，没有保存。还要共享的话，再点一次“共享”。')
  assert.deepEqual([dialog()?.getAttribute('aria-label'), chosen()], ['共享：我的会话', []])
})

test('one of this person’s own sessions in the team’s list has the same dialog, opened from the session', async () => {
  const mine = session({ id: 's9', title: '我的会话', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own' })
  page = await open({ answers: worker({ 'panel.open': () => opening(joined, teamView({ people: [colleague(ann), colleague(bob), colleague(cat)], sessions: [mine] }), jobs), 'session.get': () => details({ collected: true }) }) })
  await page.click('[data-key="ann/own"]')
  await page.click('共享设置')
  assert.deepEqual([dialog()?.getAttribute('aria-label'), chosen()], ['共享设置：我的会话', ['全团队']])
  await press(stopButton())
  assert.ok(inDialog('[role=checkbox]'), 'whether the team stores it by itself came with what was read for the dialog')
})

const [bobWrites, catWrites] = [{ userId: 'bob', role: 'edit' as const }, { userId: 'cat', role: 'edit' as const }]
const warning = () => inDialog('.note.warn[role=alert]')?.textContent?.replace(/\s+/g, ' ').trim()

// Guards 5142d4a9: with a session that the whole team may only read, whoever had been let write went on doing so, and nothing on screen said it.
test('the whole team may only look, and two may write all the same: the dialog says who, and takes it back from one of them alone', async () => {
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => details({ grants: [bobWrites, catWrites], decision: 4 }) }))
  await page.click('共享设置')
  assert.ok(words().includes('这几位还能往里发话') && words().includes('全团队只能看的时候照样算数，直到收回'), words())
  await page.click('不让 博 再往里发话')
  assert.deepEqual([page.find('不让 博 再往里发话'), page.find('不让 陈 再往里发话') === null], [null, false])
  await press(button())
  assert.deepEqual(changes(), [['session.setAccess', { id: 's9', access: { visibility: 'team', role: 'view', grants: [catWrites, { userId: 'bob', role: 'view' }], writers: ['cat'] }, decision: 4 }]])
})

// Guards cfeab79c: each of two windows sent all of who may write, as it was there. The one that saved later gave back what the other had taken.
test('in another window something else was decided since this one was drawn: that is said before anything is saved, and the next press saves on top of it', async () => {
  let now = details({ grants: [bobWrites, catWrites], decision: 4 })
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => now }))
  await page.click('共享设置')
  await page.click('不让 博 再往里发话')
  now = details({ grants: [bobWrites], decision: 5 }) // there, 陈 may not write any more
  await press(button())
  assert.deepEqual([changes(), page.find('不让 陈 再往里发话')], [[], null], 'it shows what is so by now')
  assert.match(warning() ?? '', /^给谁看、能做什么，刚刚改过.*这次还没有保存.*看过了就再点一次“保存”/)
  await press(button())
  assert.deepEqual(changes(), [['session.setAccess', { id: 's9', access: { visibility: 'team', role: 'view', grants: [{ userId: 'bob', role: 'view' }] }, decision: 5 }]])
})

test('the other window saves between the look and the saving here: the server refuses, and the dialog stays with what is so now', async () => {
  let now = details({ grants: [bobWrites, catWrites], decision: 4 })
  await openMine(worker({
    'computers.sessions': [shared()], 'session.get': () => now,
    'session.setAccess': ({ decision }: { decision: number }) => {
      if (decision === now.decision && decision !== 4) return null
      now = details({ grants: [bobWrites], decision: 5 })
      return 'changed'
    }
  }))
  await page.click('共享设置')
  await page.click('不让 博 再往里发话')
  await press(button())
  assert.match(warning() ?? '', /这次还没有保存/)
  assert.deepEqual([page.find('不让 陈 再往里发话'), page.find('不让 博 再往里发话')], [null, null], 'what was chosen here is still chosen')
  await press(button())
  assert.deepEqual([(changes().at(-1)![1] as { decision: number }).decision, dialog(), page.root.querySelector('.toast span')?.textContent], [5, null, '已保存「我的会话」的共享设置。'])
})
