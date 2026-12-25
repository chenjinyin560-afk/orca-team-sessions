/**
 * The dialog about sharing one of this person's sessions: with whom and for what, what its owner is told before and after,
 * and how it stops being shared. The worker is a stand-in that answers what each test says.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Access, Job, OwnSession, SessionDetails, Work } from '../../protocol'
import { CODEX, ann, bob, cat, colleague, fail, joined, open, opening, own, sample, session, settle, teamView, type Answers, type Page } from './kit'
import { chooseIn, entriesIn, menuIn, rightClick } from './pointing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

let jobs: Job[]
/** What the worker was asked to change, in order. */
const changes = () => page.asked.filter(([name]) => ['session.setAccess', 'session.remove', 'jobs.start'].includes(name))

/** 安's session as the server tells her alone about it. */
const details = (about: Partial<SessionDetails> = {}): SessionDetails => ({
  ...session({ id: 's9', title: '我的会话', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own', visibility: 'team', role: 'view' }), grants: [], ...about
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
/** 共享… in the menu of its row, or 共享设置… once it is. */
const openSharing = (key = 'ann/own') => chooseIn(page, `.left [data-key="${key}"]`, '共享')

const dialog = () => page.root.querySelector<HTMLElement>('[role=dialog]')
const words = () => dialog()?.textContent ?? ''
const inDialog = (selector: string) => dialog()?.querySelector<HTMLButtonElement>(selector) ?? null
const press = async (element: HTMLElement | null | undefined) => {
  assert.ok(element && !(element as HTMLButtonElement).disabled, `nothing to press. In the dialog: ${words()}`)
  element.click()
  await settle()
}
const [TEAM, SOME, WRITE] = ['全团队', '只给这几个人', '还能往里发话']
/** One of the choices of which one holds, by its name; and one of the colleagues, once it is for some of them. */
const choice = (name: string) => [...dialog()?.querySelectorAll<HTMLButtonElement>('[role=radio]') ?? []].find((one) => one.querySelector('span span')?.textContent === name)
const person = (name: string) => [...dialog()?.querySelectorAll<HTMLButtonElement>('.share-one') ?? []].find((one) => one.querySelector('.cut')?.textContent === name)
/** Chooses the whole team, or somebody of it: pressed again, not them. */
const pick = async (who: string) => {
  if (who === TEAM) return press(choice(TEAM))
  if (!person(who)) await press(choice(SOME))
  await press(person(who))
}
/** Says of one of those chosen that they may write into it. */
const letWrite = (name: string) => press([...dialog()?.querySelectorAll<HTMLButtonElement>(`[aria-label="${name} 能做什么"] button`) ?? []].find((one) => one.textContent === '能发话'))
const isOn = (one?: HTMLElement) => one?.getAttribute('aria-checked') === 'true'
const chosen = () => (isOn(choice(TEAM)) ? [TEAM] : [...dialog()?.querySelectorAll('.share-one[aria-checked=true] .cut') ?? []].map((one) => one.textContent))
/** What the dialog is called, and of which session it is. */
const title = () => dialog() && `${dialog()!.getAttribute('aria-label')}：${dialog()!.querySelector('.u-under')?.textContent}`
/** The button that does what the dialog is for, and the one that begins to stop sharing. */
const button = () => inDialog('.df .pri')!
const stopButton = () => inDialog('.u-section .btn.danger')

test('a session can be shared once it is said with whom: the whole team, or colleagues of whom at least one is chosen, each for what they may do', async () => {
  await openMine(worker())
  await openSharing()
  assert.equal(title(), '共享这个会话：我的会话')
  assert.deepEqual([chosen(), button().textContent, button().disabled], [[], '共享', true], 'nothing is chosen beforehand')
  assert.ok(words().includes('还没选给谁看。') && words().includes('他们看得到整段对话，以后说的也看得到。'), words())
  assert.equal(stopButton(), null, 'and what is not shared cannot stop being shared')

  await pick('博')
  assert.deepEqual([chosen(), button().disabled], [['博'], false])
  await pick('博')
  assert.ok(button().disabled && words().includes('还没选给哪位同事看。'), words())
  await pick('博')
  await pick('陈')
  await letWrite('陈')
  await press(button())
  const access: Access = { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'view' }, { userId: 'cat', role: 'edit' }] }
  assert.deepEqual(changes(), [['jobs.start', { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access }]])
})

test('before anything is shared, the dialog says what others get to see and, once somebody may write, that her own Claude does what they say, and whether it asks her', async () => {
  const answers = worker({ 'session.asking': { isOpen: true, mode: 'bypassPermissions' } })
  await openMine(answers)
  await openSharing()
  assert.deepEqual(page.last('session.asking'), { hostId: 'h1', sessionId: 'own' })
  await pick('全团队')
  assert.ok(words().includes('以后加入团队的人也一样。') && words().includes('里面有它读过的文件和命令的输出') && words().includes('很敏感的请不要共享') && !words().includes('再说细一点') && !words().includes('你的 Claude 就在你的电脑上动手'), words())
  await press(choice(WRITE))
  assert.ok(words().includes('谁说一句，你的 Claude 就在你的电脑上动手，用你的额度；它会直接做，不问你。'), words())
  assert.equal(words().includes('Shift+Tab'), false, 'what else there is to say is folded')
  await page.click('再说细一点')
  assert.ok(words().includes('在它的终端里按 Shift+Tab') && words().includes('“设置 → 智能体”') && words().includes('要它先问你，选“请求批准”'), words())
  await pick('博')
  assert.equal(words().includes('你的 Claude 就在你的电脑上动手'), false, '博 may only look')
  await letWrite('博')
  assert.ok(words().includes('博说一句，你的 Claude 就在你的电脑上动手'), words())
})

// Found by whoever used it for a day (12-25): it was said on top after each one that was shared, in brown, until it was taken away.
test('before it is shared, the dialog says what of the code others would not have, where its owner can push it; once it is shared, nothing of that is said any more', async () => {
  const behind = '你电脑上有 2 个文件没提交、1 个提交没推送，接管的人拿不到。要他接着改代码，先推上去。'
  const answers = worker({ 'session.code': { changed: 2, unpushed: 1, pushed: 'before' }, 'session.get': () => details() })
  await openMine(answers)
  await openSharing()
  assert.deepEqual(page.last('session.code'), { hostId: 'h1', sessionId: 'own' })
  assert.ok(words().includes(behind), words())
  await pick('全团队')
  await press(button())
  answers['computers.sessions'] = [shared()]
  await end('j1', { result: { id: 's9', removed: 0, changed: 2, unpushed: 1, pushed: 'before' } })
  assert.deepEqual([[...page.root.querySelectorAll('.toast span')].map((one) => one.textContent), words().includes(behind), page.count('session.code')], [['已共享「我的会话」。'], false, 1])
})

test('a repository that has no remote: its owner has nowhere to push to, and reads nothing of that', async () => {
  await openMine(worker({ 'session.code': { changed: 2, unpushed: 7, pushed: 'nowhere' } }))
  await openSharing()
  assert.deepEqual([page.count('session.code'), words().includes('接管的人拿不到')], [1, false])
})

test('shared with the whole team, it says what everyone may do; where there is no colleague yet, it says so', async () => {
  await openMine(worker({ 'panel.open': () => opening(joined, teamView({ people: [colleague(ann)], sessions: [] }), jobs) }))
  await openSharing()
  assert.ok(words().includes('团队里还没有别的同事'), words())
  assert.deepEqual([choice(TEAM)?.disabled, choice(SOME)?.disabled], [false, true])
  await pick('全团队')
  assert.ok(words().includes('在“会话 → 团队”里看得到，也搜得到'))
  assert.deepEqual([isOn(choice('只能看，也能接管')), isOn(choice(WRITE))], [true, false])
  await press(choice(WRITE))
  await press(button())
  assert.deepEqual(changes(), [['jobs.start', { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'edit', grants: [] } }]])
})

test('a session of Codex is shared like any other: the same choice, and words of colleagues get in while it is closed, too', async () => {
  await openMine(worker({ 'computers.sessions': [own({ id: 'codex:c1', agent: CODEX })] }))
  await openSharing('ann/codex:c1')
  await pick('全团队')
  assert.ok(choice(WRITE) && words().includes('会在你的电脑上先打开它') && !words().includes('没开着不会替你打开'), words())
  await press(button())
  assert.deepEqual(changes().at(-1), ['jobs.start', { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'codex:c1', access: { visibility: 'team', role: 'view', grants: [] } }])
})

test('while a session is uploaded its dialog says so and can be left; once it is there, the dialog is still about it, and now about how it is shared', async () => {
  const answers = worker({ 'session.get': () => details() })
  await openMine(answers)
  await openSharing()
  await pick('全团队')
  await press(button())
  assert.deepEqual([button().textContent, button().disabled, choice(TEAM)?.disabled], ['正在上传…', true, true])
  assert.ok(words().includes('正在上传，长的会话要等一会儿。可以先去做别的，传完会告诉你。'), words())
  assert.equal(inDialog('.df .btn:not(.pri)')?.textContent, '关掉，后台接着做', 'which closes the dialog, not the upload')

  answers['computers.sessions'] = [shared()]
  await end('j1', { result: { id: 's9', removed: 2, changed: 1 } })
  assert.equal(page.root.querySelector('.toast span')?.textContent, '已共享「我的会话」，去掉了 2 处密钥或账号信息。')
  assert.equal(title(), '共享设置：我的会话')
  assert.deepEqual([chosen(), button().textContent, button().disabled, stopButton()?.textContent], [['全团队'], '保存', false, '停止共享'])
  assert.deepEqual(page.last('session.get'), { id: 's9' })
})

test('why a session was not shared is said in its dialog and stays there; the next try takes its place', async () => {
  await openMine(worker())
  await openSharing()
  await pick('全团队')
  await press(button())
  const why = '那台电脑没有及时回应，不确定有没有共享成功。在“我的”里看一下，没有共享的话再试一次'
  await end('j1', { state: 'failed', failure: fail('unsure', why) })
  assert.equal(inDialog('.note.danger')?.textContent, why)
  assert.equal(page.root.querySelector('.toast'), null, 'not on top as well')
  assert.deepEqual([button().textContent, button().disabled], ['共享', false])
  await page.click('取消')
  await openSharing()
  assert.equal(inDialog('.note.danger')?.textContent, why, 'whatever was done meanwhile')
  await pick('全团队')
  await press(button())
  assert.deepEqual([inDialog('.note.danger'), button().textContent, jobs.map(({ id }) => id)], [null, '正在上传…', ['j2']])
})

test('its owner decides whether to share a session whose .env cannot be read any more: nothing is shared before they say so', async () => {
  const answers = worker({ 'session.get': () => details() })
  await openMine(answers)
  await openSharing()
  await pick('博')
  await press(button())
  await end('j1', { result: { id: null, removed: 0, changed: 0 } })
  assert.equal(inDialog('.note.danger b')?.textContent, '这个项目的 .env 已经读不到，里面的密码可能认不出来')
  assert.ok(words().includes('先看一遍对话，确认没有密码再共享。'), words())
  assert.deepEqual([button().textContent, button().disabled, chosen()], ['仍然共享', false, ['博']])
  assert.equal(page.root.querySelector('.toast'), null, 'the dialog says it, so nothing on top does')
  await press(button())
  const access: Access = { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'view' }] }
  assert.deepEqual(changes().at(-1), ['jobs.start', { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access, confirmed: true }])
})

