/** What stands in each menu, for each kind of thing and person, and what each entry does; without a screen. */
import { assert, test } from 'orca/testing'
import { NO_OUTPUT, type Computer, type Job, type Member, type Session } from '../../protocol'
import type { Acts, App } from '../acts'
import { FIRST_VIEW } from '../logic/own-view'
import { fromOwn, fromServer, type Rec } from '../logic/records'
import { initialState, type State } from '../store'
import { CODEX, NOON, admin, ann, bob, cat, colleague, joined, listed as listedByOrca, own, session, thisComputer } from '../test/kit'
import { menuOf, shortName, withQuote, type About, type Entry } from './entries'
import { LETTERS } from './menu'

const read = <T>(value: T) => ({ value, reading: false, failure: null })
const inMineNow = (...keys: string[]) => read({ keys, agents: ['claude', 'codex'], others: { codex: { kind: 'read' as const, unreadable: 0 } }, orca: { kind: 'listed' as const, more: false } })
const listed = (...keys: string[]) => read({ listed: keys, active: [], isCut: false, searched: '', narrowed: {}, excerpts: {} })

/** A panel that knows this, and what its acts were asked to do. */
function panel(known: Partial<State> = {}, recs: Rec[] = []): { app: App; done: unknown[][] } {
  const done: unknown[][] = []
  const act = (path: string[]): unknown => new Proxy(() => {}, {
    get: (_, name) => act([...path, String(name)]),
    apply: (_, __, asked) => void done.push([path.join('.'), ...asked])
  })
  const keys = recs.map(({ key }) => key)
  const state: State = {
    ...initialState(NOON), status: read(joined), people: [colleague(ann, { isAdmin: false }), colleague(bob, { isAdmin: false, sessions: 3 }), colleague(cat, { isAdmin: true })],
    records: Object.fromEntries(recs.map((rec) => [rec.key, rec])), team: listed(...keys), computers: read([thisComputer]), mine: { local: inMineNow(...keys) }, ...known
  }
  return { app: { state, acts: act([]) as Acts }, done }
}

/** The menu as it is read: its groups, with “（why）” after what cannot be used now and “!” before what takes something away. */
function menu(app: App, about: About, selected = '', link = ''): string[][] | null {
  const shown = menuOf(app, { about, selected, link })
  for (const { label } of shown?.groups.flat() ?? []) assert.ok(LETTERS[label[0]], `“${label}” can be reached by its first letter`)
  return shown && shown.groups.map((group) => group.map(({ label, why, danger }) => `${danger ? '!' : ''}${label}${why ? `（${why}）` : ''}`))
}
const entry = (app: App, about: About, label: string, selected = '', link = ''): Entry => {
  const found = menuOf(app, { about, selected, link })?.groups.flat().find((one) => one.label === label)
  assert.ok(found, `${label} is in the menu`)
  return found
}
/** Does what this entry does. */
const choose = (app: App, about: About, label: string, selected = '', link = '') => {
  const chosen = entry(app, about, label, selected, link)
  assert.ok('act' in chosen, `${label} does something`)
  chosen.act()
}
const copies = (app: App, about: About, label: string, selected = '', link = '') => {
  const chosen = entry(app, about, label, selected, link)
  return 'copies' in chosen ? chosen.copies : null
}

// ----- sessions -----

