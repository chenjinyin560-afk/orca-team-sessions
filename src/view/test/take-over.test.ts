/**
 * The dialog about going on with a session by oneself: in which workspace and with which agent, how that gets what was said, what
 * differs there, what to do first where none can be used, and what it says while and after it is done. The worker is a stand-in.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { InstalledAgent, Job, Session, Work, WorkspaceChoice } from '../../protocol'
import { fail, installed, joined, open, opening, sample, session, settle, teamView, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

let jobs: Job[]
/** How many the worker was asked to begin: no two have the same id, also after one is gone. */
let begun = 0
const place = (id: string, about: Partial<WorkspaceChoice> = {}): WorkspaceChoice => ({ id, name: 'main', project: 'web', branch: 'main', computer: '笔记本（这台）', ready: true, ...about })
const api = place('w-api', { project: 'api', name: 'dev', branch: 'dev' })
const fix = place('w-fix', { name: 'fix', branch: 'fix' })
const main = place('w-main')
const away = place('w-away', { computer: '开发机', ready: false })

/** A worker that begins what it is asked to and goes on with it until the test ends it; `special` are its other answers. */
function worker(choices: WorkspaceChoice[], special: Answers = {}): Answers {
  jobs = []
  begun = 0
  return sample({
    'panel.open': () => opening(joined, teamView({ sessions: [session(), session({ id: 's2', title: '写支付' })] }), jobs),
    'workspaces.list': choices,
    'jobs.start': (work: Work) => {
      const job: Job = { id: `j${++begun}`, about: work.kind === 'takeOver' ? `${work.id} ${work.workspaceId}` : 'local', work, startedAt: 1, state: 'running' }
      jobs = [...jobs.filter(({ about }) => about !== job.about), job]
      return job
    },
    'jobs.list': () => jobs,
    'jobs.dismiss': ({ id }: { id: string }) => {
      jobs = jobs.filter((job) => job.id !== id)
      return null
    },
    ...special
  })
}
const end = async (id: string, how: Partial<Job>) => {
  jobs = jobs.map((job) => (job.id === id ? { ...job, state: 'done', endedAt: 2, ...how } : job))
  await page.post({ what: 'jobs' })
}
/** Opens the dialog for the session of this name on the server. */
const copying = async (id = 's1') => {
  if (page.root.querySelector('[role=dialog]')) await page.click('取消')
  await page.click(`[data-key="${id}"]`)
  await page.click('接管')
  if (page.find('换一个')) await page.click('换一个') // of a workspace that was guessed, there is only its name at first
}

const dialog = () => page.root.querySelector<HTMLElement>('[role=dialog]')
const words = () => dialog()?.textContent ?? ''
const [PLACE, AGENT] = ['放到哪个工作区', '用哪个 AI 工具']
/** What is chosen from in the dialog; null where there is only one. */
const select = (what = PLACE) => dialog()?.querySelector<HTMLSelectElement>(`select[aria-label="${what}"]`) ?? null
/** What stands in the place of a choice, where there is only one. */
const only = () => [...dialog()?.querySelectorAll('.card') ?? []].map((one) => one.textContent)
const button = () => dialog()!.querySelector<HTMLButtonElement>('.df .pri')!
const notes = () => [...dialog()?.querySelectorAll('.note.warn') ?? []].map((one) => one.textContent)
const press = async (element: HTMLElement | null) => {
  assert.ok(element && !(element as HTMLButtonElement).disabled, `nothing to press. In the dialog: ${words()}`)
  element.click()
  await settle()
}
const started = () => page.asked.filter(([name]) => name === 'jobs.start').map(([, work]) => work)
const [claude, codex] = [{ kind: 'claude', name: 'Claude' }, { kind: 'codex', name: 'Codex' }]
/** What the worker is asked to begin for the session of the sample, unless something else is chosen. */
const work = (workspaceId: string, about: object = {}) => ({ kind: 'takeOver', title: '修登录', id: 's1', workspaceId, agent: claude, way: 'chat', ...about })
const toast = () => page.root.querySelector('.toast')