test('that one session is being uploaded is not said in the dialog of another', async () => {
  await openMine(worker({ 'computers.sessions': [own(), own({ id: 'other', title: '另一个会话' })] }))
  await openSharing('ann/own')
  await pick('全团队')
  await press(button())
  await page.click('关掉，后台接着做')
  await rightClick(page, '[data-key="ann/own"]')
  const entry = [...menuIn(page)!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find((one) => one.textContent === '共享…')!
  assert.deepEqual([entry.disabled, entry.title], [true, '正在上传…'])
  await openSharing('ann/other')
  assert.equal(title(), '共享这个会话：另一个会话')
  assert.deepEqual([button().textContent, words().includes('正在上传')], ['共享', false])
  await pick('全团队')
  assert.equal(button().disabled, false, 'and it can be shared meanwhile')
})

test('what was chosen in the form stays while the lists are read anew; what both its owner and someone elsewhere changed is said before it is saved', async () => {
  let now = details({ visibility: 'people', grants: [{ userId: 'cat', role: 'view' }] })
  await openMine(worker({ 'computers.sessions': [shared({ visibility: 'people' })], 'session.get': () => now }))
  await openSharing()
  assert.deepEqual([chosen(), button().textContent], [['陈'], '保存'])
  await pick('博')
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual(chosen(), ['博', '陈'], 'what was chosen is still chosen')

  // In another Orca of hers, 安 lets 博 write and takes 陈 out.
  now = details({ visibility: 'people', grants: [{ userId: 'bob', role: 'edit' }] })
  await press(button())
  assert.equal(inDialog('.note.warn[role=alert]')?.textContent?.replace(/\s+/g, ' ').trim(), '博 能做什么，在别处改成了“还能往里发话”，你这里选的是“只能看，也能接管”。看过了就再点一次“保存”，按你这里选的来。')
  assert.deepEqual([changes(), chosen()], [[], ['博']], 'nothing is saved yet; what she left alone follows the record')
  await press(button())
  assert.deepEqual(changes(), [['session.setAccess', { id: 's9', access: { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'view' }] } }]])
  assert.deepEqual([dialog(), page.root.querySelector('.toast span')?.textContent], [null, '已保存「我的会话」的共享设置。'])
})