const inTeam = (key = 's1'): About => ({ kind: 'session', key, where: 'team' })
const inMine = (key = 'ann/own'): About => ({ kind: 'session', key, where: 'mine' })
const onPage = (key = 's1'): About => ({ kind: 'session', key, where: 'page' })
const theirs = (about: Partial<Session> = {}) => fromServer(session(about))
/** 安's own as the server tells of it. */
const annsOnServer = (about: Partial<Session> = {}) => theirs({ id: 'srv', title: '我的会话', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own', composer: { kind: 'own' }, ...about })
const annsOnDisk = (about: Parameters<typeof own>[0] = {}) => fromOwn(own(about), ann)

test('a colleague’s session: copied, and the list narrowed down to its owner or its project; the same for one that can only be read', () => {
  const all = [['复制会话…'], ['只看 博 的会话', '只看 web 这个项目'], ['复制标题']]
  assert.deepEqual(menu(panel({}, [theirs()]).app, inTeam()), all)
  assert.deepEqual(menu(panel({}, [theirs({ canEdit: false, role: 'view', composer: { kind: 'none', why: 'view' } })]).app, inTeam()), all)

  const { app, done } = panel({}, [theirs()])
  for (const label of all.flat().filter((one) => one !== '复制标题')) choose(app, inTeam(), label)
  assert.deepEqual(done, [['openDialog', { kind: 'takeOver', key: 's1' }], ['listOnly', { ownerId: 'bob' }], ['listOnly', { project: 'web' }]])
  assert.equal(copies(app, inTeam(), '复制标题'), '修登录')
})

test('a very long name is cut in an entry, which still says at its end what it does; the list is narrowed down to the whole of it', () => {
  const [owner, project] = ['张小明（外包，测试组，十二月底到期，之后由李工接手）', `web-shop-${'local-device-'.repeat(11)}gateway`]
  const { app, done } = panel({ people: [colleague({ id: 'bob', name: owner })] }, [theirs({ owner, project })])
  const entries = menu(app, inTeam())![1]
  assert.deepEqual(entries, ['只看 张小明（外包，测试组，十二月底到期，之后由李工接… 的会话', `只看 ${project.slice(0, 48)}… 这个项目`])
  for (const label of entries) choose(app, inTeam(), label)
  assert.deepEqual(done, [['listOnly', { ownerId: 'bob' }], ['listOnly', { project }]])
  assert.deepEqual(menu(app, { kind: 'member', id: 'bob' }), [[entries[0]]])
  assert.deepEqual(['名'.repeat(24), 'a'.repeat(48), '👩‍💻 小李'].map(shortName), ['名'.repeat(24), 'a'.repeat(48), '👩‍💻 小李'], 'one that fits stays as it is')
})

test('at the head of its page a session has the same menu as in the list: a press on its row opens it, so no entry does', () => {
  const { app } = panel({ open: 's1' }, [theirs()])
  const rest = [['复制会话…'], ['只看 博 的会话', '只看 web 这个项目'], ['复制标题']]
  assert.deepEqual([menu(app, onPage()), menu(app, inTeam())], [rest, rest])
})

test('one whose content an administrator may not read has its title, and is neither opened nor copied', () => {
  const hidden = theirs({ canOpen: false, canEdit: false })
  assert.deepEqual(menu(panel({ status: read(admin) }, [hidden]).app, inTeam()), [['只看 博 的会话', '只看 web 这个项目'], ['复制标题']])
})

test('what the list is narrowed down to already is left out, and so are who has left the team and a project without a name', () => {
  assert.deepEqual(menu(panel({ narrowing: { ownerId: 'bob' } }, [theirs()]).app, inTeam()), [['复制会话…'], ['只看 web 这个项目'], ['复制标题']])
  assert.deepEqual(menu(panel({ narrowing: { ownerId: 'bob', project: 'web' } }, [theirs()]).app, inTeam()), [['复制会话…'], ['复制标题']])
  assert.deepEqual(menu(panel({}, [theirs({ ownerLeft: true, project: '' })]).app, inTeam()), [['复制会话…'], ['复制标题']])
})

test('one’s own that is shared: how it is shared, and last and apart the way to stop that, which asks first', () => {
  const all = [['共享设置…', '复制会话…'], ['复制标题', '复制会话 ID'], ['!停止共享…']]
  const onDisk = annsOnDisk({ sharedId: 'srv', visibility: 'team', role: 'edit' })
  assert.deepEqual(menu(panel({}, [onDisk]).app, inMine()), all)
  assert.deepEqual(menu(panel({}, [annsOnServer()]).app, inTeam('ann/own')), all, 'the same in the team’s list')
  assert.deepEqual(menu(panel({ open: 'ann/own' }, [annsOnServer()]).app, onPage('ann/own')), [['共享设置…', '复制会话…'], ...all.slice(1)])
  assert.deepEqual(menu(panel({}, [annsOnServer({ state: 'closed', lastState: 'working', disconnected: true, hostId: 'h9' })]).app, inTeam('ann/own')), all, 'and when it is on another computer, which is away')

  const { app, done } = panel({}, [onDisk])
  choose(app, inMine(), '共享设置…')
  choose(app, inMine(), '停止共享…')
  assert.deepEqual(done, [['openDialog', { kind: 'share', key: 'ann/own' }], ['openDialog', { kind: 'share', key: 'ann/own', toStop: true }]])
  assert.equal(copies(app, inMine(), '复制会话 ID'), 'own', 'the name that Claude knows it by, not the server’s')
})

test('one’s own that Orca can open from here is opened there with an entry of its own, before the one that copies it', () => {
  const shut = { here: true, state: 'closed' as const }
  const { app, done } = panel({}, [annsOnServer(shut)])
  assert.deepEqual(menu(app, inTeam('ann/own'))![0], ['在 Orca 里打开', '在终端里打开', '共享设置…', '复制会话…'])
  choose(app, inTeam('ann/own'), '在 Orca 里打开')
  choose(app, inTeam('ann/own'), '在终端里打开')
  assert.deepEqual(done, [['showInOrca', 'ann/own'], ['showInOrca', 'ann/own', 'terminal']])
  assert.equal(menu(panel({ opensIn: 'terminal' }, [annsOnServer(shut)]).app, inTeam('ann/own'))![0][1], '在聊天里打开')
  assert.deepEqual(menu(panel({}, [annsOnDisk(shut)]).app, inMine())![0], ['在 Orca 里打开', '在终端里打开', '共享…', '复制会话…（它在你的另一台电脑上，还没共享；那里的程序或者团队服务器是旧版，不会把它转过来。到那台电脑上复制，或者先共享）'], 'also from before it is shared')
  assert.deepEqual(menu(panel({}, [annsOnDisk({ ...shut, ownId: 'here own' })]).app, inMine())![0], ['在 Orca 里打开', '在终端里打开', '共享…', '复制会话…'], 'on this computer it is read here, too')
  assert.equal(menu(panel({ showing: ['ann/own'] }, [annsOnServer(shut)]).app, inTeam('ann/own'))![0][0], '在 Orca 里打开（正在打开…）')
  assert.deepEqual(menu(panel({}, [annsOnDisk({ here: true })]).app, inMine())![0].slice(0, 2), ['在 Orca 里打开', '共享…'], 'one that is open already')
})

test('one’s own that is not shared can be copied on the computer that it is on, and elsewhere it says why not; one that is only stored can be deleted from the server', () => {
  assert.deepEqual(menu(panel({}, [annsOnDisk()]).app, inMine()), [['共享…', '复制会话…（它在你的另一台电脑上，还没共享；那里的程序或者团队服务器是旧版，不会把它转过来。到那台电脑上复制，或者先共享）'], ['复制标题', '复制会话 ID']])
  assert.deepEqual(menu(panel({}, [annsOnDisk({ ownId: 'here own' })]).app, inMine()), [['共享…', '复制会话…'], ['复制标题', '复制会话 ID']])
  assert.deepEqual(menu(panel({}, [annsOnDisk({ sharedId: 'srv', collected: true })]).app, inMine()), [['共享…', '复制会话…'], ['复制标题', '复制会话 ID'], ['!从服务器删掉…']])
})

test('one of Codex’s has the same menu as one of Claude’s, from before it is shared and after', () => {
  const codexs = { id: 'codex:c1', agent: CODEX, here: true, state: 'closed' as const, composer: { kind: 'none', why: 'agent' } as const }
  const mine = inMine('ann/codex:c1')
  const app = (about: Parameters<typeof own>[0] = {}) => panel({ mine: { local: inMineNow('ann/codex:c1') } }, [annsOnDisk({ ...codexs, ...about })]).app
  assert.deepEqual(menu(app(), mine), [['在 Orca 里打开', '在终端里打开', '共享…', '复制会话…（它在你的另一台电脑上，还没共享；那里的程序或者团队服务器是旧版，不会把它转过来。到那台电脑上复制，或者先共享）'], ['复制标题', '复制会话 ID']])
  assert.deepEqual(menu(app({ sharedId: 'srv', visibility: 'team', role: 'view' }), mine), [['在 Orca 里打开', '在终端里打开', '共享设置…', '复制会话…'], ['复制标题', '复制会话 ID'], ['!停止共享…']])
  assert.equal(copies(app(), mine, '复制会话 ID'), 'c1', 'the name that Codex knows it by')
})

test('while one is on its way to the server, sharing it says so and cannot be asked for again, nor can it stop being shared', () => {
  const job: Job = { id: 'j', about: 'h1/own', work: { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] } }, startedAt: 1, state: 'running' }
  assert.equal(menu(panel({ jobs: [job] }, [annsOnDisk()]).app, inMine())![0][0], '共享…（正在上传…）')
  const again = menu(panel({ jobs: [job] }, [annsOnDisk({ sharedId: 'srv', visibility: 'team' })]).app, inMine())!
  assert.deepEqual([again[0][0], again.at(-1)], ['共享设置…（正在上传…）', ['!停止共享…（正在上传…）']])
})