test('proposes a workspace of the session’s project, on its branch if there is one; any that is connected can be chosen, and it says what differs there', async () => {
  page = await open({ answers: worker([main, fix, api, away]) })
  await copying()
  assert.equal(dialog()?.getAttribute('aria-label'), '接管：修登录')
  assert.ok(words().includes('在你的电脑上另开一份，带着整段对话，用你自己的 AI 和账号从停下的地方接着做。博 那边的会话不动。'), words())
  assert.deepEqual(page.last('workspaces.list'), { project: 'web' })
  assert.deepEqual([...select()!.options].map(({ value, textContent, disabled }) => [value, textContent, disabled]), [
    ['w-main', 'web / main · 笔记本（这台）', false], ['w-fix', 'web / fix · 笔记本（这台）', false], ['w-api', 'api / dev · 笔记本（这台）', false], ['w-away', 'web / main · 开发机，没连接', true]
  ])
  assert.deepEqual([select()!.value, button().textContent, button().disabled, notes()], ['w-main', '接管，用 Claude 接着做', false, []])
  assert.deepEqual([select()!.title, button().title], ['web / main · 笔记本（这台）', '接管，用 Claude 接着做'], 'long names are cut there: the mouse shows them whole')

  await page.choose(PLACE, 'w-fix')
  assert.deepEqual([select()!.value, notes()], ['w-fix', ['会话原来在分支 main，这个工作区在 fix。']])
  await page.choose(PLACE, 'w-api')
  assert.deepEqual([button().disabled, notes()], [false, ['这个工作区是 api，会话原来在 web。']])
  await press(button())
  assert.deepEqual(started(), [work('w-api')])
  const leave = () => dialog()?.querySelector('.df .btn:not(.pri)')?.textContent
  assert.deepEqual([button().textContent, button().disabled, leave()], ['正在接管，用 Claude…', true, '关掉，后台接着做'], 'leaving the dialog does not call the copy off')
})

test('says what does not come along as soon as that is known', async () => {
  page = await open({ answers: worker([main], { 'session.leftBehind': { pictures: 2, cut: 0, hasEarlier: false } }) })
  await copying()
  assert.deepEqual([page.last('session.leftBehind'), words().includes('带不过去的：2 张图片。')], [{ id: 's1' }, true], words())
})

test('any agent that Orca has on that workspace’s computer can go on, the session’s own first; that one goes on with it as it is, and any other reads the record of it', async () => {
  const there: Record<string, InstalledAgent[]> = { 'w-main': installed, 'w-api': [{ kind: 'cursor', name: 'Cursor', isDefault: false }] }
  page = await open({ answers: worker([main, api], { 'workspaces.agents': ({ workspaceId }: { workspaceId: string }) => there[workspaceId] }) })
  await copying()
  assert.deepEqual([...select(AGENT)!.options].map(({ value, textContent }) => [value, textContent]), [['claude', 'Claude（原来用的）'], ['codex', 'Codex']])
  assert.deepEqual([select(AGENT)!.value, words().includes('对话原样带过去，接着往下聊。'), dialog()!.querySelectorAll('[role=radio]').length], ['claude', true, 0], 'and there is nothing to choose of how much')
  await page.choose(AGENT, 'codex')
  assert.deepEqual([words().includes('Codex 会新开一个会话，从对话记录接着做：先读最近的，要查以前的自己往回翻。'), button().textContent], [true, '接管，用 Codex 接着做'])
  await press(button())
  assert.deepEqual(started(), [work('w-main', { agent: codex })])
  assert.equal(button().textContent, '正在接管，用 Codex…')
  await end('j1', { state: 'failed', failure: fail('failed', '这台电脑上没有文件夹 /web') })

  await page.choose(PLACE, 'w-api')
  assert.deepEqual([page.last('workspaces.agents'), only(), button().textContent], [{ workspaceId: 'w-api' }, ['Cursor'], '接管，用 Cursor 接着做'], 'on another computer there are others')
})

test('which agents there are is said of the workspace that is chosen alone: not what was read for another one, however late that comes', async () => {
  const answers = new Map<string, (agents: unknown) => void>()
  page = await open({ answers: worker([main, fix], { 'workspaces.agents': ({ workspaceId }: { workspaceId: string }) => new Promise((resolve) => { answers.set(workspaceId, resolve) }) }) })
  await copying()
  await page.choose(PLACE, 'w-fix')
  const cursor: InstalledAgent = { kind: 'cursor', name: 'Cursor', isDefault: true }
  answers.get('w-fix')!([cursor])
  await settle()
  assert.deepEqual([only(), button().textContent], [['Cursor'], '接管，用 Cursor 接着做'])
  answers.get('w-main')!(installed)
  await settle()
  assert.deepEqual([only(), button().textContent], [['Cursor'], '接管，用 Cursor 接着做'], 'the answer about the first one came last')

  await page.choose(PLACE, 'w-main')
  page.panel.store.set({ agents: { value: [cursor], reading: false, failure: null, workspaceId: 'w-fix' } })
  await settle()
  assert.ok(words().includes('正在看那台电脑上装了哪些……') && !words().includes('Cursor') && button().disabled, words())
})