test('when saving did not work out, the dialog says why and stays as it was filled in', async () => {
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => details(), 'session.setAccess': fail('unsure', '和服务器的连接断了，不确定保存上没有') }))
  await openSharing()
  await press(choice(WRITE))
  await press(button())
  assert.equal(inDialog('.note.danger')?.textContent, '不确定保存了没有：和服务器的连接断了，不确定保存上没有')
  assert.deepEqual([button().textContent, button().disabled, isOn(choice(WRITE))], ['保存', false, true])
})

test('who may see a session is not shown before it was read; when it cannot be read, the dialog says why and tries again', async () => {
  const answers = worker({ 'computers.sessions': [shared()], 'session.get': fail('unreachable', '连不上服务器') })
  await openMine(answers)
  await openSharing()
  assert.ok(words().includes('没读到共享设置：连不上服务器') && !inDialog('[role=radio]') && !inDialog('.df'), words())
  answers['session.get'] = () => details({ visibility: 'people', grants: [{ userId: 'bob', role: 'edit' }] })
  await page.click('重试')
  assert.deepEqual([chosen(), inDialog('[aria-label="博 能做什么"] [aria-checked=true]')?.textContent], [['博'], '能发话'])
})

test('what the owner decides elsewhere while the dialog is open is in it by itself, also after the panel was out of sight; what was chosen there stays', async () => {
  let now = details({ visibility: 'people' })
  await openMine(worker({ 'computers.sessions': [shared({ visibility: 'people' })], 'session.get': () => now }))
  await openSharing()
  await pick('博')
  const asked = page.count('session.get')
  await page.post({ what: 'sessions', mine: false })
  await page.post({ what: 'items', sessionId: 's9' })
  await page.tick(5_000)
  assert.equal(page.count('session.get'), asked, 'what is said, or what others do in their sessions, does not change who may see this one')
  now = details({ visibility: 'people', grants: [{ userId: 'cat', role: 'view', name: '陈' }] })
  await page.post({ what: 'sessions', mine: true })
  await page.tick(3_000)
  assert.deepEqual([chosen(), page.count('session.get')], [['博', '陈'], asked + 1])
  await page.putAway(true)
  now = details({ visibility: 'people' })
  await page.putAway(false)
  assert.deepEqual([chosen(), button().disabled], [['博'], false])
})