test('there is no menu any more once the session is gone from where it was asked for, or is not known at all', () => {
  const rec = theirs()
  assert.equal(menu(panel({ team: listed('other') }, [rec]).app, inTeam()), null)
  assert.equal(menu(panel({ mine: { local: inMineNow() } }, [annsOnDisk()]).app, inMine()), null)
  assert.equal(menu(panel({ open: null }, [rec]).app, onPage()), null)
  assert.equal(menu(panel({ team: listed('s1') }).app, inTeam()), null)
  assert.ok(menu(panel({ team: read({ listed: [], active: ['s1'], isCut: false, searched: '', narrowed: {}, excerpts: {} }) }, [rec]).app, inTeam()), 'one that runs is there, however old')
})

test('one that Orca alone lists is opened in Orca, as its button does it; where there is no way to do that, the menu says why. It is neither shared nor copied', () => {
  const codexs = (about: Parameters<typeof listedByOrca>[0] = {}) => fromOwn(listedByOrca(about), ann)
  const rest = ['复制标题', '复制会话 ID']
  const its = inMine('ann/codex:codex')
  const { app, done } = panel({}, [codexs()])
  assert.deepEqual(menu(app, its), [['在 Orca 里打开', '在终端里打开'], rest])
  choose(app, its, '在 Orca 里打开')
  assert.deepEqual(done, [['showInOrca', 'ann/codex:codex']])
  assert.deepEqual([copies(app, its, '复制标题'), copies(app, its, '复制会话 ID')], ['修支付', 'codex'], 'the name that Codex knows it by')
  assert.equal(menu(panel({ showing: ['ann/codex:codex'] }, [codexs()]).app, its)![0][0], '在 Orca 里打开（正在打开…）')

  const cline = panel({}, [codexs({ id: 'x', agent: { kind: 'cline', name: 'Cline' } })]).app
  assert.deepEqual(menu(cline, inMine('ann/cline:x')), [['在 Orca 里打开（Orca 不替插件打开 Cline 的会话。在 Orca 右边栏的“智能体会话历史”里选“全部”，找到它，从那里打开。）'], rest])
  assert.equal(menu(panel({ mine: { local: inMineNow() } }, [codexs()]).app, its), null, 'it is gone from the list')
})