test('while Orca looks which agents there are it says so; where there is none, or Orca does not say, that is said with a way to look again', async () => {
  let answer: (agents: unknown) => void = () => {}
  const answers = worker([main], { 'workspaces.agents': () => new Promise((resolve) => { answer = resolve }) })
  page = await open({ answers })
  await copying()
  assert.ok(words().includes('正在看那台电脑上装了哪些……') && button().disabled, words())
  answer([])
  await settle()
  assert.ok(words().includes('笔记本（这台）上没有能用的 AI 工具：没有装，或者在 Orca 的设置里关掉了。') && button().disabled, words())
  answers['workspaces.agents'] = fail('failed', 'Orca 没有及时回答')
  await page.click('重新检查')
  assert.ok(words().includes('没问到笔记本（这台）上装了哪些 AI 工具：Orca 没有及时回答。先只能用这个会话原来的 Claude。'), words())
  assert.deepEqual([only(), button().textContent, button().disabled], [['web / main · 笔记本（这台）', 'Claude（原来用的）'], '接管，用 Claude 接着做', false])
  answers['workspaces.agents'] = installed
  await page.click('重新检查')
  assert.deepEqual([select(AGENT)?.options.length, notes()], [2, []])
})

test('with one workspace that can be used there is nothing to choose; with none of the session’s project it proposes none, and looks again when asked', async () => {
  const answers = worker([main, away])
  page = await open({ answers })
  await copying()
  assert.deepEqual([select(), only(), button().disabled], [null, ['web / main · 笔记本（这台）'], false])

  answers['workspaces.list'] = [api]
  await copying()
  assert.deepEqual([select()?.value, select()?.options[0].textContent, button().textContent, button().disabled], ['', '你没有打开 web，选一个工作区', '接管', true])
  assert.ok(!select(AGENT), 'which agents there are is asked once it is known where')
  assert.ok(words().includes('没找到 web 在这台电脑上的文件夹，所以没法替你加到 Orca。选别的项目也能继续，但那里的代码和对话对不上。'), words())
  answers['workspaces.list'] = [api, fix]
  await page.click('重新检查')
  assert.deepEqual([only(), button().disabled, page.count('workspaces.list')], [['web / fix · 笔记本（这台）换一个'], false, 3], 'nobody chose it, so there is its name and a way to another one')
})

test('9 号：a folder of the project that is none of Orca’s yet is there to be chosen, and goes on with one press', async () => {
  const found = { ...main, id: 'new:/code/web', name: 'web', branch: 'main', isNew: true as const }
  page = await open({ answers: worker([api, found]) })
  await copying()
  assert.deepEqual([select()!.value, select()!.title, words().includes('没找到')], ['new:/code/web', 'web / web（main） · 笔记本（这台），还没加到 Orca，接管时会加上', false])
  await press(button())
  assert.deepEqual([page.last('workspaces.agents'), started()], [{ workspaceId: 'new:/code/web' }, [work('new:/code/web')]])
})

