/** The settings, over the page that one was on: one's own name, computers and login, and for administrators the members, which pages there are, and what was done. */
import { afterEach, assert, test } from 'orca/testing'
import type { Computer, GoesWith, Invitation, Job, LogEntry, Member, Status, TeamPage, Work } from '../../protocol'
import { invitationIn } from '../logic/invitation'
import { NOON, admin as anAdmin, ann, bob, cat, colleague, fail, joined as aMember, nobody, open, opening, sample, session, settle, teamView, thisComputer, wordsIn, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const NOW = NOON
const pages: TeamPage[] = [{ name: 'feishu', label: '飞书', isOn: true }, { name: 'knowledge', label: '知识', isOn: true }, { name: 'skills', label: '技能', isOn: false }]
/** A server that takes another name, and turns pages off. */
const newer = (status: Status): Status => ({ ...status, blocks: ['settings', 'my-computers'] })
const [admin, joined] = [newer(anAdmin), newer(aMember)]
const member = (person: { id: string; name: string }, about: Partial<Member> = {}): Member => ({ ...person, isAdmin: false, leftAt: null, sessions: 0, working: 0, lastActive: null, connected: 0, ...about })
const dan = { id: 'dan', name: '丁' }
const members = [member(ann, { isAdmin: true, connected: 1, sessions: 2 }), member(bob, { connected: 1, sessions: 3, working: 1 }), member(cat), member(dan, { leftAt: 1, sessions: 4 })]
const code = { server: 'https://team.example.com', code: 'ABCD-1234' }

/** The worker's answers for the settings; `special` says what differs. */
const settings = (special: Answers = {}): Answers => sample({
  'panel.open': opening(admin), 'team.status': admin, 'team.members': members, 'team.goesWith': { sessions: 0, bots: 0 }, 'team.log': [], 'team.invite': code, 'team.relogin': code, 'team.pages': pages, 'team.invitations': [], ...special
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
/** What is asked over the settings; the settings themselves are a dialog as well. */
const dialog = () => [...page.root.querySelectorAll<HTMLElement>('[role=dialog]')].filter((one) => !one.parentElement!.classList.contains('u-side')).at(-1) ?? null
const drawer = () => page.root.querySelector<HTMLElement>('.u-side > [role=dialog]')
const press = async (element: HTMLElement | null | undefined) => {
  assert.ok(element && !(element as HTMLButtonElement).disabled, `nothing to press. On screen: ${page.text().slice(0, 600)}`)
  element.click()
  await settle()
}
/** The rows of 我的电脑, or of 成员. */
const rowsOf = (at: 'computers' | 'members') => [...page.root.querySelectorAll<HTMLElement>(`#settings-${at} .settings-row`)]
/** What the ⋯ of a computer or a member offers, by a word of its row. A menu that is open closes first, as with any press beside it. */
const more = async (at: 'computers' | 'members', name: string): Promise<string[]> => {
  if (page.root.querySelector('[role=menu]')) await page.press('Escape')
  await press(rowsOf(at).find((row) => wordsIn(row).includes(name))?.querySelector<HTMLElement>('.more'))
  return [...page.root.querySelectorAll('[role=menu] [role=menuitem]')].map(wordsIn)
}
const choose = async (at: 'computers' | 'members', name: string, entry: string) => {
  await more(at, name)
  await press([...page.root.querySelectorAll<HTMLElement>('[role=menu] [role=menuitem]')].find((one) => wordsIn(one) === entry))
}
const isPressable = (words: string) => !(page.find(words) as HTMLButtonElement).disabled
const alerts = () => [...page.root.querySelectorAll('[role=alert]')].map(wordsIn)
/** An answer that comes when the test lets it. */
function held<T>(): { answer: Promise<T>; release(value: T): void } {
  let release!: (value: T) => void
  return { answer: new Promise<T>((resolve) => { release = resolve }), release }
}

test('the settings lie over the page that one was on; a member finds their name and computers there, an administrator the team as well, and each the way out at the end', async () => {
  const sections = () => [...drawer()!.querySelectorAll('.u-section')].map((one) => one.getAttribute('aria-label'))
  await inSettings(asMember())
  assert.deepEqual(sections(), ['我的名字', '在 Orca 左边显示同事的会话', '我的电脑', '退出团队'])
  assert.ok(page.root.querySelector('[data-key="s1"]'), 'the page is still there')
  await again(settings())
  assert.deepEqual(sections(), ['我的名字', '在 Orca 左边显示同事的会话', '我的电脑', '成员', '打开哪几块功能', '操作记录', '退出团队'])
  await page.click('关闭')
  assert.deepEqual([drawer(), page.panel.store.get().inSettings, page.shows('修登录')], [null, false, true])
})

// ----- one's own name -----

const bar = () => wordsIn(drawer()!.querySelector('.u-save')!)
const nameField = () => page.root.querySelector<HTMLInputElement>('[aria-label=我的名字].input')

test('another name holds once it is saved, for everybody; until then it can be taken back, and leaving asks first', async () => {
  const answers = asMember({ 'team.rename': fail('refused', '这个名字已经有人用了，换一个') })
  await inSettings(answers)
  assert.equal(bar(), '', 'nothing to be saved')
  await page.type('[aria-label=我的名字].input', '博')
  assert.equal(bar(), '有改动还没保存 取消 保存')
  await page.click('保存')
  assert.deepEqual([page.last('team.rename'), alerts(), nameField()!.value], [{ name: '博' }, ['没有改名：这个名字已经有人用了，换一个'], '博'], 'what was typed stays, with why')
  await page.type('[aria-label=我的名字].input', '  ')
  assert.deepEqual([bar(), isPressable('保存')], ['名字不能空着 取消 保存', false])
  await page.click('取消')
  assert.deepEqual([nameField()!.value, bar()], ['安', ''])

  await page.type('[aria-label=我的名字].input', ' 小安 ')
  await page.key('.app', 'Escape')
  assert.ok(page.shows('不保存就关掉？') && drawer(), page.text())
  await page.click('接着选')
  answers['team.rename'] = null
  await page.click('保存')
  assert.deepEqual([page.last('team.rename'), nameField()!.value, page.panel.store.get().status.value!.me!.name, bar()], [{ name: '小安' }, '小安', '小安', '已保存'])
  await page.click('关闭')
  assert.equal(drawer(), null, 'nothing is left that would be lost')
})

test('a server from before that takes no other name, and turns no page off: the name stands there, and neither is offered', async () => {
  await inSettings(settings({ 'panel.open': opening(anAdmin), 'team.status': anAdmin }))
  assert.deepEqual([nameField(), page.shows('打开哪几块功能'), page.count('team.pages')], [null, false, 0])
  assert.ok(wordsIn(page.root.querySelector('[aria-label=我的名字]')!).endsWith('安'), page.text())
})

// ----- one's computers -----

const box: Computer = { place: 'ssh:box', hostId: 'h2', name: '开发机', online: true }
const rows = () => rowsOf('computers').map(wordsIn)

test('each computer says what it is and whether it is there, with what can be done about it: connect, disconnect, update, and why another has its account', async () => {
  const all: Computer[] = [
    thisComputer, { ...box, outdated: true }, { place: 'ssh:gone', hostId: 'h3', name: '关掉工作区的', online: false, seenAt: NOW - 3 * 3_600_000 },
    { place: 'wsl:Ubuntu', hostId: null, name: '没连过的', online: false }, { place: 'ssh:shared', hostId: 'h5', name: '共用的', online: false, usedBy: '博' },
    { place: 'other:h6', hostId: 'h6', name: '家里的电脑', online: true }
  ]
  await inSettings(asMember({ 'computers.list': all }))
  assert.deepEqual(rows(), [
    '笔记本 你现在用的这台 这台 在线',
    '开发机 通过 SSH 连的开发机 这台电脑上的程序是旧版 更新 在线',
    '关掉工作区的 通过 SSH 连的开发机 · 最后在线 3 小时前 不在线 连接',
    '没连过的 这台电脑里的 WSL 不在线 连接',
    '共用的 通过 SSH 连的开发机 这台电脑上的系统账号现在由 博 使用，你原来的连接已经停了。请换成你自己的系统账号；要用回这个，先请 博 断开。 不在线 连接',
    '家里的电脑 装了 Orca 的电脑 在线'
  ])
  const offered: string[][] = []
  for (const { name } of all) offered.push(await more('computers', name.replace('（这台）', '')))
  assert.deepEqual(offered, [['改名', '复制电脑名'], ['更新', '改名', '复制电脑名', '断开…'], ['连接', '改名', '复制电脑名', '断开…'], ['连接', '复制电脑名'], ['连接', '改名', '复制电脑名', '断开…'], ['改名', '复制电脑名']])
  assert.equal(page.count('computers.allSessions'), 0, 'the settings do not read the sessions of any')
})

/** 断开 in the row of a computer, and in the question that it leads to. */
const disconnect = async () => {
  await choose('computers', '开发机', '断开…')
  await press(dialog()?.querySelector<HTMLElement>('.pri'))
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
  await choose('computers', '开发机', '断开…')
  assert.deepEqual([dialog()?.getAttribute('aria-label'), page.last('sessions.list'), does().disabled], ['断开：开发机', { ownerId: 'ann', limit: 1_000 }, true], 'what stops is read before it can be pressed')
  count.release([mine('a', 'h2', 'team'), mine('b', 'h2', 'people'), mine('c', 'h2', 'private'), mine('d', 'h1', 'team')])
  await page.tick(0)
  assert.ok(said().startsWith('你在那里共享的 2 个会话会停住：不再更新，同事也发不进消息。'), said())
  assert.deepEqual([does().disabled, does().classList.contains('danger')], [false, true])
  await page.click('取消')
  await choose('computers', '开发机', '断开…')
  await page.key('.app', 'Escape')
  assert.deepEqual([Boolean(dialog()), Boolean(drawer()), page.count('computers.disconnect')], [false, true, 0])

  answers['sessions.list'] = fail('unreachable', '连不上服务器')
  await choose('computers', '开发机', '断开…')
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
  assert.ok(isPressable('＋ 添加电脑') && !dialog(), 'everything else can be pressed meanwhile')
  answers['computers.list'] = [thisComputer, { ...box, online: false, hostId: null }]
  going.release(null)
  await page.tick(0)
  assert.ok(page.shows('开发机 已断开。') && rows()[1] === '开发机 通过 SSH 连的开发机 不在线 连接', page.text())

  answers['computers.list'] = [thisComputer, box]
  answers['computers.disconnect'] = fail('unreachable', '连不上服务器')
  await page.post({ what: 'computers' })
  await disconnect()
  assert.deepEqual(alerts(), ['没有断开：连不上服务器'])
  await page.click('退出团队…')
  await page.click('取消')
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
  assert.deepEqual(rows().slice(1), ['开发机 通过 SSH 连的开发机 在那台电脑上开一个终端 · 下载小程序，启动它 · 让它连上团队服务器 不在线 正在连接…', '第二台 通过 SSH 连的开发机 不在线 连接'])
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
  assert.ok(page.shows('「开发机」已连接。') && rows()[1] === '开发机 通过 SSH 连的开发机 在线', page.text())
})

test('a computer whose program is old says so and is updated by connecting it again; it works as it is, too', async () => {
  const { answers, end } = working({ 'computers.list': [thisComputer, { ...box, outdated: true }] })
  await inSettings(answers)
  assert.ok(rows()[1].startsWith('开发机 通过 SSH 连的开发机 这台电脑上的程序是旧版'))
  await page.click('更新')
  assert.deepEqual(page.last('jobs.start'), { kind: 'connect', title: '开发机', place: 'ssh:box' })
  assert.ok(rows()[1].includes(' 正在更新… 在那台电脑上开一个终端'), rows()[1])
  answers['computers.list'] = [thisComputer, box]
  end({})
  await page.post({ what: 'jobs' })
  assert.equal(rows()[1], '开发机 通过 SSH 连的开发机 在线')
})

test('who joined without connecting this computer connects it here later', async () => {
  const { answers } = working({ 'computers.list': [{ ...thisComputer, hostId: null, online: false }] })
  answers['panel.open'] = opening({ ...joined, connects: false })
  await inSettings(answers)
  assert.ok(rows()[0].startsWith('笔记本 你现在用的这台 加入时选了先不连。') && rows()[0].endsWith('不在线 连接'), rows()[0])
  await page.click('连接')
  assert.deepEqual(page.last('jobs.start'), { kind: 'connect', title: '笔记本（这台）', place: 'local' })
  // One that is to be connected and is not yet has nothing to press: the plugin goes on trying by itself.
  await again(asMember({ 'computers.list': [{ ...thisComputer, online: false }] }))
  assert.equal(rows()[0], '笔记本 你现在用的这台 正在连接团队服务器。 这台 不在线')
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
  assert.deepEqual(shown(), [`这一串等于你本人，别发给别人。在那台电脑上打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。要填名字就填你原来的，会沿用它。${ending('登录码')}`])
  assert.ok(page.shows('登录码：在你的另一台电脑上用') && page.shows('请同事进来别用这一串，用“邀请同事”。') && page.shows('登录码只能用一次，7 天内有效') && !page.shows('邀请码只能用一次'), page.text())
  assert.equal(copied.text, null, 'nothing is copied before it is asked for')
  await page.click('复制')
  assert.equal(copied.text, shown()[0])
  assert.ok(page.shows('已复制'))

  await page.click('邀请同事')
  assert.deepEqual(page.last('team.invite'), { self: false })
  assert.ok(shown()[1].includes('两步：') && shown()[1].includes('填上你的名字，点“加入”：\n服务器地址：https://team.example.com  邀请码：ABCD-1234\n'), shown()[1])
  assert.ok(page.shows('邀请码：把这段发给同事') && page.shows('邀请码只能用一次，7 天内有效') && page.find('再生成一个邀请码'))

  await choose('members', '博', '重新登录码')
  assert.deepEqual(page.last('team.relogin'), { userId: 'bob' })
  const about = rowsOf('members')[1]
  const forBob = about.querySelector('.code')!.textContent
  assert.equal(forBob, `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。要填名字就填你原来的，会沿用它。用了之后，原来的登录全部失效，SSH 和 WSL 的电脑要重新连接。${ending('重新登录码')}`)
  assert.ok(wordsIn(about).includes('重新登录码：把这段发给这位同事') && wordsIn(about).includes('重新登录码只能用一次，1 小时内有效'), wordsIn(about))
  await press(about.querySelector<HTMLElement>('.code + .row button'))
  assert.equal(copied.text, forBob)
})

// Against: what was copied for another computer of one's own was an address and nothing else, as the invitation for a colleague is.
test('81 号：what is copied for another computer of one’s own says that it is oneself, also where it is an address; the field on that computer takes all of it', async () => {
  await inSettings(settings({ 'team.invite': { ...code, hasPage: true } }))
  const copied = clipboard()
  await page.click('＋ 添加电脑')
  await page.click('那台也装了 Orca')
  await page.click('复制')
  assert.equal(copied.text, '这一串等于你本人，别发给别人。在那台电脑上打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”：\nhttps://team.example.com/join#ABCD-1234')
  for (const pasted of [copied.text!, copied.text!.replace('\n', '')]) assert.deepEqual(invitationIn(pasted), { server: 'https://team.example.com', code: 'ABCD-1234' })
})

test('80 号：an invitation is copied as it is, or with all that a newcomer has to do: what to install, from where, where it is pasted and what to fill in', async () => {
  // Guards: the owner looked at the page where one joins on a second computer on 12-24, and asked what others need to get in.
  const at = 'https://git.example.com/acme/team-sessions#v0.2.0-beta.5'
  const answers = settings({ 'team.invite': { ...code, hasPage: true, installFrom: { at, isLink: false } } })
  await inSettings(answers)
  const copied = clipboard()
  await page.click('邀请同事')
  assert.equal(page.shows('这一串等于你本人'), false, 'that is said of the one for one’s own computers alone')
  await page.click('复制这一串')
  // Those who had never seen it (12-25) asked what it gets to read, and trusted who had written to them rather than a page. Told beforehand
  // of 未验证 and 完全访问权限, which Orca writes, they stopped sooner: so that is not said.
  const WHAT_IT_READS = '它要读这台电脑上的会话，才能列给你自己看；你不点共享，同事看不到，服务器上也不存。'
  assert.equal(copied.text, `我们团队在用的插件，账号 acme 是做插件的人的，我也装了。\n${WHAT_IT_READS}\n点开这个链接，照两步做，就加入团队会话了。打不开的话，把它整个贴进 Orca 右侧的“团队会话”：\nhttps://team.example.com/join#ABCD-1234`)
  for (const pasted of [copied.text!, copied.text!.replaceAll('\n', '')]) assert.deepEqual(invitationIn(pasted), { server: 'https://team.example.com', code: 'ABCD-1234' })
  await page.click('复制整段话')
  const words = copied.text!
  assert.ok(words.startsWith(`我们团队在用的插件，我也装了。叫“团队会话”，在 Orca 里看同事和 AI 的会话，一起操作。\n${WHAT_IT_READS}\n\n两步：\n`), words)
  assert.equal(words.split('做这个插件的人').length, 2, 'whose account it is, is said once')
  assert.ok(words.includes(`选“从 Git URL…”，贴上下面这个地址，点“继续”，再点“安装”：\n${at}\nOrca 会问你信不信任 acme：这是做这个插件的人的账号。和上面地址里的名字一样，就点“安装”。它还会写“Orca 尚未检查此仓库”，凡是贴地址装的插件都这样写。最后一定要点“启用插件”。\n`) && words.includes('点 Orca 左边的“工作区”，打开任意一个') && words.includes('贴进第一格，填上你的名字，点“加入”：\nhttps://team.example.com/join#ABCD-1234\n'), words)
  // Whoever pastes all of it has the invitation all the same.
  assert.deepEqual(invitationIn(words), { server: 'https://team.example.com', code: 'ABCD-1234' })

  answers['team.invite'] = { ...code, hasPage: true, installFrom: { at: 'orca://plugins/acme', isLink: true } }
  await page.click('再生成一个邀请码')
  await page.click('复制这一串')
  assert.ok(copied.text!.startsWith('我们团队在用的插件，我也装了。\n'), 'no account is in that address')
  await page.click('复制整段话')
  assert.ok(copied.text!.includes('再点开这个链接，照 Orca 问的装好') && copied.text!.includes('orca://plugins/acme'), copied.text!)
  assert.deepEqual(invitationIn(copied.text!), { server: 'https://team.example.com', code: 'ABCD-1234' })
})

test('80 号：while the page of invitations is turned off, what is there to be passed on says how to install the plugin as well, and there is no shorter one', async () => {
  const at = 'https://git.example.com/acme/team-sessions#v0.2.0-beta.5'
  await inSettings(settings({ 'team.invite': { ...code, hasPage: false, installFrom: { at, isLink: false } } }))
  const copied = clipboard()
  await page.click('邀请同事')
  assert.ok(!page.find('复制这一串') && !page.find('复制整段话'), page.text())
  await page.click('复制')
  const words = copied.text!
  assert.equal(words, page.root.querySelector('.code')!.textContent)
  assert.ok(words.includes(`贴上下面这个地址，点“继续”，再点“安装”：\n${at}\nOrca 会问你信不信任 acme：`) && !words.includes('/join#'), words)
  assert.deepEqual(invitationIn(words), { server: 'https://team.example.com', code: 'ABCD-1234' })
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
  assert.ok(page.shows('在这台电脑上退出团队？') && page.shows('再进来要向管理员要“重新登录码”。') && page.shows('连接过的其他电脑会继续上传，要停就先在“我的电脑”里点“断开”。'), page.text())
  assert.equal(page.shows('你是管理员'), false)
  assert.equal(page.count('team.leave'), 0, 'nothing is done before it is confirmed')
  await page.click('取消')
  assert.ok(page.find('退出团队…') && !page.shows('在这台电脑上退出团队？'))

  await page.click('退出团队…')
  await page.click('退出')
  assert.deepEqual(alerts(), ['没有做成：没能写入登录文件'])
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

// ----- which pages there are -----

test('a page is turned off for everybody by its switch, and on again; why it was not stays at that switch', async () => {
  const going = held<unknown>()
  const answers = settings({ 'team.turnPage': () => going.answer })
  await inSettings(answers)
  const switches = () => [...page.root.querySelectorAll<HTMLButtonElement>('[aria-label=打开哪几块功能] [role=switch]')].map((one) => [one.getAttribute('aria-label'), one.getAttribute('aria-checked')])
  assert.deepEqual(switches(), [['飞书', 'true'], ['知识', 'true'], ['技能', 'false']])
  await press(page.root.querySelector<HTMLElement>('[role=switch][aria-label=知识]'))
  assert.deepEqual([page.last('team.turnPage'), switches()[1][1]], [{ name: 'knowledge', isOn: false }, 'true'], 'not before the server has said so')
  going.release(null)
  await page.tick(0)
  assert.equal(switches()[1][1], 'false')
  answers['team.turnPage'] = fail('unreachable', '连不上服务器')
  await press(page.root.querySelector<HTMLElement>('[role=switch][aria-label=技能]'))
  assert.deepEqual([alerts(), switches()[2][1]], [['没有打开：连不上服务器'], 'false'])
})

// ----- members -----

const listed = () => rowsOf('members').map(wordsIn)

test('the members are listed, with who is an administrator and who has left; whoever points at one reads whether they are there, and not how many sessions they have, as an administrator may open some of them at most', async () => {
  await inSettings(settings())
  assert.deepEqual(listed(), ['安 安（你） 管理员', '博 博', '陈 陈', '丁 丁 已离开'])
  assert.deepEqual(rowsOf('members').map((row) => row.title), ['管理员 · 在线', '在线', '不在线', '已离开'])
  await again(settings({ 'team.members': [members[0], member(bob, { online: true }), member(cat, { online: false, connected: 0 })] }))
  // Guards: function review of 12-24, 待办和加入 17: whoever only reads along was not there, for good.
  assert.deepEqual(rowsOf('members').slice(1).map((row) => row.title), ['在线，没连电脑', '不在线'])
})

test('86 号：before a member is removed it is said how much of theirs is deleted with them, and of nothing what it is called; the button waits until that is known', async () => {
  const [going, counted] = [held<null>(), held<GoesWith>()]
  const answers = settings({ 'team.removeMember': () => going.answer, 'team.goesWith': () => counted.answer, 'team.members': [members[0], member(bob, { connected: 1, sessions: 3 }), members[2], members[3]] })
  await inSettings(answers)
  await page.click('＋ 添加电脑')
  await page.click('那台也装了 Orca')
  await page.click('邀请同事')
  assert.deepEqual(await more('members', '博'), ['重新登录码', '设为管理员…', '移除…'])
  await choose('members', '博', '移除…')
  const confirm = () => dialog()!.querySelector<HTMLButtonElement>('.df .btn.pri')!
  assert.equal(dialog()!.getAttribute('aria-label'), '把 博 移出团队？')
  assert.deepEqual([confirm().disabled, wordsIn(dialog()!).includes('正在看会一起删掉什么…'), page.last('team.goesWith')], [true, true, { userId: 'bob' }])
  counted.release({ sessions: 3, bots: 1 })
  await page.tick(0)
  assert.ok(wordsIn(dialog()!).includes('博 不能再登录。他共享的 3 个会话、1 个机器人会一起删掉，找不回来。他自己电脑上的会话不受影响。飞书里的应用还在，要停得去飞书后台。'), wordsIn(dialog()!))
  assert.ok(!dialog()!.querySelector('[role=checkbox]') && !wordsIn(dialog()!).includes('正在看'), wordsIn(dialog()!))
  assert.deepEqual([confirm().textContent?.trim(), confirm().disabled, confirm().classList.contains('danger'), page.count('team.removeMember')], ['移除', false, true, 0])
  await press(confirm())
  assert.deepEqual([confirm().textContent?.trim(), confirm().disabled], ['正在移除…', true])
  answers['team.members'] = [members[0], members[2], member(bob, { leftAt: 5, sessions: 3 }), members[3]]
  going.release(null)
  await page.tick(0)
  assert.deepEqual(page.last('team.removeMember'), { userId: 'bob', goes: { sessions: 3, bots: 1 }, keepsInvitations: false, keepsWayIn: false })
  assert.ok(dialog() === null && page.shows('博 已不能登录。'), page.text())
  assert.deepEqual(listed().slice(1, 3), ['陈 陈', '博 博 已离开'])
  assert.deepEqual([...page.root.querySelectorAll('.code')].length, 1, 'the code for a colleague is void now, as this server knows of no invitations; the one for one’s own computer is not')
  assert.ok(page.find('邀请同事'))
})

test('somebody who left is let back with a code, which stands in their row', async () => {
  await inSettings(settings())
  assert.deepEqual(await more('members', '丁'), ['让他回来'])
  await choose('members', '丁', '让他回来')
  assert.deepEqual(page.last('team.relogin'), { userId: 'dan' })
  const row = rowsOf('members')[3]
  assert.ok(row.querySelector('.code')!.textContent!.startsWith('打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”，就用原来的身份回到团队。以前共享的会话已经从服务器删掉，要给同事看，自己再共享一次。'))
  assert.ok(wordsIn(row).includes('邀请码：把这段发给这位同事') && wordsIn(row).includes('邀请码只能用一次，1 小时内有效'), wordsIn(row))
})

test('a code for a member that could not be made says why in their row', async () => {
  await inSettings(settings({ 'team.relogin': fail('unreachable', '连不上服务器') }))
  await choose('members', '陈', '重新登录码')
  assert.deepEqual([alerts(), wordsIn(rowsOf('members')[2]).includes('没有生成：连不上服务器')], [['没有生成：连不上服务器'], true])
})

test('86 号：of a member it is said what they have, and nothing of what they have not', async () => {
  let goes: unknown
  await inSettings(settings({ 'team.goesWith': () => goes }))
  const saysOf = async (now: unknown) => {
    goes = now
    await choose('members', '博', '移除…')
    const words = dialog()!.querySelector('.anywhere')!.textContent!.trim()
    assert.equal(dialog()!.querySelector<HTMLButtonElement>('.df .btn.pri')!.disabled, false)
    await page.click('取消')
    return words
  }
  assert.equal(await saysOf({ sessions: 0, bots: 0 }), '博 不能再登录。')
  assert.equal(await saysOf({ sessions: 2, bots: 0 }), '博 不能再登录。他共享的 2 个会话会一起删掉，找不回来。他自己电脑上的会话不受影响。')
  assert.equal(await saysOf({ sessions: 0, bots: 2 }), '博 不能再登录。他的 2 个机器人会一起删掉，找不回来。飞书里的应用还在，要停得去飞书后台。')
  assert.equal(await saysOf({ sessions: 0, bots: 0, hasSubs: true }), '博 不能再登录。他订的迭代通知也一起停掉、删掉。')
  assert.equal(await saysOf({ sessions: 0, bots: 0, stillActs: true }), '博 不能再登录。群里能叫机器人动手的，请到飞书里把他移出群。')
  assert.equal(await saysOf({}), '博 不能再登录。', 'a server from before deletes nothing')
})

test('86 号：nobody is removed before it is read what goes with them: where that cannot be seen, it says why and is looked at again; where it is another number by then, the new one stands there', async () => {
  const answers = settings({ 'team.goesWith': fail('unreachable', '连不上服务器'), 'team.removeMember': fail('refused', '会一起删掉的刚刚变了。上面是现在的数，看一眼再点') })
  await inSettings(answers)
  await choose('members', '博', '移除…')
  const [button, words] = [() => dialog()!.querySelector<HTMLButtonElement>('.df .btn.pri')!, () => wordsIn(dialog()!)]
  assert.deepEqual([button().textContent!.trim(), button().classList.contains('danger'), alerts()], ['再看一次', false, ['没能看到会一起删掉什么，先不能移除：连不上服务器']])
  answers['team.goesWith'] = { sessions: 1, bots: 0 }
  await press(button())
  assert.deepEqual([button().textContent!.trim(), page.count('team.removeMember'), words().includes('他共享的 1 个会话会一起删掉')], ['移除', 0, true])
  answers['team.goesWith'] = { sessions: 2, bots: 0 }
  await press(button())
  assert.deepEqual([alerts(), words().includes('他共享的 2 个会话会一起删掉'), button().disabled], [['没有做成：会一起删掉的刚刚变了。上面是现在的数，看一眼再点'], true, false])
  answers['team.removeMember'] = null
  await press(button())
  assert.deepEqual([dialog(), (page.last('team.removeMember') as { goes: GoesWith }).goes], [null, { sessions: 2, bots: 0 }])
})

test('a member is made an administrator, and one who is already is offered to be none any more', async () => {
  const answers = settings({ 'team.promote': null })
  await inSettings(answers)
  await choose('members', '陈', '设为管理员…')
  assert.ok(wordsIn(dialog()!).includes('管理员能邀请和移除成员、开关功能、看操作记录。以后可以随时取消。'), wordsIn(dialog()!))
  answers['team.members'] = [members[0], members[1], member(cat, { isAdmin: true }), members[3]]
  await press(dialog()!.querySelector<HTMLElement>('.df .btn.pri'))
  assert.deepEqual(page.last('team.promote'), { userId: 'cat' })
  assert.ok(dialog() === null && page.shows('陈 现在是管理员。') && listed()[2] === '陈 陈 管理员', page.text())
  assert.deepEqual(await more('members', '陈'), ['重新登录码', '取消管理员…', '移除…'])
})

test('an administrator is made a member like the others after a question, which says what of theirs goes on', async () => {
  const answers = settings({ 'team.demote': null, 'team.members': [members[0], member(bob, { isAdmin: true }), members[2]], 'team.invitations': [invitation({ by: bob })] })
  await inSettings(answers)
  await choose('members', '博', '取消管理员…')
  assert.equal(dialog()!.getAttribute('aria-label'), '取消 博 的管理员身份？')
  assert.ok(wordsIn(dialog()!).includes('博 不能再邀请和移除成员、开关功能、看操作记录，马上生效。他的会话不受影响。他发出去的 1 个邀请码还能用，不要的，在“还能用的邀请”里作废。'), wordsIn(dialog()!))
  answers['team.members'] = [members[0], member(bob), members[2]]
  await press(dialog()!.querySelector<HTMLElement>('.df .btn.pri'))
  assert.deepEqual([page.last('team.demote'), dialog(), page.shows('博 不再是管理员。'), listed()[1]], [{ userId: 'bob' }, null, true, '博 博'])
})

test('about oneself there is only that; the only administrator reads why it cannot be, and has nothing to press for it', async () => {
  const answers = settings({ 'team.demote': null })
  await inSettings(answers)
  assert.deepEqual(await more('members', '安'), ['取消管理员…'])
  await choose('members', '安', '取消管理员…')
  assert.ok(wordsIn(dialog()!).includes('你是唯一的管理员，取消以后没有人能邀请同事、管成员。先把另一位同事设为管理员。') && !dialog()!.querySelector('.btn.pri'), wordsIn(dialog()!))
  await page.click('知道了')
  assert.equal(dialog(), null)

  await again({ ...answers, 'team.members': [members[0], member(bob, { isAdmin: true })] })
  await choose('members', '安', '取消管理员…')
  assert.ok(wordsIn(dialog()!).includes('你不能再邀请和移除成员、开关功能、看操作记录，马上生效。你的会话不受影响。以后要再当，得由别的管理员来设。'), wordsIn(dialog()!))
  const before = page.count('team.members')
  await press(dialog()!.querySelector<HTMLElement>('.df .btn.pri'))
  assert.deepEqual([page.last('team.demote'), dialog(), page.shows('你不再是管理员。'), page.root.querySelector('#settings-members'), page.shows('打开哪几块功能')], [{ userId: 'ann' }, null, true, null, false])
  assert.equal(page.count('team.members'), before, 'what only administrators read is not asked for any more')
})

test('who is no administrator any more while the settings are open has nothing of the team’s there from then on, also where something was being asked', async () => {
  const answers = settings()
  await inSettings(answers)
  await choose('members', '博', '移除…')
  answers['team.status'] = joined
  await page.post({ what: 'status' })
  await page.tick(0)
  assert.deepEqual([dialog(), page.root.querySelector('#settings-members'), page.shows('操作记录'), Boolean(drawer())], [null, null, false, true])
})

// ----- invitations -----

const invitation = (about: Partial<Invitation> = {}): Invitation => ({ id: 'i1', by: ann, at: NOW - 3_600_000, until: NOW + 6.5 * 86_400_000, joined: [], ...about })
const invited = () => [...page.root.querySelectorAll<HTMLElement>('[aria-label=还能用的邀请] .u-held')].map(wordsIn)

test('one string is for all who are to come: beside it stands who came in by which, and for how long each is good; 作废 ends one, and takes its string away', async () => {
  const answers = settings({ 'team.invite': { ...code, id: 'i2' }, 'team.invitations': [invitation({ joined: [bob, cat] })], 'team.callOff': null })
  await inSettings(answers)
  assert.deepEqual(invited(), ['你 1 小时前 发的，还能用 7 天 进来了 2 人：博、陈 作废'])
  answers['team.invitations'] = [invitation({ id: 'i2', at: NOW, until: NOW + 7 * 86_400_000 }), invitation({ by: bob, until: NOW + 90 * 60_000 })]
  await page.click('邀请同事')
  assert.deepEqual(invited(), ['你 刚刚 发的，还能用 7 天 还没有人用 作废', '博 1 小时前 发的，还能用 2 小时 还没有人用 作废'])
  assert.ok(page.shows('邀请码 7 天内有效，几个人都用这一串就行；谁拿到都能进，别发到外面。不想再让人进来，在下面点“作废”。') && !page.shows('只能用一次'), page.text())
  await press(page.root.querySelector<HTMLElement>('[aria-label=还能用的邀请] .btn'))
  assert.deepEqual([page.last('team.callOff'), invited().length, page.root.querySelector('#settings-members .code'), page.shows('作废了，拿着那一串的人进不来了。')], [{ id: 'i2' }, 1, null, true])
  answers['team.callOff'] = fail('unreachable', '连不上服务器')
  await press(page.root.querySelector<HTMLElement>('[aria-label=还能用的邀请] .btn'))
  assert.deepEqual([alerts(), invited().length], [['没有作废：连不上服务器'], 1])
})

test('a string that another administrator has called off meanwhile does not stay to be passed on', async () => {
  const answers = settings({ 'team.invite': { ...code, id: 'i1' }, 'team.invitations': [invitation()] })
  await inSettings(answers)
  await page.click('邀请同事')
  assert.ok(page.root.querySelector('#settings-members .code'))
  answers['team.invitations'] = fail('unreachable', '连不上服务器')
  await page.post({ what: 'sessions', mine: false })
  await page.tick(3_000)
  assert.ok(page.root.querySelector('#settings-members .code'), 'not because the list could not be read')
  answers['team.invitations'] = []
  await page.post({ what: 'sessions', mine: false })
  await page.tick(3_000)
  assert.equal(page.root.querySelector('#settings-members .code'), null)
})

test('before somebody is removed it is asked about what they sent out, and about what they came in by, as they could come back by it; both go unless it is said otherwise', async () => {
  const answers = settings({ 'team.removeMember': null, 'team.members': [members[0], member(bob, { isAdmin: true }), members[2]], 'team.invitations': [invitation({ by: bob }), invitation({ id: 'i2', by: bob }), invitation({ id: 'i3', joined: [bob] })] })
  await inSettings(answers)
  await choose('members', '博', '移除…')
  const ticks = () => [...dialog()!.querySelectorAll<HTMLElement>('[role=checkbox]')]
  assert.deepEqual(ticks().map((one) => [one.getAttribute('aria-checked'), wordsIn(one)]), [
    ['true', '作废你发的那个邀请码，他就是用它进来的 不作废，他拿着那一串能换个名字再进来。作废以后，还没进来的人要重新要一个。'],
    ['true', '作废他发出去的 2 个邀请码 不作废，拿着它们的人还能进团队。']
  ])
  await press(ticks()[1])
  assert.deepEqual(ticks().map((one) => one.getAttribute('aria-checked')), ['true', 'false'], 'each by itself')
  await press(dialog()!.querySelector<HTMLElement>('.df .btn.pri'))
  assert.deepEqual(page.last('team.removeMember'), { userId: 'bob', goes: { sessions: 0, bots: 0 }, keepsInvitations: true, keepsWayIn: false })

  await again({ ...answers, 'team.invitations': [invitation({ by: cat, joined: [bob, dan] })] })
  await choose('members', '博', '移除…')
  assert.ok(ticks().length === 1 && wordsIn(ticks()[0]).startsWith('作废 陈 发的那个邀请码，他就是用它进来的'), wordsIn(dialog()!))
  await press(ticks()[0])
  await press(dialog()!.querySelector<HTMLElement>('.df .btn.pri'))
  assert.deepEqual(page.last('team.removeMember'), { userId: 'bob', goes: { sessions: 0, bots: 0 }, keepsInvitations: false, keepsWayIn: true })
})

test('what could not be done about a member is said where it is asked, and nothing else is held up meanwhile', async () => {
  const going = held<unknown>()
  await inSettings(settings({ 'team.promote': () => going.answer }))
  await choose('members', '陈', '设为管理员…')
  await press(dialog()!.querySelector<HTMLElement>('.df .btn.pri'))
  assert.equal(dialog()!.querySelector('.df .btn.pri')!.textContent?.trim(), '正在设置…')
  await page.click('关掉，后台接着做')
  await page.click('邀请同事')
  assert.ok(page.root.querySelector('.code'), 'something else was done meanwhile')
  await choose('members', '陈', '设为管理员…')
  going.release(fail('refused', '只有管理员可以这样做'))
  await page.tick(0)
  assert.deepEqual(alerts(), ['没有做成：只有管理员可以这样做'])
})

test('Escape closes the dialog about a member first, then the settings', async () => {
  await inSettings(settings())
  await choose('members', '博', '移除…')
  await page.key('.app', 'Escape')
  assert.deepEqual([dialog(), page.panel.store.get().inSettings], [null, true])
  await page.key('.app', 'Escape')
  assert.equal(page.panel.store.get().inSettings, false)
})

// ----- the ways in -----

/** Notes what was brought into sight. */
function scrolled(): string[] {
  const seen: string[] = []
  const Element = (page.root.ownerDocument.defaultView as unknown as { HTMLElement: typeof HTMLElement }).HTMLElement
  Element.prototype.scrollIntoView = function scrollIntoView(this: HTMLElement) { seen.push(this.id || wordsIn(this)) }
  return seen
}

// Guards: 12-24, a string that makes whoever has it oneself was given to somebody else; it has to be read before it is copied.
test('81 号：the string for another computer stands under the button that was pressed, in sight and with whose it is', async () => {
  await inSettings(settings())
  const seen = scrolled()
  const button = () => page.root.querySelector<HTMLElement>('#settings-computers .btn[aria-expanded]')!
  await press(button())
  const card = button().nextElementSibling as HTMLElement
  assert.deepEqual([button().getAttribute('aria-expanded'), seen.splice(0).map((one) => one.slice(0, 4))], ['true', ['哪一种？']])
  await press([...card.querySelectorAll<HTMLElement>('[role=radio]')].find((one) => wordsIn(one).startsWith('那台也装了 Orca')))
  const [string, ...more] = seen
  assert.ok(string.includes('这一串等于你本人，别发给别人。') && string.includes('ABCD-1234') && more.length === 0, seen.join('\n'))
  assert.ok(page.root.querySelectorAll('.code').length === 1 && card.querySelector('.code'))
})

test('the string for a colleague comes into sight as well; opening the settings again moves nothing', async () => {
  await inSettings(settings())
  const seen = scrolled()
  await page.click('邀请同事')
  assert.ok(seen.length === 1 && seen[0].startsWith('邀请码：把这段发给同事'), seen.join('\n'))
  await page.click('关闭')
  await page.click('设置和成员')
  assert.ok(seen.length === 1 && page.root.querySelector('#settings-members .code'), seen.join('\n'))
})

test('who is alone in the team gets from the first thing to do straight to a code to pass on', async () => {
  page = await open({ answers: settings({ 'panel.open': opening(admin, teamView({ people: [colleague(ann)], sessions: [] })), 'sessions.list': [], 'team.members': [members[0]] }) })
  const seen = scrolled()
  await page.click('邀请')
  assert.deepEqual([page.panel.store.get().inSettings, page.last('team.invite')], [true, { self: false }])
  assert.ok(page.root.querySelector('.code')?.textContent?.includes('邀请码：ABCD-1234') && page.shows('把这段发给同事'), page.text())
  assert.ok(seen.includes('settings-members'), 'the members are in sight')
})

// ----- the log -----

test('what administrators did last is at the end of the settings: the newest few, then all fifty; a member has none of it, and does not ask for what only administrators get', async () => {
  const log: LogEntry[] = Array.from({ length: 50 }, (_, nth) => ({ at: NOW - nth * 3_600_000, name: '安', text: ` 把 第 ${nth + 1} 位 设为管理员` }))
  await inSettings(settings({ 'team.log': log }))
  const lines = () => [...page.root.querySelectorAll('.logline')].map(wordsIn)
  assert.deepEqual([lines().length, lines()[0], lines()[2]], [6, '安 把 第 1 位 设为管理员 刚刚', '安 把 第 3 位 设为管理员 2 小时前'])
  await page.click('再看 44 条')
  assert.deepEqual([lines().length, lines()[49]], [50, '安 把 第 50 位 设为管理员 2 天前'])
  assert.ok(page.shows('只列出最近 50 条。'))

  await again(settings({ 'team.log': [] }))
  assert.ok(page.shows('还没有。邀请、移除、设管理员'))

  await again(asMember({ 'team.log': log }))
  assert.deepEqual([lines(), page.shows('操作记录'), page.shows('邀请同事'), page.count('team.log'), page.count('team.members')], [[], false, false, 0, 0])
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
  const long = ` 让每晚整理用${'一个很长的模型名字、'.repeat(4)}先试一晚`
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
    ['computers.list', '你的电脑', ['博', '还没有。邀请', '[aria-label=打开哪几块功能]']], ['team.members', '成员', ['笔记本', '还没有。邀请', '[aria-label=打开哪几块功能]']],
    ['team.pages', '哪几块功能开着', ['笔记本', '博', '还没有。邀请']], ['team.invitations', '还能用的邀请', ['笔记本', '博', '还没有。邀请']], ['team.log', '操作记录', ['笔记本', '博', '[aria-label=打开哪几块功能]']]
  ] as const) {
    const answers = settings({ [name]: broken })
    await (name === 'computers.list' ? inSettings : again)(answers)
    assert.deepEqual(alerts(), [`没读到${what}：服务器内部出错了 重试`], name)
    for (const one of there) assert.ok(one.startsWith('[') ? page.root.querySelector(one) : page.shows(one), `${name}: ${one} is there`)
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
  assert.ok(page.shows('正在读取……') && page.shows('你现在用的这台') && page.root.querySelector('[role=switch]'), page.text())
  first.release(members)
  await page.tick(0)
  assert.ok(!page.shows('正在读取') && listed().length === 4)
  answers['team.members'] = fail('unreachable', '连不上服务器')
  await page.post({ what: 'sessions', mine: false })
  assert.ok(listed().length === 4 && page.find('成员没更新到，点这里重试'), page.text())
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
  assert.ok(listed().length === 4 && page.root.querySelector('[role=switch]') && page.shows('还没有。邀请') && page.shows('设置和成员'), page.text())
})

test('once the server is back, what the settings could not read while it was away is read without a press', async () => {
  let isAway = true
  const away = fail('unreachable', '连不上服务器')
  const answers = settings({
    'panel.open': () => opening({ ...admin, online: !isAway }), 'team.status': () => ({ ...admin, online: !isAway }),
    'team.members': () => (isAway ? away : members), 'team.pages': () => (isAway ? away : pages)
  })
  await inSettings(answers)
  assert.equal(alerts().length, 2)
  isAway = false
  await page.post({ what: 'status' })
  await page.tick(0)
  assert.ok(alerts().length === 0 && listed().length === 4, page.text())
})

test('while sessions go on changing what they are at, an administrator’s settings are read anew at once and then once in three seconds; a press is asked for at once', async () => {
  await inSettings(settings())
  const reads = () => ['computers.list', 'team.members', 'team.invitations', 'team.pages', 'team.log'].map((name) => page.count(name))
  const [before, asked] = [reads(), page.asked.length]
  // As the worker tells of it while agents start, wait for their owners and stop: every 300 ms, for ten seconds.
  for (let turn = 0; turn < 33; turn++) {
    await page.post({ what: 'sessions', mine: false })
    await page.tick(300)
  }
  assert.deepEqual(reads().map((count, at) => count - before[at]), [4, 4, 4, 4, 4], 'each block was read at once, and then once in three seconds')
  assert.ok(page.asked.length - asked <= 30, `asked ${page.asked.length - asked} times in ten seconds, of the 120 that Orca allows`)
  await page.click('邀请同事')
  assert.deepEqual([page.refused, page.count('team.invite'), page.shows('ABCD-1234')], [0, 1, true])
})

test('what a colleague is called and what the log says stay text', async () => {
  const hostile = '<img src=x onerror=alert(1)><b>粗</b>'
  await inSettings(settings({ 'team.members': [members[0], member({ id: 'x', name: hostile }, { leftAt: 1, sessions: 1 })], 'team.log': [{ at: NOW, name: hostile, text: hostile }] }))
  await choose('members', hostile, '让他回来')
  assert.equal(page.root.querySelector('img'), null)
  assert.deepEqual([...page.root.querySelectorAll('b')].filter((one) => one.textContent === '粗'), [])
  assert.ok(listed()[1].includes(hostile) && page.shows(`${hostile}${hostile}`), page.text())
})