// ----- members -----

const of = (id: string): About => ({ kind: 'member', id })
const member = (person: { id: string; name: string }, about: Partial<Member> = {}): Member => ({ ...person, isAdmin: false, leftAt: null, sessions: 0, working: 0, lastActive: null, connected: 0, kept: 0, keeper: null, ...about })

test('a member: only their sessions, and everybody’s again; for an administrator what 管理 offers too, but not about oneself', () => {
  assert.deepEqual(menu(panel().app, of('bob')), [['只看 博 的会话']])
  assert.deepEqual(menu(panel({ narrowing: { ownerId: 'bob' } }).app, of('bob')), [['看所有人的会话']])
  const { app, done } = panel({ status: read(admin) })
  assert.deepEqual(menu(app, of('bob')), [['只看 博 的会话'], ['重新登录码…', '设为管理员…'], ['!移除…']])
  assert.deepEqual(menu(app, of('cat')), [['只看 陈 的会话'], ['重新登录码…'], ['!移除…']], 'who is an administrator already is not made one')
  assert.deepEqual(menu(app, of('ann')), [['只看 安 的会话']])
  assert.equal(menu(app, of('nobody')), null)

  choose(app, of('bob'), '只看 博 的会话')
  choose(app, of('bob'), '移除…')
  assert.deepEqual(done, [['listOnly', { ownerId: 'bob' }], ['closeDialog'], ['manageMembers'], ['settings.manage', 'bob'], ['settings.choose', { deed: 'remove' }]], 'chosen in the dialog, and no more than that')
})