test('before a session stops being shared, the dialog says that it is deleted from the server', async () => {
  let now: SessionDetails | null = details()
  const answers = worker({ 'computers.sessions': [shared()], 'session.get': () => now })
  await openMine(answers)
  await openSharing()
  await press(stopButton())
  assert.equal(title(), '停止共享：我的会话')
  assert.ok(words().includes('停止共享会从团队服务器删掉这个会话，你电脑上的不受影响。') && words().includes('同事已经接管走的，收不回来。里面要是有密码，请把密码改掉。'), words())
  await page.click('返回')
  assert.equal(title(), '共享设置：我的会话')
  assert.deepEqual(changes(), [])

  await press(stopButton())
  now = null
  answers['computers.sessions'] = [own()]
  await press(button())
  assert.deepEqual(changes(), [['session.setAccess', { id: 's9', access: { visibility: 'private', role: 'view', grants: [] } }]])
  assert.deepEqual([dialog(), page.root.querySelector('.toast span')?.textContent], [null, '已停止共享「我的会话」，同事不能再看了。服务器上的那份已经删掉。'])
  await rightClick(page, '[data-key="ann/own"]')
  assert.ok(entriesIn(page).includes('共享…'), String(entriesIn(page)))
})

test('what is on the server for its owner alone can be deleted there; shared from another window meanwhile, it stays, and the dialog says so and who sees it now (matrix-gaps: it could not be deleted; its first review, 4)', async () => {
  let now = details({ visibility: 'private' })
  const answers = worker({ 'computers.sessions': [shared({ visibility: 'private' })], 'session.get': () => now })
  await openMine(answers)
  await openSharing()
  assert.equal(stopButton()?.textContent, '从服务器删掉')
  await press(stopButton())
  assert.ok(words().includes('服务器上的这一份马上删掉。它现在只有你自己看得到。你电脑上的会话不受影响。'), words())
  now = details()
  answers['computers.sessions'] = [shared()]
  answers['session.remove'] = fail('refused', '它刚在别处共享给了同事。看一眼现在谁能看，再决定')
  await press(button())
  assert.deepEqual(changes(), [['session.remove', { id: 's9', ifPrivate: true }]])
  assert.ok(words().includes('它刚在别处共享给了同事。看一眼现在谁能看，再决定'), words())
  assert.deepEqual([title(), chosen(), stopButton()?.textContent], ['共享设置：我的会话', ['全团队'], '停止共享'], 'back at who may see it, and nothing is deleted by one more press')
})

