/** The settings: one's computers and login, and for administrators the members, what is stored by itself, and what was done. */
import { afterEach, assert, test } from 'orca/testing'
import type { Computer, Job, LogEntry, Member, Rules, Work } from '../../protocol'
import { NOON, admin, ann, bob, cat, colleague, fail, joined, nobody, open, opening, sample, session, settle, teamView, thisComputer, wordsIn, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const NOW = NOON
const rules: Rules = { repositories: [], visibility: 'private', keepDays: 0 }
const member = (person: { id: string; name: string }, about: Partial<Member> = {}): Member => ({ ...person, isAdmin: false, leftAt: null, sessions: 0, working: 0, lastActive: null, connected: 0, kept: 0, keeper: null, ...about })
const dan = { id: 'dan', name: '丁' }
const members = [member(ann, { isAdmin: true, connected: 1, sessions: 2 }), member(bob, { connected: 1, sessions: 3, kept: 2, working: 1 }), member(cat), member(dan, { leftAt: 1, sessions: 4, keeper: '博' })]
const code = { server: 'https://team.example.com', code: 'ABCD-1234' }

/** The worker's answers for the settings; `special` says what differs. */
const settings = (special: Answers = {}): Answers => sample({
  'panel.open': opening(admin), 'team.status': admin, 'team.rules': rules, 'team.members': members, 'team.log': [], 'team.invite': code, 'team.relogin': code, ...special
})
const inSettings = async (answers: Answers) => {
  page = await open({ answers, storage: { panel: { tab: 'team', inSettings: true } } })
}
const asMember = (special: Answers = {}) => settings({ 'panel.open': opening(joined), 'team.status': joined, ...special })
/** The same once more with other answers, in a new page. */
const again = async (answers: Answers) => {
  page.close()
  await inSettings(answers)
}
const dialog = () => page.root.querySelector<HTMLElement>('[role=dialog]')
/** Chooses what to do about the member whose dialog is open. */
const pick = async (title: string) => {
  [...dialog()!.querySelectorAll<HTMLElement>('[role=radio]')].find((one) => one.querySelector('b')?.textContent === title)!.click()
  await settle()
}
const alerts = () => [...page.root.querySelectorAll('[role=alert]')].map(wordsIn)
/** An answer that comes when the test lets it. */
function held<T>(): { answer: Promise<T>; release(value: T): void } {
  let release!: (value: T) => void
  return { answer: new Promise<T>((resolve) => { release = resolve }), release }
}

test('the settings fill two columns for a member as for an administrator: a member has the login and what is stored beside the computers', async () => {
  const columns = () => [...page.root.querySelectorAll('.cols > *')].map((column) => [...column.children].filter((one) => one.classList.contains('sec')).map((one) => one.firstChild?.textContent))
  await inSettings(asMember())
  assert.deepEqual(columns(), [['我的电脑'], ['我的登录', '自动存到服务器']])
  // What hardly anybody changes is folded away.
  assert.ok(!page.shows('打开会话用'))
  await page.click('更多')
  assert.ok(page.shows('打开会话用'), page.text())
  await again(settings())
  assert.deepEqual(columns(), [['我的电脑', '我的登录'], ['成员', '自动存到服务器', '操作记录']])
})

// ----- one's computers -----

const box: Computer = { place: 'ssh:box', hostId: 'h2', name: '开发机', online: true }
const rows = () => [...page.root.querySelectorAll('.cols > :first-child > .item')].map(wordsIn)

test('each computer says whether it is connected, with what can be done about it: connect, disconnect, update, and why another has its account', async () => {
  const all: Computer[] = [
    thisComputer, { ...box, outdated: true }, { place: 'ssh:gone', hostId: 'h3', name: '关掉工作区的', online: false },
    { place: 'ssh:new', hostId: null, name: '没连过的', online: false }, { place: 'ssh:shared', hostId: 'h5', name: '共用的', online: false, usedBy: '博' },
    { place: 'other:h6', hostId: 'h6', name: '家里的电脑', online: true }
  ]
  await inSettings(asMember({ 'computers.list': all }))
  assert.deepEqual(rows(), [
    '笔记本（这台） 已连接',
    '开发机 已连接 断开 这台电脑上的程序是旧版 更新',
    '关掉工作区的 未连接 连接 以前连接过，不再用的话就断开 断开',
    '没连过的 未连接 连接',
    '共用的 未连接 连接 以前连接过，不再用的话就断开 断开 这台电脑上的系统账号现在由 博 使用，你原来的连接已经停了。请换成你自己的系统账号；要用回这个，先请 博 断开。',
    '家里的电脑 已连接'
  ])
  // Beside its state a computer has one thing to press at most: 断开 while it is connected, 连接 while it is not.
  const beside = [...page.root.querySelectorAll('.cols > :first-child > .item')].map((row) => [...row.querySelector('.row')!.querySelectorAll('button')].map(wordsIn))
  assert.deepEqual(beside, [[], ['断开'], ['连接'], ['连接'], ['连接'], []])
  assert.equal(page.count('computers.allSessions'), 0, 'the settings do not read the sessions of any')
})

/** 断开 in the row of a computer, and in the question that it leads to. */
const disconnect = async () => {
  await page.click('断开')
  await page.click('.dlg .pri')
}

test('断开 asks first, and says how many shared sessions stop there; whoever pressed it by mistake has changed nothing', async () => {
  const mine = (id: string, hostId: string, visibility: 'private' | 'people' | 'team') => session({ id, owner: '安', ownerId: 'ann', mine: true, sourceId: id, hostId, visibility })
  const count = held<unknown>()
  const answers = asMember({
    'computers.list': [thisComputer, { ...box, outdated: true }], 'computers.disconnect': null,
    'sessions.list': () => count.answer
  })
  await inSettings(answers)
  const said = () => dialog()!.querySelector('.db')!.textContent!
  const does = () => dialog()!.querySelector<HTMLButtonElement>('.pri')!
  await page.click('断开')
  assert.deepEqual([dialog()?.getAttribute('aria-label'), page.last('sessions.list'), does().disabled], ['断开：开发机', { ownerId: 'ann', limit: 1_000 }, true], 'what stops is read before it can be pressed')
  count.release([mine('a', 'h2', 'team'), mine('b', 'h2', 'people'), mine('c', 'h2', 'private'), mine('d', 'h1', 'team')])
  await page.tick(0)
  assert.ok(said().startsWith('你在那里共享的 2 个会话会停住：不再更新，同事也发不进消息。'), said())
  assert.deepEqual([does().disabled, does().classList.contains('danger')], [false, true])
  await page.click('取消')
  await page.click('断开')
  await page.key('.app', 'Escape')
  assert.deepEqual([Boolean(dialog()), page.count('computers.disconnect')], [false, 0])

  answers['sessions.list'] = fail('unreachable', '连不上服务器')
  await page.click('断开')
  assert.deepEqual([alerts(), does().disabled], [['没读到那里共享了几个会话：连不上服务器 重试'], false], 'not known is said, and is no reason to stay connected')
  answers['sessions.list'] = []
  await page.click('重试')
  assert.ok(said().startsWith('那里没有你共享的会话。'), said())
  answers['computers.list'] = [thisComputer, { ...box, hostId: null, online: false }]
  await page.post({ what: 'computers' })
  await page.tick(3_000)
  assert.deepEqual([said(), Boolean(dialog()!.querySelector('.pri'))], ['这台电脑已经断开了。', false], 'from another Orca meanwhile')
})

test('a computer that is disconnected says so while it is, then is listed anew; why it could not be stays at that computer', async () => {
  const going = held<null>()
  const answers = asMember({ 'computers.list': [thisComputer, box, { ...box, place: 'ssh:two', hostId: 'h7', name: '第二台' }], 'sessions.list': [], 'computers.disconnect': () => going.answer })
  await inSettings(answers)
  await disconnect()
  assert.deepEqual(page.last('computers.disconnect'), { hostId: 'h2' })
  assert.ok(rows()[1].includes('正在断开…') && !rows()[2].includes('正在断开…'), rows().join('|'))
  assert.equal(page.root.querySelectorAll<HTMLButtonElement>('button[disabled]').length, 1, 'everything else can be pressed meanwhile')
  answers['computers.list'] = [thisComputer, { ...box, online: false, hostId: null }]
  going.release(null)
  await page.tick(0)
  assert.ok(page.shows('开发机 已断开。') && rows()[1] === '开发机 未连接 连接', page.text())

  answers['computers.list'] = [thisComputer, box]
  answers['computers.disconnect'] = fail('unreachable', '连不上服务器')
  await page.post({ what: 'computers' })
  await disconnect()
  assert.deepEqual(alerts(), ['没有断开：连不上服务器'])
  await page.click('知道了')
  await page.click('退出团队…')
  assert.ok(alerts().includes('没有断开：连不上服务器'), 'doing something else does not take it away')
  answers['computers.disconnect'] = null
  await disconnect()
  assert.equal(alerts().includes('没有断开：连不上服务器'), false)
})

/** A worker that begins what it is asked to and goes on with it until the test ends it. */
function working(special: Answers = {}): { answers: Answers; end(how: Partial<Job>): void } {
  let jobs: Job[] = []
  let begun = 0
  const answers = asMember({
    'panel.open': () => opening(joined, teamView(), jobs),
    'jobs.start': (work: Work) => {
      const job: Job = { id: `j${++begun}`, about: work.kind === 'connect' ? work.place : 'x', work, startedAt: 1, state: 'running' }
      jobs = [...jobs, job]
      return job
    },
    'jobs.list': () => jobs,
    'jobs.dismiss': ({ id }: { id: string }) => {
      jobs = jobs.filter((job) => job.id !== id)
      return null
    },
    ...special
  })
  return { answers, end: (how) => { jobs = jobs.map((job) => (job.state === 'running' ? { ...job, state: 'done', endedAt: 2, result: null, ...how } : job)) } }
}

test('connecting a computer over SSH says that it goes on, then that it is connected; why it was not stays at that computer until it is read', async () => {
  const away: Computer = { place: 'ssh:box', hostId: null, name: '开发机', online: false }
  const { answers, end } = working({ 'computers.list': [thisComputer, away, { ...away, place: 'ssh:two', name: '第二台' }] })
  await inSettings(answers)
  await page.click('连接')
  assert.deepEqual(page.last('jobs.start'), { kind: 'connect', title: '开发机', place: 'ssh:box' })
  assert.deepEqual(rows().slice(1), ['开发机 未连接 正在连接… 在那台电脑上开一个终端 · 下载小程序，启动它 · 让它连上团队服务器', '第二台 未连接 连接'])
  end({ state: 'failed', result: undefined, failure: fail('failed', '没有连上，原因在刚打开的终端里') })
  await page.post({ what: 'jobs' })
  assert.deepEqual(alerts(), ['没有连上：没有连上，原因在刚打开的终端里 知道了'])
  assert.equal(page.root.querySelector('.toast'), null, 'it is said at the computer, not on top as well')
  await page.click('知道了')
  assert.deepEqual([alerts(), page.last('jobs.dismiss')], [[], { id: 'j1' }])

  await page.click('连接')
  answers['computers.list'] = [thisComputer, { ...away, hostId: 'h2', online: true }]
  end({})
  await page.post({ what: 'jobs' })
  assert.ok(page.shows('「开发机」已连接。') && rows()[1] === '开发机 已连接 断开', page.text())
})

test('a computer whose program is old says so and is updated by connecting it again; it works as it is, too', async () => {
  const { answers, end } = working({ 'computers.list': [thisComputer, { ...box, outdated: true }] })
  await inSettings(answers)
  assert.ok(rows()[1].startsWith('开发机 已连接 断开 这台电脑上的程序是旧版'))
  await page.click('更新')
  assert.deepEqual(page.last('jobs.start'), { kind: 'connect', title: '开发机', place: 'ssh:box' })
  assert.ok(rows()[1].includes(' 正在更新… 在那台电脑上开一个终端'), rows()[1])
  answers['computers.list'] = [thisComputer, box]
  end({})
  await page.post({ what: 'jobs' })
  assert.equal(rows()[1], '开发机 已连接 断开')
})

test('who joined without connecting this computer connects it here later', async () => {
  const { answers } = working({ 'computers.list': [{ ...thisComputer, hostId: null, online: false }] })
  answers['panel.open'] = opening({ ...joined, connects: false })
  await inSettings(answers)
  assert.ok(rows()[0].startsWith('笔记本（这台） 未连接 连接 加入时选了先不连。'), rows()[0])
  await page.click('连接')
  assert.deepEqual(page.last('jobs.start'), { kind: 'connect', title: '笔记本（这台）', place: 'local' })
  // One that is to be connected and is not yet has nothing to press: the plugin goes on trying by itself.
  await again(asMember({ 'computers.list': [{ ...thisComputer, online: false }] }))
  assert.equal(rows()[0], '笔记本（这台） 未连接 正在连接团队服务器。')
})

// ----- codes to pass on -----

/** Stands in for the clipboard: what a press on “复制” selected when it asked for it to be copied. */
function clipboard(works = true): { text: string | null } {
  const held: { text: string | null } = { text: null }
  const document = page.root.ownerDocument as Document & { execCommand(name: string): boolean }
  document.execCommand = (name) => {
    if (name === 'copy' && works) held.text = (document.activeElement as HTMLTextAreaElement).value
    return works
  }
  return held
}

test('a code for a colleague, for another computer of one’s own and for a member to sign in again come each with their own words and are called what their button calls them, on screen first; one more press copies exactly those', async () => {
  const answers = settings()
  await inSettings(answers)
  const copied = clipboard()
  const shown = () => [...page.root.querySelectorAll('.code')].map((one) => one.textContent)
  const ending = (name: string) => `\n服务器地址：https://team.example.com\n${name}：ABCD-1234`

  await page.click('＋ 添加电脑')
  await page.click('那台也装了 Orca')
  assert.deepEqual(page.last('team.invite'), { self: true })
  assert.deepEqual(shown(), [`在那台电脑上打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。要填名字就填你原来的，会沿用它。${ending('登录码')}`])
  assert.ok(page.shows('登录码：在你的另一台电脑上用') && page.shows('登录码只能用一次，7 天内有效') && !page.shows('邀请码只能用一次'), page.text())
  assert.equal(copied.text, null, 'nothing is copied before it is asked for')
  await page.click('复制')
  assert.equal(copied.text, shown()[0])
  assert.ok(page.shows('已复制'))

  await page.click('邀请同事')
  assert.deepEqual(page.last('team.invite'), { self: false })
  assert.equal(shown()[1], `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，填上你的名字，点“加入”。${ending('邀请码')}`)
  assert.ok(page.shows('邀请码：把这段发给同事') && page.shows('邀请码只能用一次，7 天内有效') && page.find('再生成一个邀请码'))

  await page.click('管理 博')
  await pick('重新登录码')
  await page.click('生成重新登录码')
  assert.deepEqual(page.last('team.relogin'), { userId: 'bob' })
  const forBob = dialog()!.querySelector('.code')!.textContent
  assert.equal(forBob, `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。要填名字就填你原来的，会沿用它。用了之后，原来的登录全部失效，SSH 和 WSL 的电脑要重新连接。${ending('重新登录码')}`)
  assert.ok(wordsIn(dialog()!).includes('重新登录码：把这段发给这位同事') && wordsIn(dialog()!).includes('重新登录码只能用一次，1 小时内有效'), wordsIn(dialog()!))
  await page.click('[role=dialog] .code + .row button')
  assert.equal(copied.text, forBob)
})

test('the string for another Orca: only the computer that signed in with it is said to be connected, and not one that is switched on meanwhile', async () => {
  // Guards: the review of all functions, 会话 #18 (the computer at the office was switched on, and was said to be the one that was being added).
  const office: Computer = { place: 'other:h8', hostId: 'h8', name: '办公室的', online: false, joinedAt: 5 }
  const answers = asMember({ 'computers.list': [thisComputer, office, { ...office, place: 'other:h7', hostId: 'h7', name: '旧登录过期的' }] })
  await inSettings(answers)
  await page.click('＋ 添加电脑')
  await page.click('那台也装了 Orca')
  const now = async (...all: Computer[]) => {
    answers['computers.list'] = [thisComputer, ...all]
    await page.tick(5_000)
  }
  const said = () => [...page.root.querySelectorAll('[role=status]')].map(wordsIn).filter((one) => one.includes('连上了') && !one.includes('等那台'))
  await now({ ...office, online: true })
  assert.deepEqual(said(), [], page.text())
  assert.ok(page.shows('等那台电脑连上…'))
  await now({ ...office, online: true }, { place: 'other:h9', hostId: 'h9', name: '新笔记本', online: true, joinedAt: 9 }, { ...office, place: 'other:h7', hostId: 'h7', name: '旧登录过期的', online: true, joinedAt: 10 })
  assert.deepEqual(said().map((one) => one.split(' ')[0]), ['新笔记本', '旧登录过期的'], page.text())
})

test('where copying does not work it says so, and the words stay to be selected', async () => {
  await inSettings(asMember())
  clipboard(false)
  await page.click('＋ 添加电脑')
  await page.click('那台也装了 Orca')
  await page.click('复制')
  assert.ok(page.shows('没有复制上。选中上面这段，自己复制') && !page.shows('已复制') && page.root.querySelector('.code'), page.text())
})

test('a code that could not be made says why where it was asked for', async () => {
  await inSettings(asMember({ 'team.invite': fail('unreachable', '连不上服务器') }))
  await page.click('＋ 添加电脑')
  await page.click('那台也装了 Orca')
  assert.deepEqual([alerts(), page.root.querySelector('.code')], [['没有生成：连不上服务器'], null])
})

// ----- leaving -----

test('before leaving it says that only an administrator can let one back in; who leaves is where one joins, with what the worker says about it', async () => {
  const left = { ...nobody, server: 'https://team.example.com', problem: '已在这台电脑上退出。服务器当时连不上，那边的登录可能还在' }
  const answers = asMember({ 'team.leave': fail('failed', '没能写入登录文件') })
  await inSettings(answers)
  assert.equal(page.shows('重新登录码'), false)
  await page.click('退出团队…')
  assert.ok(page.shows('在这台电脑上退出团队？') && page.shows('再进来要向管理员要“重新登录码”。') && page.shows('上面连接过的其他电脑会继续上传，要停就先点“断开”。'), page.text())
  assert.equal(page.shows('你是管理员'), false)
  assert.equal(page.count('team.leave'), 0, 'nothing is done before it is confirmed')
  await page.click('取消')
  assert.ok(page.find('退出团队…') && !page.shows('在这台电脑上退出团队？'))

  await page.click('退出团队…')
  await page.click('退出')
  assert.deepEqual(alerts(), ['没有退出：没能写入登录文件'])
  answers['team.leave'] = left
  answers['panel.open'] = opening(left, null)
  await page.click('退出')
  assert.ok(page.find('#join-link') && page.shows('已在这台电脑上退出。服务器当时连不上，那边的登录可能还在') && !page.find('退出团队…'), page.text())
  assert.deepEqual(page.panel.store.get().settings.failed, {})
})

test('an administrator who leaves is reminded to see that another one is there', async () => {
  await inSettings(settings())
  await page.click('退出团队…')
  assert.ok(page.shows('你是管理员，先确认还有别的管理员。'))
})

// ----- what is stored by itself -----

test('a member reads whether sessions are stored by themselves: not at all, for their owner only, for the whole team, and for how many days; with nothing to change', async () => {
  let isOpen = false
  const stored = async (now: Rules) => {
    await (isOpen ? again : inSettings)(asMember({ 'team.rules': now }))
    isOpen = true
    assert.equal(page.root.querySelector('textarea, #rules-days'), null)
    assert.equal(page.find('保存'), null)
    return wordsIn(page.root.querySelector('.card.small')!)
  }
  const ask = '邀请同事、改自动存到服务器的范围，要找管理员。'
  assert.equal(await stored(rules), `没有开。 只有你共享的会话会存到服务器。 ${ask}`)
  assert.equal(await stored({ repositories: ['git.example.com/web', 'github.com/acme'], visibility: 'private', keepDays: 0 }),
    `管理员开了。 这些仓库里的会话会自动存到服务器：git.example.com/web、github.com/acme。内容只有你自己能看，管理员看得到标题。 ${ask}`)
  assert.equal(await stored({ repositories: ['git.example.com'], visibility: 'team', keepDays: 30 }),
    `管理员开了。 这些仓库里的会话会自动存到服务器：git.example.com。一存上来全团队就能看。 服务器上的会话 30 天没用就删除，共享的也一样。 ${ask}`)
  assert.equal(await stored({ ...rules, keepDays: 90 }), `没有开。 只有你共享的会话会存到服务器。 服务器上的会话 90 天没用就删除，共享的也一样。 ${ask}`)
  assert.equal(page.count('team.members') + page.count('team.log'), 0, 'a member does not ask for what only administrators get')
  assert.equal(page.shows('成员') || page.shows('操作记录'), false)
})

test('an administrator saves what is stored by itself as it was filled in; fewer days say that sessions are deleted at once; 取消 brings back what is saved', async () => {
  const saved: Rules = { repositories: ['git.example.com/web'], visibility: 'private', keepDays: 30 }
  const answers = settings({ 'team.rules': saved, 'team.setRules': ({ before: _, ...asked }: Rules & { before: Rules }) => asked })
  await inSettings(answers)
  const field = (id: string) => page.root.querySelector<HTMLInputElement>(id)!.value
  const save = () => page.root.querySelector<HTMLButtonElement>('#rules-days ~ .row .btn.pri')!
  assert.deepEqual([field('#rules-repositories'), field('#rules-days'), save().textContent, save().disabled], ['git.example.com/web', '30', '保存', true])
  assert.equal(page.find('取消'), null)

  await page.type('#rules-days', '7')
  assert.deepEqual([save().textContent, save().disabled, save().classList.contains('danger')], ['保存并删除', false, true])
  assert.deepEqual(alerts(), ['保存后，超过 7 天没用的会话马上从服务器删除。 删了找不回来，只能由本人重新共享。'])
  await page.click('取消')
  assert.deepEqual([field('#rules-days'), save().textContent, save().disabled, alerts()], ['30', '保存', true, []])

  await page.type('#rules-days', '60')
  assert.deepEqual([save().textContent, alerts()], ['保存', []], 'more days delete nothing')
  await page.type('#rules-days', '一个月')
  assert.deepEqual([save().disabled, alerts()], [true, ['天数要填整数，例如 30；0 是一直留着']])
  await page.type('#rules-days', '14')
  await page.type('#rules-repositories', ' git.example.com/web \n\ngithub.com/acme\n')
  await page.click('全团队')
  await page.click('保存并删除')
  assert.deepEqual(page.last('team.setRules'), { repositories: ['git.example.com/web', 'github.com/acme'], visibility: 'team', keepDays: 14, before: saved })
  assert.ok(page.shows('已保存，各台电脑马上按新的来。'))
  assert.deepEqual([field('#rules-repositories'), field('#rules-days'), save().textContent, save().disabled], ['git.example.com/web\ngithub.com/acme', '14', '保存', true])
  assert.equal(page.root.querySelector('.cols > :last-child [role=radio][aria-checked=true]')?.textContent?.startsWith('全团队'), true)
})

test('what was filled in stays when the rules are read anew meanwhile, and that is what is saved; why it was not saved stays under the form', async () => {
  const answers = settings({ 'team.rules': { ...rules, keepDays: 30 }, 'team.setRules': fail('refused', '只有管理员可以改') })
  await inSettings(answers)
  await page.type('#rules-repositories', 'git.example.com')
  answers['team.rules'] = { repositories: ['github.com/other'], visibility: 'team', keepDays: 30 }
  await page.post({ what: 'sessions', mine: false })
  assert.equal(page.root.querySelector<HTMLTextAreaElement>('#rules-repositories')!.value, 'git.example.com')
  assert.equal(page.root.querySelector('.cols > :last-child [role=radio][aria-checked=true]')?.textContent?.startsWith('全团队'), true, 'what was not changed here follows what is saved')
  await page.click('保存')
  // Guards: function review, 待办和加入 1. The server is told over what the repositories were written here: others have changed the same since.
  assert.deepEqual(page.last('team.setRules'), { repositories: ['git.example.com'], visibility: 'team', keepDays: 30, before: { repositories: rules.repositories, visibility: 'team', keepDays: 30 } })
  assert.deepEqual(alerts(), ['没有保存：只有管理员可以改'])
  assert.equal(page.root.querySelector<HTMLTextAreaElement>('#rules-repositories')!.value, 'git.example.com', 'and it can be saved again')
  await page.click('保存')
  assert.deepEqual((page.last('team.setRules') as { before: Rules }).before.repositories, ['github.com/other'], 'once they were told what stands there now, it goes by that')
})

// ----- members -----

const listed = () => [...page.root.querySelectorAll('.cols > :nth-child(2) > .item')].map(wordsIn)

test('the members are listed with what an administrator may know: who is connected, how many sessions, how many taken over, and who keeps what someone left', async () => {
  await inSettings(settings({ 'team.members': [...members, member({ id: 'eve', name: '伊' }, { leftAt: 2, sessions: 1, keeper: null }), member({ id: 'fay', name: '方' }, { leftAt: 3 })] }))
  assert.deepEqual(listed(), [
    '安 安（我） 管理员 · 在线 · 2 个会话',
    '博 博 在线 · 3 个会话 · 接手了 2 个 · 1 个在运行 管理',
    '陈 陈 不在线 · 0 个会话 管理',
    '丁 丁 已离开 · 4 个会话 · 由 博 负责 管理',
    '伊 伊 已离开 · 1 个会话 留下的会话现在没人负责，请重新交接给一位同事 管理',
    '方 方 已离开 · 0 个会话 管理'
  ])
  assert.equal(wordsIn(page.root.querySelector('#settings-members')!), '成员 3 只有管理员能看到')
})

test('removing a member needs someone to give their sessions to, says how many there are with those they took over, and asks for just that', async () => {
  const going = held<null>()
  const answers = settings({ 'team.removeMember': () => going.answer })
  await inSettings(answers)
  await page.click('＋ 添加电脑')
  await page.click('那台也装了 Orca')
  await page.click('邀请同事')
  await page.click('管理 博')
  const confirm = () => dialog()!.querySelector<HTMLButtonElement>('.df .btn.pri')!
  assert.deepEqual([dialog()!.getAttribute('aria-label'), confirm().textContent?.trim(), confirm().disabled], ['成员：博', '先选要做什么', true])
  assert.deepEqual([...dialog()!.querySelectorAll('[role=radio] b')].map(wordsIn), ['重新登录码', '设为管理员', '移除'])
  await pick('移除')
  assert.ok(wordsIn(dialog()!).includes('博 不能再登录。已经存到服务器的 5 个会话（其中 2 个是以前接手的）会留着，选一位同事来看和接手。还没用掉的邀请码和重新登录码会一起作废，要重新发。'), wordsIn(dialog()!))
  assert.deepEqual([confirm().textContent?.trim(), confirm().disabled], ['先选交给谁', true])
  assert.deepEqual([...dialog()!.querySelectorAll('option')].map((one) => one.textContent), ['选一位同事', '安', '陈'], 'neither the one who goes nor anyone who has left')
  await page.choose('#member-successor', 'cat')
  assert.deepEqual([confirm().textContent?.trim(), confirm().classList.contains('danger')], ['移除，会话交给陈', true])
  assert.equal(page.count('team.removeMember'), 0)
  await page.click('移除，会话交给陈')
  assert.deepEqual([confirm().textContent?.trim(), confirm().disabled], ['正在移除…', true])
  answers['team.members'] = [members[0], member(cat, { kept: 5 }), member(bob, { leftAt: 5, sessions: 3, keeper: '陈' }), members[3]]
  going.release(null)
  await page.tick(0)
  assert.deepEqual(page.last('team.removeMember'), { userId: 'bob', successorId: 'cat' })
  assert.ok(dialog() === null && page.shows('博 已不能登录，会话交给了 陈。'), page.text())
  assert.deepEqual(listed().slice(1, 3), ['陈 陈 不在线 · 0 个会话 · 接手了 5 个 管理', '博 博 已离开 · 3 个会话 · 由 陈 负责 管理'])
  assert.deepEqual([...page.root.querySelectorAll('.code')].length, 1, 'the code for a colleague is void now, the one for one’s own computer is not')
  assert.ok(page.find('邀请同事'))
})

test('what someone left is handed over again, and they are let back with a code: each asks for it and says what it leads to', async () => {
  const answers = settings({ 'team.handOver': null })
  await inSettings(answers)
  await page.click('管理 丁')
  assert.deepEqual([...dialog()!.querySelectorAll('[role=radio] b')].map(wordsIn), ['让他回来', '重新交接'])
  await pick('重新交接')
  assert.ok(wordsIn(dialog()!).includes('丁 留下了 4 个会话，现在由 博 负责。选一位同事来看和接手。') && !page.shows('没有共享的'))
  await page.choose('#member-successor', 'cat')
  await page.click('交给陈')
  assert.deepEqual(page.last('team.handOver'), { userId: 'dan', successorId: 'cat' })
  assert.ok(dialog() === null && page.shows('丁 留下的会话已经交给 陈。'), page.text())
  assert.ok(page.count('team.members') >= 2 && page.count('team.log') >= 2, 'the members and the log are read anew')

  await page.click('管理 丁')
  await pick('让他回来')
  assert.ok(wordsIn(dialog()!).includes('生成一个邀请码发给 丁，用了它才算回来。回来后先是普通成员，自己的会话由本人负责；共享过的，接手的同事仍然能看。'))
  await page.click('生成邀请码')
  assert.deepEqual(page.last('team.relogin'), { userId: 'dan' })
  assert.ok(dialog()!.querySelector('.code')!.textContent!.startsWith('打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”，就用原来的身份回到团队，以前的会话还在。'))
  assert.ok(wordsIn(dialog()!).includes('邀请码：把这段发给这位同事') && wordsIn(dialog()!).includes('邀请码只能用一次，1 小时内有效'), wordsIn(dialog()!))
  assert.ok(page.find('再生成一个') && page.find('好了'))
  await page.click('好了')
  assert.equal(dialog(), null)
})

test('before someone is removed, or what they left is handed over again, it is said how many of their sessions nobody will open, with those they took over', async () => {
  await inSettings(settings({ 'team.members': [members[0], member(bob, { sessions: 3, kept: 2, unshared: 1, keptUnshared: 1 }), member(cat), member(dan, { leftAt: 1, sessions: 4, keeper: '博', unshared: 3 })] }))
  await page.click('管理 博')
  await pick('移除')
  assert.ok(wordsIn(dialog()!).includes('选一位同事来看和接手。没有共享的 2 个，谁都打不开，接手的同事和管理员也不行。还没用掉的邀请码'), wordsIn(dialog()!))
  await page.click('取消')
  await page.click('管理 丁')
  await pick('重新交接')
  assert.ok(wordsIn(dialog()!).includes('选一位同事来看和接手。没有共享的 3 个，谁都打不开，接手的同事和管理员也不行。'), wordsIn(dialog()!))
})

test('a member is made an administrator, which is said to be for good; one who is already is not offered it', async () => {
  const answers = settings({ 'team.promote': null })
  await inSettings(answers)
  await page.click('管理 陈')
  await pick('设为管理员')
  assert.ok(wordsIn(dialog()!).includes('管理员能邀请和移除成员、改自动存到服务器的范围、看操作记录。设了以后这里不能取消。'))
  answers['team.members'] = [members[0], members[1], member(cat, { isAdmin: true }), members[3]]
  await page.click('[role=dialog] .df .btn.pri')
  assert.deepEqual(page.last('team.promote'), { userId: 'cat' })
  assert.ok(dialog() === null && page.shows('陈 现在是管理员。') && listed()[2].includes('管理员 · 不在线'), page.text())
  await page.click('管理 陈')
  assert.deepEqual([...dialog()!.querySelectorAll('[role=radio] b')].map(wordsIn), ['重新登录码', '移除'])
})

test('what could not be done about a member is said in their dialog and stays there, and nothing else is held up meanwhile', async () => {
  const going = held<unknown>()
  await inSettings(settings({ 'team.promote': () => going.answer }))
  await page.click('管理 陈')
  await pick('设为管理员')
  await page.click('[role=dialog] .df .btn.pri')
  assert.equal(dialog()!.querySelector('.df .btn.pri')!.textContent?.trim(), '正在设置…')
  await page.click('关掉，后台接着做')
  await page.click('邀请同事')
  assert.ok(page.root.querySelector('.code'), 'something else was done meanwhile')
  going.release(fail('refused', '只有管理员可以这样做'))
  await page.tick(0)
  await page.click('管理 陈')
  assert.deepEqual(alerts(), ['没有做成：只有管理员可以这样做'])
})

test('with an older server, which does not say who keeps what, someone who left is listed and cannot be managed', async () => {
  const old = ({ kept: _kept, keeper: _keeper, ...rest }: Member) => rest
  await inSettings(settings({ 'team.members': members.map(old) }))
  assert.deepEqual(listed(), ['安 安（我） 管理员 · 在线 · 2 个会话', '博 博 在线 · 3 个会话 · 1 个在运行 管理', '陈 陈 不在线 · 0 个会话 管理', '丁 丁 已离开 · 4 个会话'])
})

test('Escape closes the dialog about a member first, then the settings', async () => {
  await inSettings(settings())
  await page.click('管理 博')
  await page.key('[role=dialog] [role=radio]', 'Escape')
  assert.deepEqual([dialog(), page.panel.store.get().inSettings], [null, true])
  await page.key('.app', 'Escape')
  assert.equal(page.panel.store.get().inSettings, false)
})

// ----- the ways in -----

/** Notes what was brought into sight. */
function scrolled(): string[] {
  const seen: string[] = []
  const Element = (page.root.ownerDocument.defaultView as unknown as { HTMLElement: typeof HTMLElement }).HTMLElement
  Element.prototype.scrollIntoView = function scrollIntoView(this: HTMLElement) { seen.push(this.id) }
  return seen
}

test('from the list of everyone an administrator gets to the members, where each one can be managed', async () => {
  page = await open({ answers: settings() })
  const seen = scrolled()
  await page.click('全部 3 人')
  await page.click('管理成员')
  assert.deepEqual([dialog(), page.panel.store.get().inSettings], [null, true])
  assert.ok(seen.length > 0 && seen.every((id) => id === 'settings-members'), `the members are brought into sight: ${seen}`)
  assert.ok(page.find('管理 博') && page.find('管理 陈') && page.find('邀请同事'), page.text())
  await page.click('← 返回')
  seen.length = 0
  await page.click('设置和成员')
  assert.deepEqual(seen, [], 'the gear opens the settings at their beginning')
})

test('who is alone in the team gets from 邀请同事 straight to a code to pass on', async () => {
  page = await open({ answers: settings({ 'panel.open': opening(admin, teamView({ people: [colleague(ann)], sessions: [] })), 'team.members': [members[0]] }) })
  await page.click('邀请同事')
  assert.deepEqual([page.panel.store.get().inSettings, page.last('team.invite')], [true, { self: false }])
  assert.ok(page.root.querySelector('.code')?.textContent?.includes('邀请码：ABCD-1234') && page.shows('把这段发给同事'), page.text())
})

// ----- the log -----

test('what administrators did last is at the end of the settings: the newest few, then all fifty; a member has none of it', async () => {
  const log: LogEntry[] = Array.from({ length: 50 }, (_, nth) => ({ at: NOW - nth * 3_600_000, name: '安', text: ` 把 第 ${nth + 1} 位 设为管理员` }))
  await inSettings(settings({ 'team.log': log }))
  const lines = () => [...page.root.querySelectorAll('.logline')].map(wordsIn)
  assert.equal([...page.root.querySelectorAll('.cols > :nth-child(2) > .sec')].map(wordsIn).at(-1), '操作记录')
  assert.deepEqual([lines().length, lines()[0], lines()[2]], [6, '安 把 第 1 位 设为管理员 刚刚', '安 把 第 3 位 设为管理员 2 小时前'])
  await page.click('再看 44 条')
  assert.deepEqual([lines().length, lines()[49]], [50, '安 把 第 50 位 设为管理员 2 天前'])
  assert.ok(page.shows('只列出最近 50 条。'))

  await again(settings({ 'team.log': [] }))
  assert.ok(page.shows('还没有记录。'))

  await again(asMember({ 'team.log': log }))
  assert.deepEqual([lines(), page.shows('操作记录'), page.count('team.log')], [[], false, 0])
})

/**
 * Stands in for the drawing, which a page that is not drawn lacks: words cut to two lines are taller than their room when
 * they are more than `fit`.
 * @returns gives the panel another width, so that `fit` is another one from then on
 */
function drawnWith(fit: number): (fit: number) => Promise<void> {
  const window = page.root.ownerDocument.defaultView as unknown as { HTMLElement: typeof HTMLElement; ResizeObserver: unknown }
  const { prototype } = window.HTMLElement
  Object.defineProperty(prototype, 'clientHeight', { configurable: true, get: () => 40 })
  Object.defineProperty(prototype, 'scrollHeight', { configurable: true, get(this: HTMLElement) { return this.classList.contains('lines2') && this.textContent!.length > fit ? 120 : 40 } })
  const watching = new Set<() => void>()
  window.ResizeObserver = class {
    readonly #changed: () => void
    constructor(changed: () => void) { this.#changed = changed }
    observe() { watching.add(this.#changed) }
    disconnect() { watching.delete(this.#changed) }
  }
  return async (other) => {
    fit = other
    for (const changed of [...watching]) changed()
    await settle()
  }
}

test('an entry of the log that takes more than two lines shows two, and all of it once 展开 is pressed; one that fits has nothing to press', async () => {
  const read = held<LogEntry[]>()
  page = await open({ answers: settings({ 'team.log': () => read.answer }) })
  await page.click('设置和成员')
  const widen = drawnWith(40)
  const long = ` 改了自动集中：${'git.example.com/acme、'.repeat(4)}里的会话会存到团队服务器`
  read.release([{ at: NOW, name: '安', text: long }, { at: NOW, name: '安', text: ' 把 博 设为管理员' }])
  await page.tick(0)
  const lines = () => [...page.root.querySelectorAll('.logline')].map((line) => [line.querySelector('.lines2') !== null, line.querySelector('button')?.textContent])
  assert.deepEqual(lines(), [[true, '展开'], [true, undefined]])
  const pressed = page.find('展开')
  await page.click('展开')
  assert.deepEqual(lines(), [[false, '收起'], [true, undefined]])
  assert.ok(page.shows(long.trim()), 'the words are all in the page either way')
  await page.click('收起')
  assert.deepEqual(lines(), [[true, '展开'], [true, undefined]])
  assert.ok(page.find('展开') === pressed, 'the button that was pressed is still the same one, so that the focus stays on it')

  // The panel is dragged wider and narrower; nothing else happens that would draw it anew.
  await widen(400)
  assert.deepEqual(lines(), [[true, undefined], [true, undefined]], 'all of it fits now')
  await widen(5)
  assert.deepEqual(lines(), [[true, '展开'], [true, '展开']])
  await page.click('展开')
  await widen(400)
  assert.deepEqual(lines()[0], [false, '收起'], 'what was unfolded stays so until it is folded')
  await page.click('收起')
  assert.deepEqual(lines(), [[true, undefined], [true, undefined]])
})

// ----- reading -----

test('each block that could not be read says why in its place with the way to try again, and the others are there', async () => {
  const broken = fail('failed', '服务器内部出错了')
  for (const [name, what, there] of [
    ['computers.list', '你的电脑', ['博', '还没有记录。', '#rules-days']], ['team.members', '成员', ['笔记本（这台）', '还没有记录。', '#rules-days']],
    ['team.rules', '自动存到服务器的范围', ['笔记本（这台）', '博', '还没有记录。']], ['team.log', '操作记录', ['笔记本（这台）', '博', '#rules-days']]
  ] as const) {
    const answers = settings({ [name]: broken })
    await (name === 'computers.list' ? inSettings : again)(answers)
    assert.deepEqual(alerts(), [`没读到${what}：服务器内部出错了 重试`], name)
    for (const one of there) assert.ok(one.startsWith('#') ? page.root.querySelector(one) : page.shows(one), `${name}: ${one} is there`)
    assert.equal(page.shows('正在读取'), false, 'nothing turns for ever')
    await page.click('重试')
    assert.deepEqual(alerts(), [`没读到${what}：服务器内部出错了 重试`], 'it failed again, and still says so')
    answers[name] = settings()[name]
    const before = page.asked.length
    await page.click('重试')
    assert.deepEqual([alerts(), page.asked.slice(before).map(([asked]) => asked)], [[], [name]], 'only that block is read again')
  }
})

test('a block says that it is being read until it is, and one that was read stays while it cannot be brought up to date', async () => {
  const first = held<Member[]>()
  const answers = settings({ 'team.members': () => first.answer })
  page = await open({ answers })
  await page.click('设置和成员')
  assert.ok(page.shows('正在读取……') && page.shows('笔记本（这台）') && page.root.querySelector('#rules-days'), page.text())
  first.release(members)
  await page.tick(0)
  assert.ok(!page.shows('正在读取') && page.find('管理 博'))
  answers['team.members'] = fail('unreachable', '连不上服务器')
  await page.post({ what: 'sessions', mine: false })
  assert.ok(page.find('管理 博') && page.find('成员没更新到，点这里重试'), page.text())
  answers['team.members'] = members
  await page.click('成员没更新到，点这里重试')
  assert.equal(page.find('成员没更新到，点这里重试'), null)
})

test('who is made an administrator while the settings are open gets there what administrators look after', async () => {
  const answers = asMember()
  await inSettings(answers)
  assert.equal(page.root.querySelector('#settings-members'), null)
  answers['team.status'] = admin
  await page.post({ what: 'status' })
  await page.tick(0)
  assert.ok(page.find('管理 博') && page.root.querySelector('#rules-days') && page.shows('还没有记录。') && page.shows('设置和成员'), page.text())
})

test('once the server is back, what the settings could not read while it was away is read without a press', async () => {
  let isAway = true
  const away = fail('unreachable', '连不上服务器')
  const answers = settings({
    'panel.open': () => opening({ ...admin, online: !isAway }), 'team.status': () => ({ ...admin, online: !isAway }),
    'team.members': () => (isAway ? away : members), 'team.rules': () => (isAway ? away : rules)
  })
  await inSettings(answers)
  assert.equal(alerts().length, 2)
  assert.ok(page.shows('连不上，正在重试'))
  isAway = false
  await page.post({ what: 'status' })
  await page.tick(0)
  assert.ok(alerts().length === 0 && page.find('管理 博') && page.shows('在线'), page.text())
})

test('while sessions go on changing what they are at, an administrator’s settings are read anew at once and then once in three seconds; a press is asked for at once', async () => {
  await inSettings(settings())
  const reads = () => ['computers.list', 'team.rules', 'team.members', 'team.log'].map((name) => page.count(name))
  const [before, asked] = [reads(), page.asked.length]
  // As the worker tells of it while agents start, wait for their owners and stop: every 300 ms, for ten seconds.
  for (let turn = 0; turn < 33; turn++) {
    await page.post({ what: 'sessions', mine: false })
    await page.tick(300)
  }
  assert.deepEqual(reads().map((count, at) => count - before[at]), [4, 4, 4, 4], 'each block was read at once, and then once in three seconds')
  assert.ok(page.asked.length - asked <= 30, `asked ${page.asked.length - asked} times in ten seconds, of the 120 that Orca allows`)
  await page.click('邀请同事')
  assert.deepEqual([page.refused, page.count('team.invite'), page.shows('ABCD-1234')], [0, 1, true])
})

test('what a colleague is called and what the log says stay text', async () => {
  const hostile = '<img src=x onerror=alert(1)><b>粗</b>'
  await inSettings(settings({ 'team.members': [members[0], member({ id: 'x', name: hostile }, { leftAt: 1, sessions: 1, keeper: hostile })], 'team.log': [{ at: NOW, name: hostile, text: hostile }] }))
  await page.click(`管理 ${hostile}`)
  await pick('重新交接')
  assert.equal(page.root.querySelector('img'), null)
  assert.deepEqual([...page.root.querySelectorAll('b')].filter((one) => one.textContent === '粗'), [])
  assert.ok(page.shows(`${hostile} 留下了 1 个会话，现在由 ${hostile} 负责。`), page.text())
})