test('in the settings, where the members are read: who has left can come back and be handed over, and has no sessions to list', () => {
  const dan = { id: 'dan', name: '丁' }
  const members = [member(ann, { isAdmin: true }), member(bob), member(dan, { leftAt: 1, sessions: 4, keeper: '博' })]
  const inSettings = (all: Member[]) => ({ ...initialState(NOON).settings, members: read(all) })
  const { app, done } = panel({ status: read(admin), inSettings: true, settings: inSettings(members) })
  assert.deepEqual(menu(app, of('dan')), [['让他回来…', '重新交接…']])
  choose(app, of('dan'), '重新交接…')
  assert.deepEqual(done, [['settings.manage', 'dan'], ['settings.choose', { deed: 'handOver' }]], 'the settings are open already')
  const older = member(dan, { leftAt: 1, sessions: 4, keeper: undefined })
  assert.equal(menu(panel({ status: read(admin), inSettings: true, settings: inSettings([older]) }).app, of('dan')), null, 'an older server can do nothing about them')
})

// ----- computers and lists -----

test('a computer: what its row offers, its name, and last and apart the way to disconnect it, which asks first', () => {
  const box: Computer = { place: 'ssh:box', hostId: 'h2', name: '开发机', online: true }
  const computers = read([
    thisComputer, { ...box, outdated: true }, { ...box, place: 'ssh:off', online: false }, { ...box, place: 'ssh:new', hostId: null, online: false }, { ...box, place: 'other:h6', hostId: 'h6' }
  ])
  const { app, done } = panel({ computers })
  const row = (place: string): About => ({ kind: 'computer', place })
  const name = ['复制电脑名']
  assert.deepEqual(['local', 'ssh:box', 'ssh:off', 'ssh:new', 'other:h6', 'ssh:gone'].map((place) => menu(app, row(place))), [[name], [['更新'], name, ['!断开…']], [['连接'], name, ['!断开…']], [['连接'], name], [name], null])
  choose(app, row('ssh:box'), '更新')
  choose(app, row('ssh:box'), '断开…')
  assert.deepEqual(done, [['begin', { kind: 'connect', title: '开发机', place: 'ssh:box' }], ['openDialog', { kind: 'disconnect', place: 'ssh:box' }]])
  const going: Job = { id: 'j', about: 'ssh:new', work: { kind: 'connect', title: '开发机', place: 'ssh:new' }, startedAt: 1, state: 'running' }
  assert.deepEqual(menu(panel({ computers, jobs: [going] }).app, row('ssh:new')), [['连接（正在连接…）'], name])
  const settings = { ...initialState(NOON).settings, doing: ['disconnect ssh:box'] }
  assert.deepEqual(menu(panel({ computers, settings }).app, row('ssh:box'))!.at(-1), ['!断开…（正在断开…）'])
})