test('what a server stored by itself once can be deleted from the menu of the session, which is shared like any other that is not; afterwards nothing is offered to be deleted (item 7)', async () => {
  const answers = worker({ 'computers.sessions': [own({ stored: 's9' })] })
  await openMine(answers)
  await openSharing()
  assert.equal(stopButton()?.textContent, '从服务器删掉')
  await press(stopButton())
  answers['computers.sessions'] = [own()]
  await press(button())
  assert.deepEqual([changes(), dialog()], [[['session.remove', { id: 's9', ifPrivate: true }]], null])
  await openSharing()
  assert.equal(stopButton() ?? null, null)
})

test('when a session could not stop being shared, the dialog says why and still asks', async () => {
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => details(), 'session.setAccess': fail('unreachable', '连不上服务器') }))
  await openSharing()
  await press(stopButton())
  await press(button())
  assert.equal(inDialog('.note.danger')?.textContent, '没有停止共享：连不上服务器')
  assert.deepEqual([title(), button().disabled], ['停止共享：我的会话', false])
})

test('while a session is on its way to the server it does not stop being shared: the question waits for that, and says so', async () => {
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => details() }))
  await openSharing()
  await press(stopButton())
  jobs = [{ id: 'j1', about: 'h1/own', work: { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] } }, startedAt: 1, state: 'running' }]
  await page.post({ what: 'jobs' })
  assert.deepEqual([title(), button().disabled, words().includes('正在上传，长的会话要等一会儿。')], ['停止共享：我的会话', true, true])
  await end('j1', { result: { id: 's9', removed: 0, changed: 0 } })
  assert.deepEqual([button().disabled, words().includes('正在上传')], [false, false])
})