test('9 号：where no workspace can be used and no folder of the project is known, it says so and what to do: open it, or connect this computer, which it then does', async () => {
  const answers = worker([away])
  page = await open({ answers })
  await copying()
  assert.ok(words().includes('没有能用的工作区，也没找到 web 在这台电脑上的文件夹，所以没法替你加到 Orca。代码在的话，在 Orca 里打开它再回来；如果项目在别的电脑上，到“设置 → 我的电脑”里连接那台电脑。'), words())
  assert.deepEqual([select(), button().disabled], [null, true])
  await page.click('重新检查')
  assert.equal(page.count('workspaces.list'), 2)
  page.close()

  // Someone who joined without connecting this computer.
  const apart = { ...joined, connects: false }
  const later = worker([], { 'team.status': apart })
  later['panel.open'] = () => opening(later['team.status'] as typeof joined, teamView(), jobs)
  page = await open({ answers: later })
  await copying()
  assert.ok(words().includes('要接管，得先连接这台电脑：新会话是开在你自己的电脑上的。') && !words().includes('没有能用的工作区'), words())
  await press(button())
  assert.deepEqual(started(), [{ kind: 'connect', title: '这台电脑', place: 'local' }])
  assert.deepEqual([button().textContent, button().disabled], ['正在连接…', true])
  later['team.status'] = joined
  later['workspaces.list'] = [main]
  await page.post({ what: 'status' })
  await end('j1', { result: null })
  assert.deepEqual([button().textContent, button().disabled, dialog()?.getAttribute('aria-label')], ['接管，用 Claude 接着做', false, '接管：修登录'])
})

test('why a session was not continued is said in its dialog, which stays with the workspace: a copy that was written and not opened is asked for again, not another one', async () => {
  page = await open({ answers: worker([main, fix]) })
  await copying()
  await page.choose(PLACE, 'w-fix')
  await press(button())
  const why = '对话已经带到「web / fix」，但 Orca 没能打开它：没有可用的终端。再点一次会接着打开这一份；也可以在那个工作区的终端里运行 claude --resume abc'
  await end('j1', { state: 'failed', failure: fail('failed', why) })
  assert.equal(dialog()?.querySelector('.note.danger')?.textContent, why)
  assert.equal(page.root.querySelector('.toast'), null, 'not on top as well')

  await copying()
  assert.deepEqual([select()?.value, dialog()?.querySelector('.note.danger')?.textContent, button().disabled], ['w-fix', why, false], 'opened again, it is where the copy is, not where it would propose')
  await press(button())
  assert.deepEqual(started(), [work('w-fix'), work('w-fix')])
  assert.deepEqual([dialog()?.querySelector('.note.danger'), button().textContent], [null, '正在接管，用 Claude…'])

  await end('j2', { result: { warnings: ['这个工作区在分支 fix，会话原来在 main'] } })
  assert.equal(dialog(), null, 'the copy is open in its workspace')
  assert.equal(page.root.querySelector('.toast.warn span')?.textContent, '「修登录」已经接管到 web / fix，在那里用 Claude 打开了。这个工作区在分支 fix，会话原来在 main。')
  assert.equal(page.panel.store.get().open, 's1', 'and this person is where they were')
})

/** What the worker answers of an agent that began anew with the conversation. */
const handedOff = (began: 'yes' | 'unsure' | 'no') => ({ warnings: [], handedOff: { agent: codex, began, prompt: 'Continue work' } })

test('an agent that Orca did not start is said so in the dialog, which offers the prompt to be given by hand, and asks for the same again', async () => {
  page = await open({ answers: worker([main]) })
  await copying()
  await page.choose(AGENT, 'codex')
  await press(button())
  const why = '对话已经带过去，但 Orca 没能启动 Codex。再点一次会重新启动'
  await end('j1', { state: 'failed', failure: fail('failed', why), result: handedOff('no') })
  assert.ok(dialog()?.querySelector('.note.danger')?.textContent?.startsWith(why), words())
  assert.ok(!toast(), 'not on top as well')
  await page.click('复制提示')
  assert.ok(words().includes('没有复制上。选中下面这段，自己复制'), 'this page cannot copy, so the words are there to be selected')
  assert.equal(dialog()?.querySelector('pre')?.textContent, 'Continue work')
  await press(button())
  assert.deepEqual(started(), [work('w-main', { agent: codex }), work('w-main', { agent: codex })])
})

test('once an agent goes on with it, the dialog closes and says which and where; one that was not seen to begin can be given its prompt by hand', async () => {
  page = await open({ answers: worker([main]) })
  await copying()
  await page.choose(AGENT, 'codex')
  await press(button())
  await end('j1', { result: handedOff('yes') })
  assert.deepEqual([Boolean(dialog()), toast()?.querySelector('span')?.textContent, Boolean(page.find('复制提示'))], [false, '「修登录」已经接管到 web / main，Codex 正在那里接着做。', false])
  await page.click('知道了')

  await copying()
  await page.choose(AGENT, 'codex')
  await press(button())
  await end('j2', { result: handedOff('unsure') })
  assert.ok(!dialog(), words())
  assert.ok(toast()?.classList.contains('warn') && toast()?.textContent?.includes('Codex 的终端也打开了，但没看到它开始干活，可能没收到提示。看一眼那个终端：它在问你什么，就先回答；Codex 的输入框空着，就点“复制提示”，粘进去再回车。只剩一行命令行，就是 Codex 已经退出了，别往那里粘。'), page.text())
  await page.click('复制提示')
  assert.equal(toast()?.querySelector('pre')?.textContent, 'Continue work')
  await page.click('知道了')
  assert.deepEqual([Boolean(toast()), page.last('jobs.dismiss')], [false, { id: 'j2' }])
})