test('the empty part of a list: read it anew, and take the filters off when there are any', () => {
  assert.deepEqual(menu(panel().app, { kind: 'list' }), [['刷新']])
  const { app, done } = panel({ narrowing: { project: 'web' } })
  assert.deepEqual(menu(app, { kind: 'list' }), [['刷新', '清除筛选']])
  choose(app, { kind: 'list' }, '刷新')
  choose(app, { kind: 'list' }, '清除筛选')
  assert.deepEqual(done, [['refresh'], ['narrow', { ownerId: undefined, project: undefined, agent: undefined, running: undefined, everyones: undefined }]])
  assert.deepEqual(menu(panel({ tab: 'mine', narrowing: { project: 'web' } }).app, { kind: 'list' }), [['刷新']], 'the filters are the team’s')
  const own = panel({ tab: 'mine', ownView: { ...FIRST_VIEW, agents: ['codex'], words: '支付' } })
  assert.deepEqual(menu(own.app, { kind: 'list' }), [['刷新', '清除筛选']])
  choose(own.app, { kind: 'list' }, '清除筛选')
  assert.deepEqual(own.done, [['viewOwn', { agents: [], project: '', workspace: '', at: '', words: '支付' }]])
  assert.equal(menu(panel({ inSettings: true }).app, { kind: 'list' }), null)
})

// ----- what was said -----

const words: About = { kind: 'words', text: '改了 login.ts\n再看看' }

test('a message: copied, and quoted into the box where there is one', () => {
  const opened = { open: 's1', drafts: { s1: '写了一半' } }
  const { app, done } = panel(opened, [theirs()])
  assert.deepEqual(menu(app, words), [['复制这段话', '引用到输入框']])
  choose(app, words, '引用到输入框')
  assert.deepEqual(done, [['typeDraft', '写了一半\n\n> 改了 login.ts\n> 再看看\n\n']])
  assert.equal(copies(app, words, '复制这段话'), '改了 login.ts\n再看看')
  assert.deepEqual(menu(panel(opened, [theirs({ composer: { kind: 'none', why: 'view' } })]).app, words), [['复制这段话']], 'nothing to write in')
  assert.equal(menu(panel({}, [theirs()]).app, words), null, 'the session is closed')
  assert.equal(menu(app, { kind: 'words', text: '' }), null, 'a picture has no words')
})

test('what would not fit into the box cannot be quoted, and says what to do', () => {
  const { app } = panel({ open: 's1' }, [theirs()])
  assert.deepEqual(menu(app, { kind: 'words', text: '长'.repeat(10_000) }), [['复制这段话', '引用到输入框（太长了，输入框放不下。选中要引用的几句，再点右键）']])
})

test('code in a message is copied by itself; of selected words, those are copied, quoted and searched for, and the message below them', () => {
  const { app, done } = panel({ open: 's1' }, [theirs()])
  const withCode: About = { ...words, code: { text: 'const a = 1', isEnd: true } }
  assert.deepEqual(menu(app, withCode), [['复制代码'], ['复制这段话', '引用到输入框']])
  assert.equal(copies(app, withCode, '复制代码'), 'const a = 1')

  const selected = 'login.ts\n再看'
  assert.deepEqual(menu(app, words, selected), [['复制选中的文字', '引用到输入框', '在同事的会话里搜这几个字'], ['复制这段话']])
  assert.equal(copies(app, words, '复制选中的文字', selected), selected)
  choose(app, words, '引用到输入框', selected)
  choose(app, words, '在同事的会话里搜这几个字', selected)
  assert.deepEqual(done, [['typeDraft', '> login.ts\n> 再看\n\n'], ['searchTeam', 'login.ts 再看']])
})