test('a session that the server has no longer when its settings are saved is not put there again without being asked', async () => {
  let now: SessionDetails | null = details()
  const answers = worker({ 'computers.sessions': [shared()], 'session.get': () => now })
  await openMine(answers)
  await openSharing()
  await press(choice(WRITE))
  now = null
  await press(button())
  assert.deepEqual(changes(), [])
  assert.equal(page.root.querySelector('.toast.warn span')?.textContent, '「我的会话」已经不在服务器上了，没有保存。还要共享的话，再点一次“共享”。')
  assert.deepEqual([title(), chosen()], ['共享这个会话：我的会话', []])
})

test('one of this person’s own sessions in the team’s list has the same dialog, opened from the session', async () => {
  const mine = session({ id: 's9', title: '我的会话', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own' })
  page = await open({ answers: worker({ 'panel.open': () => opening(joined, teamView({ people: [colleague(ann), colleague(bob), colleague(cat)], sessions: [mine] }), jobs), 'session.get': () => details() }) })
  await page.click('[data-key="ann/own"]')
  await page.click('共享设置')
  assert.deepEqual([title(), chosen()], ['共享设置：我的会话', ['全团队']])
  await press(stopButton())
  assert.equal(title(), '停止共享：我的会话')
})

const [bobWrites, catWrites] = [{ userId: 'bob', role: 'edit' as const }, { userId: 'cat', role: 'edit' as const }]
const warning = () => inDialog('.note.warn[role=alert]')?.textContent?.replace(/\s+/g, ' ').trim()

// Guards 5142d4a9: with a session that the whole team may only read, whoever had been let write went on doing so, and nothing on screen said it.
test('the whole team may only look, and two may write all the same: the dialog says who, and takes it back from one of them alone', async () => {
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => details({ grants: [bobWrites, catWrites], decision: 4 }) }))
  await openSharing()
  assert.ok(words().includes('博 单独准过，还能往里发话') && words().includes('陈 单独准过，还能往里发话'), words())
  await page.click('不让 博 再往里发话')
  assert.deepEqual([page.find('不让 博 再往里发话'), page.find('不让 陈 再往里发话') === null], [null, false])
  await press(button())
  assert.deepEqual(changes(), [['session.setAccess', { id: 's9', access: { visibility: 'team', role: 'view', grants: [catWrites, { userId: 'bob', role: 'view' }], writers: ['cat'] }, decision: 4 }]])
})

// Guards cfeab79c: each of two windows sent all of who may write, as it was there. The one that saved later gave back what the other had taken.
test('in another window something else was decided since this one was drawn: that is said before anything is saved, and the next press saves on top of it', async () => {
  let now = details({ grants: [bobWrites, catWrites], decision: 4 })
  await openMine(worker({ 'computers.sessions': [shared()], 'session.get': () => now }))
  await openSharing()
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
  await openSharing()
  await page.click('不让 博 再往里发话')
  await press(button())
  assert.match(warning() ?? '', /这次还没有保存/)
  assert.deepEqual([page.find('不让 陈 再往里发话'), page.find('不让 博 再往里发话')], [null, null], 'what was chosen here is still chosen')
  await press(button())
  assert.deepEqual([(changes().at(-1)![1] as { decision: number }).decision, dialog(), page.root.querySelector('.toast span')?.textContent], [5, null, '已保存「我的会话」的共享设置。'])
})