test('what was chosen and what went wrong for one session is not in the dialog of another', async () => {
  page = await open({ answers: worker([main, fix]) })
  await copying('s1')
  await page.choose(PLACE, 'w-fix')
  await press(button())
  await end('j1', { state: 'failed', failure: fail('failed', '这台电脑上没有找到 Claude Code') })
  await copying('s2')
  assert.deepEqual([dialog()?.getAttribute('aria-label'), select()?.value, dialog()?.querySelector('.note.danger'), button().disabled], ['接管：写支付', 'w-main', null, false])
})

test('a session that ended elsewhere while its dialog is closed is told on top, and the dialog opens as new', async () => {
  page = await open({ answers: worker([main, fix]) })
  await copying()
  await press(button())
  await page.click('关掉，后台接着做')
  await end('j1', { result: { warnings: [] } })
  assert.equal(page.root.querySelector('.toast span')?.textContent, '「修登录」已经接管到 web / main，在那里用 Claude 打开了。')
  await copying()
  assert.deepEqual([button().textContent, button().disabled], ['接管，用 Claude 接着做', false], 'it does not close by itself for a copy made before')
})

test('a session that stops being shared while the dialog about continuing it is open closes with that dialog, and its row goes before the list is read anew; why is said once', async () => {
  let shared: Session | null = session({ state: 'closed' })
  const answers = worker([main], { 'session.get': () => shared })
  page = await open({ answers })
  await copying()
  assert.equal(dialog()?.getAttribute('aria-label'), '接管：修登录')
  // Its owner stops sharing it. The server tells of that, and takes long to list what is left.
  shared = null
  answers['panel.open'] = () => new Promise(() => {})
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.deepEqual([dialog(), page.panel.store.get().open, page.root.querySelector('[data-key="s1"]')], [null, null, null])
  assert.deepEqual([...page.root.querySelectorAll('.toast span')].map((one) => one.textContent), ['「修登录」已经看不到了：博 可能不再共享给你，也可能从服务器删掉了。'])
  assert.ok(page.root.querySelector('[data-key="s2"]') && !page.find('接管'), 'the other session is listed still, and nothing is offered for the one that is gone')
})

test('what was guessed is only named: the workspace, until somebody wants another one, and beside the button in what it opens, which a press there changes', async () => {
  // Guards: simple-look (three choices were to be made before a session could be copied that nearly nobody makes).
  page = await open({ answers: worker([main, fix]) })
  await page.click('[data-key="s1"]')
  await page.click('接管')
  assert.deepEqual([select(), only()], [null, ['web / main · 笔记本（这台）换一个']])
  assert.ok(page.find('开在聊天里 ▾') && !dialog()!.querySelector('[aria-label="打开方式"]'), words())
  await page.click('开在聊天里 ▾')
  await page.click('终端')
  assert.ok(page.find('开在终端里 ▾'), words())
  await page.click('换一个')
  assert.equal(select()!.value, 'w-main')
  await page.choose(PLACE, 'w-fix')
  await press(button())
  assert.deepEqual((started()[0] as { workspaceId: string; way: string }).workspaceId, 'w-fix')
  assert.equal((started()[0] as { way: string }).way, 'terminal')
})

test('says why the workspaces could not be read, and reads them on the next try', async () => {
  const answers = worker([main], { 'workspaces.list': fail('failed', 'Orca 没有回答') })
  page = await open({ answers })
  await copying()
  assert.ok(words().includes('没读到能用的工作区：Orca 没有回答') && button().disabled, words())
  answers['workspaces.list'] = [main]
  await page.click('重试')
  assert.deepEqual([button().textContent, button().disabled], ['接管，用 Claude 接着做', false])
})