test('words that are selected outside of a session can be copied, and nothing more; without any there is no menu', () => {
  const { app } = panel({ dialog: { kind: 'people' } })
  assert.deepEqual([menu(app, { kind: 'panel' }, '出错了'), menu(app, { kind: 'panel' })], [[['复制选中的文字']], null])
  assert.deepEqual(menu(app, { kind: 'list' }, '这里是'), [['复制选中的文字'], ['刷新']])
  assert.deepEqual(menu(panel({ inSettings: true }).app, { kind: 'list' }, 'https://team.example.com'), [['复制选中的文字']])
})

test('an address in a message is copied by itself, before anything else', () => {
  const { app } = panel({ open: 's1' }, [theirs({ composer: { kind: 'none', why: 'view' } })])
  assert.deepEqual(menu(app, words, '', 'https://example.com/doc'), [['打开链接', '复制链接'], ['复制这段话']])
  assert.deepEqual(menu(app, words, '再看看', 'https://example.com/doc')![0], ['打开链接', '复制链接'])
})

test('an address in a message or in a step is opened, as a press on it does, and copied, before all the rest', () => {
  const { app, done } = panel({ open: 's1' }, [theirs()])
  const link = 'https://example.com/doc?a=1&b=2'
  assert.deepEqual(menu(app, words, '', link), [['打开链接', '复制链接'], ['复制这段话', '引用到输入框']])
  assert.deepEqual(menu(app, words, '再看看', link)![0], ['打开链接', '复制链接'], 'also where words are selected')
  assert.deepEqual(menu(app, { kind: 'step', output: '见 https://example.com' }, '', link), [['打开链接', '复制链接'], ['复制输出']])
  assert.equal(copies(app, words, '复制链接', '', link), link)
  choose(app, words, '打开链接', '', link)
  assert.deepEqual(done, [['openLink', link]])
})

test('a step: its command where it ran one, and what came of it; a command that is not all here cannot be copied, and says why', () => {
  const { app } = panel({ open: 's1' }, [theirs()])
  const step: About = { kind: 'step', command: 'npm test', output: '1 failed' }
  assert.deepEqual(menu(app, step), [['复制命令', '复制输出']])
  assert.deepEqual([copies(app, step, '复制命令'), copies(app, step, '复制输出')], ['npm test', '1 failed'])
  assert.deepEqual(menu(app, { kind: 'step', output: 'x' }), [['复制输出']])
  assert.deepEqual(menu(app, { kind: 'step', command: null, output: 'x' }), [['复制命令（这条命令太长，这里只有它的开头）', '复制输出']])
  assert.deepEqual(menu(app, { kind: 'step', command: 'mkdir a', output: NO_OUTPUT }), [['复制命令']], 'where nothing came of it there is no output to copy, only the panel’s own words')
  assert.equal(menu(app, { kind: 'step', output: NO_OUTPUT }), null)
})

test('what the page has only the beginning of is copied as a part, and so is code at the end of it; code before that is all there', () => {
  const { app } = panel({ open: 's1' }, [theirs()])
  const isPart = (about: About, label: string, selected = '') => {
    const chosen = entry(app, about, label, selected)
    return 'copies' in chosen && Boolean(chosen.isPart)
  }
  const code = { text: 'a', isEnd: true }
  assert.deepEqual([isPart({ ...words, isCut: true }, '复制这段话'), isPart(words, '复制这段话')], [true, false])
  assert.deepEqual([isPart({ kind: 'step', output: 'x', isCut: true }, '复制输出'), isPart({ kind: 'step', output: 'x' }, '复制输出')], [true, false])
  assert.deepEqual([isPart({ ...words, isCut: true, code }, '复制代码'), isPart({ ...words, isCut: true, code: { ...code, isEnd: false } }, '复制代码'), isPart({ ...words, code }, '复制代码')], [true, false, false])
  assert.equal(isPart({ ...words, isCut: true }, '复制选中的文字', '再看看'), false, 'what is selected is all there')
})

test('a quote stands behind “>”, line for line, under what was in the box, with an empty line to go on in', () => {
  assert.equal(withQuote('', ' 一\n\n二 '), '> 一\n> \n> 二\n\n')
  assert.equal(withQuote('先说一句  \n', '一'), '先说一句\n\n> 一\n\n')
})
