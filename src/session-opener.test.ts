/** What a press on a session of any agent does: where it goes on, that it is started once, and what is said when it is not. Orca and the computer are stand-ins. */
import { homedir } from 'node:os'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import type { askOrca } from './orca-command'
import type { elsewhere } from './elsewhere'
import { OrcaCommandError } from './orca-command'
import type { askRuntime } from './orca-runtime'
import { OrcaSessions } from './orca-sessions'
import { NoWayInError, SessionOpener, type Whereabouts } from './session-opener'
import type { InChat, InOrca, Way } from './protocol'
import type { Going } from './session-line'
import { orcaLists } from './worker/testing'

const ID = '019f0000-1111-7222-8333-444444444444'
const RESUME = ['codex', '-c', 'tui.resume_cwd=current', 'resume', ID]
const LINE = `codex -c 'tui.resume_cwd=current' resume ${ID}`
const IN_HISTORY = '在 Orca 右边栏的“智能体会话历史”里选“全部”，找到它，从那里打开'

type Given = {
  /** What its agent wrote down; an error when the file cannot be read. */
  going?: Going | null | Error
  /** Folders that are gone. */
  gone?: string[]
  /** Which workspace is in front; null for none. Besides `here` there are `closed` on this computer and `there` on another one. */
  inFront?: string | null
  /** Where the session is open. */
  at?: Parameters<typeof orcaLists>[2]
  /** Orca's chats, by the name that the agent has for its session, and the workspaces that each is open in. */
  chats?: Record<string, string[]>
  /** What Orca's command says instead. */
  refuses?: Error
  /** Orca has the terminal still in which it resumed the session before. */
  hasTerminal?: boolean
  /** What Orca's runtime answers, by what it is asked; null for an Orca that does not let itself be asked there. */
  runtime?: Record<string, (params: never) => unknown> | null
  /** What is seen of a session being open outside Orca. */
  elsewhere?: typeof elsewhere
}

/** Orca with a worker of nothing but this. `did`: what Orca was asked to do, in its order. `runs`: the sessions whose agents are there. */
async function mount({ going = { folder: '/scratch', words: RESUME }, gone = [], inFront = 'here', at, chats = {}, refuses, hasTerminal = false, runtime = null, elsewhere = async () => null }: Given = {}) {
  const did: unknown[][] = []
  const runs = new Set<string>()
  const host = mockHost()
  orcaLists(host, [], at)
  let terminals = 0
  const note = (name: string, answer: (input: never) => unknown) => host.respond(name, (input: never) => {
    did.push([name, input])
    return answer(input)
  })
  host.respond('workspace.readContext', inFront && { workspaceId: inFront, branch: 'main', displayName: inFront, terminals: [] })
  note('agent.resume', () => ({ terminalId: 'resumed', started: !hasTerminal }))
  note('terminal.create', () => ({ terminalId: `new-${++terminals}` }))
  note('terminal.focus', () => ({ focused: true }))
  note('terminal.close', () => ({ closed: true }))
  host.respond('terminal.list', { terminals: [], truncated: false })
  note('workspace.open', () => ({ opened: true }))
  const command = async (...words: string[]) => {
    if (words[0] === 'repo') {
      did.push(['orca', ...words])
      if (refuses) throw refuses
      return {}
    }
    if (words[0] === 'terminal') {
      did.push(['orca', ...words])
      if (refuses) throw refuses
      return { terminal: { handle: `new-${++terminals}` } }
    }
    const [, , id] = words
    if (chats[id]) throw new OrcaCommandError('agent_provider_id', `${id} is the agent's own conversation id, not its Orca session ID. Address it as orca_session_id:chat-${id}.`)
    const chat = Object.keys(chats).find((one) => id === `orca_session_id:chat-${one}`)
    if (!chat) throw new OrcaCommandError('agent_unknown', `No agent ${id} on this Orca.`)
    return { orcaSessionId: id, kind: 'chat', places: chats[chat].map((worktreeId) => ({ worktreeId, title: '修登录' })) }
  }
  const withChats = WITH_CHATS(chats, () => (did.findLast(([what]) => what === 'workspace.open')?.[1] as { workspaceId: string } | undefined)?.workspaceId)
  const computer = {
    traceOf: async () => {
      if (going instanceof Error) throw going
      return going
    },
    hasFolder: async (folder: string) => !gone.includes(folder),
    isMounted: async (folder: string) => folder === '/mnt/disk',
    runsWith: async (sessionId: string) => runs.has(sessionId),
    askOrca: command as typeof askOrca,
    askRuntime: (async (method: string, params: object | undefined) => {
      if (!runtime) throw new OrcaCommandError('not_running', 'Orca has not noted down where it listens')
      const isAgain = did.at(-1)?.[0] === method // the tab is asked for twice
      if (!['status.get', 'window.list'].includes(method) && !isAgain) did.push([method, params])
      const all: NonNullable<Given['runtime']> = { ...withChats, ...runtime }
      if (!all[method]) throw new OrcaCommandError('method_not_found', `Unknown method: ${method}`)
      return all[method](params as never)
    }) as typeof askRuntime,
    elsewhere
  }
  let opener!: SessionOpener
  const worker = await mountWorker({ default: (orca: OrcaWorkerApi) => { opener = new SessionOpener(orca, new OrcaSessions(orca, () => {}), computer) } }, { host })
  /** What is said to the one who pressed; nothing when it was opened. */
  const said = (opening: Promise<InChat | null>) => opening.then((found) => found?.said ?? '', (error: Error) => error.message)
  /** For a terminal, if nothing else is said. */
  const press = (workspaceId: string | null = null, agent = 'codex', sessionId = ID, way: Way = 'terminal') => said(opener.open({ workspaceId, agent, sessionId }, way))
  /** Presses one of Claude's, which the program on its computer knows to run if nothing else is said. */
  const pressClaudes = (find = async (): Promise<Whereabouts> => ({ workspaceId: 'here', isOpen: true }), way: Way = 'terminal') => said(opener.openOwn('claude', ID, find, way))
  /** @returns what is to be known of what a press found or opened in a chat */
  const found = async (session: InOrca) => (await opener.open(session))!
  /** One that is closed is opened for a message: one of Claude's, if nothing else is said. @returns whether it is in a chat, or why there is no way */
  const behind = (workspaceId: string | null = 'here', agent = 'claude', added?: (folder: string) => void) => opener.openBehind(agent, ID, async () => ({ workspaceId, isOpen: false }), added).catch((error: Error) => error)
  const copy = (session: InOrca) => opener.copy(session).then(() => '', (error: Error) => error.message)
  return { host, worker, opener, did, press, pressClaudes, found, behind, copy, runs }
}

/** An Orca that goes on with past sessions in chats. What it opens there, `chats` has from then on. `shown`: the workspace in its window. */
const WITH_CHATS = (chats: Record<string, string[]>, shown: () => string | undefined): NonNullable<Given['runtime']> => {
  const idOf = (address: string) => address.replace(/^chat-/, '')
  return {
    'status.get': () => ({ capabilities: ['agent-session.structured.v1', 'agent-session.structured.resume-history.v1'] }),
    'agentSession.create': ({ worktree, resumeFrom: { providerSessionId } }: { worktree: string; resumeFrom: { providerSessionId: string } }) => {
      chats[providerSessionId] = [worktree.replace(/^id:/, '')]
      return { ok: true, value: {} }
    },
    'agentSession.createSupport': () => ({ supported: true }),
    'agentSession.reveal': ({ sessionId }: { sessionId: string }) => ({ ok: true, sessionId, workspaceId: Object.entries(chats).find(([id]) => id === idOf(sessionId))?.[1][0] ?? 'here' }),
    'session.tabs.activate': () => ({}),
    'window.list': () => ({ windows: [{ view: null }, { view: { activeWorkspace: { workspaceKey: shown() } } }] })
  }
}
const REFUSED = (refusal: object) => ({ 'agentSession.create': () => ({ ok: false, refusal }) })

/** What comes of it so much later: nobody has to wait for that here. */
async function later<T>(ms: number, work: () => Promise<T>): Promise<T> {
  const { now } = Date
  Date.now = () => now() + ms
  try {
    return await work()
  } finally {
    Date.now = now
  }
}

test('a session in the folder of a workspace is resumed there by Orca, and its terminal comes to the front', async () => {
  for (const given of [{ going: { folder: '/here', words: RESUME } }, { going: null }, { going: new Error('no such file') }]) {
    const { did, press } = await mount(given)
    assert.equal(await press('here'), '')
    assert.deepEqual(did, [['agent.resume', { workspaceId: 'here', agent: 'codex', sessionId: ID }], ['terminal.focus', { terminalId: 'resumed' }]])
  }
  const { did, press } = await mount()
  assert.equal(await press('here', 'cursor'), '', 'whose folder the worker cannot find out')
  assert.equal(did[0][0], 'agent.resume')
})

test('a session of a folder that is in no workspace goes on in that folder, in a terminal of the workspace in front', async () => {
  const { did, press, host } = await mount({ inFront: 'closed', going: { folder: '/别处 的项目', words: RESUME } })
  assert.equal(await press(), '')
  assert.deepEqual(did, [['terminal.create', { workspaceId: 'closed', command: `cd '/别处 的项目' && ${LINE}` }], ['terminal.focus', { terminalId: 'new-1' }]])
  assert.deepEqual(host.refusals, [], 'the manifest asks for all that this needs')
  // With another computer’s workspace in front, or none: one of this computer in which something is open.
  for (const inFront of ['there', null]) {
    const other = await mount({ inFront })
    assert.deepEqual([await other.press(), (other.did[0][1] as { workspaceId: string }).workspaceId], ['', 'here'], String(inFront))
  }
})

test('asked for again just when Orca hears of the session itself, it goes to the terminal that was begun, and starts nothing', async () => {
  const { did, press, host, worker } = await mount()
  assert.equal(await press(), '')
  let tells = 0
  host.respond('agents.list', async () => {
    if (tells++ === 0) void worker.emit('agent.status.changed', { workspaceId: 'here', paneKey: 'p', state: 'working', receivedAt: 1, sessionId: ID })
    await new Promise((resolve) => setTimeout(resolve, 10))
    return { agents: [] }
  })
  assert.equal(await press(), '')
  assert.deepEqual(did.map(([name]) => name), ['terminal.create', 'terminal.focus', 'terminal.focus'])
})

test('on Windows the terminal’s shell is named, so that the folder’s name is quoted for that one', async () => {
  const { did, press } = await mount({ going: { folder: 'D:\\我的项目 一\\it\'s; New-Item pwned', words: RESUME } })
  assert.equal(await press(), '')
  const command = `Set-Location -LiteralPath 'D:\\我的项目 一\\it''s; New-Item pwned' -ErrorAction Stop; ${LINE}`
  assert.deepEqual(did, [['orca', 'terminal', 'create', '--worktree', 'id:here', '--shell', 'powershell.exe', '--command', command], ['terminal.focus', { terminalId: 'new-1' }]])
})

test('a session that was further inside a workspace, or whose agent goes on from a file, is started where it was, in that workspace', async () => {
  const inside = await mount({ inFront: 'closed', going: { folder: '/here/packages/api', words: RESUME } })
  assert.equal(await inside.press('here'), '')
  assert.deepEqual(inside.did[0], ['terminal.create', { workspaceId: 'here', command: `cd /here/packages/api && ${LINE}` }])
  const pi = await mount({ going: { folder: '/here', words: ['pi', '--session', '/sessions/a b.jsonl'] } })
  assert.equal(await pi.press('here', 'pi'), '')
  assert.deepEqual(pi.did[0], ['terminal.create', { workspaceId: 'here', command: 'cd /here && pi --session \'/sessions/a b.jsonl\'' }])
})

test('where the folder cannot be found out, or nothing is there to start in, it says so and starts nothing; where it is gone, it goes on in the workspace in front, and it is said', async () => {
  const said = async (given: Given) => {
    const { did, press } = await mount(given)
    return [await press(), did]
  }
  const [where, begun] = await said({ gone: ['/scratch'] })
  assert.match(String(where), /^原来的文件夹不在了，所以开在这里：工作区「.*here」$/)
  assert.deepEqual((begun as unknown[][])[0], ['terminal.create', { workspaceId: 'here', command: `cd /here && ${LINE}` }])
  const [another, there] = await said({ gone: ['/scratch', '/here'] })
  assert.match(String(another), /开在这里：工作区「.*closed」$/, 'nor in a workspace whose own folder is gone, though that is in front')
  assert.deepEqual((there as unknown[][])[0], ['terminal.create', { workspaceId: 'closed', command: `cd /closed && ${LINE}` }])
  const notFound = `没找到它的记录，不知道它原来在哪个文件夹。先在 Orca 里打开那个文件夹，再点一次；或者${IN_HISTORY}`
  assert.deepEqual([await said({ going: null }), await said({ going: new Error('EACCES') })], [[notFound, []], [notFound, []]])
  assert.deepEqual(await said({ going: { folder: '/a\nrm -rf ~', words: RESUME } }), [`它原来的文件夹名字里有特殊字符，开终端不安全。${IN_HISTORY}`, []])
  const { host, did, press } = await mount({ inFront: null })
  host.respond('workspace.list', { workspaces: [], truncated: false })
  assert.deepEqual([await press(), did], ['Orca 里没有打开这台电脑上的工作区，没有地方开终端。先在 Orca 里打开随便一个文件夹，再点一次', []])
})

test('one that runs already is gone to, in whichever workspace it is', async () => {
  const { did, press } = await mount({ at: { at: { [ID]: 'working' } } })
  assert.deepEqual([await press(), await press('closed')], ['', ''])
  assert.deepEqual(did, [['terminal.focus', { terminalId: `t-${ID}` }], ['terminal.focus', { terminalId: `t-${ID}` }]])
})

test('one that was opened here is not started a second time, though Orca does not know yet what runs in that terminal', async () => {
  const { did, press, host, worker } = await mount()
  const started = () => did.filter(([what]) => what === 'terminal.create').length
  assert.deepEqual([await Promise.all([press(), press()]), started()], [['', ''], 1], 'two presses at once')
  assert.deepEqual([await press(), started(), did.at(-1)], ['', 1, ['terminal.focus', { terminalId: 'new-1' }]])
  // Its terminal was closed.
  host.respond('terminal.focus', ({ terminalId }: { terminalId: string }) => {
    if (terminalId === 'new-1') throw hostError('action_failed', 'no live terminal has this id')
    return { focused: true }
  })
  assert.deepEqual([await press(), started()], ['', 2])
  // From when Orca lists the session, it says itself whether that runs: it ended meanwhile.
  orcaLists(host, [], { at: { [ID]: 'done' } })
  await worker.emit('agent.status.changed', { workspaceId: 'here', paneKey: 'p', state: 'done', receivedAt: 1, sessionId: ID })
  orcaLists(host, [])
  assert.deepEqual([await press(), started()], ['', 3])
})

test('Orca tells of a session as soon as it has resumed it, and does not list it before its agent says something: until then it is gone back to, and not said to be open elsewhere', async () => {
  const isThere: string[] = []
  const { did, press, worker, runs } = await mount({ going: null, elsewhere: async ({ sessionId }) => (isThere.includes(sessionId) ? {} : null) })
  const back = () => [did.filter(([what]) => what === 'agent.resume').length, did.at(-1)]
  assert.equal(await press('here', 'gemini'), '')
  runs.add(ID)
  isThere.push(ID)
  await worker.emit('agent.status.changed', { workspaceId: 'repo::/here', workspaceListId: 'here', paneKey: 'p', terminalId: 'resumed', state: 'done', receivedAt: 1, sessionId: ID })
  assert.deepEqual([await press('here', 'gemini'), ...back()], ['', 1, ['terminal.focus', { terminalId: 'resumed' }]], 'at once')
  assert.deepEqual([await later(40_000, () => press('here', 'gemini')), ...back()], ['', 1, ['terminal.focus', { terminalId: 'resumed' }]], 'and later, as long as its agent is there')
})

test('a session that another agent calls the same is another one, and has a terminal of its own', async () => {
  const { did, press } = await mount()
  assert.deepEqual([await press(null, 'codex'), await press(null, 'claude'), await press(null, 'codex')], ['', '', ''])
  assert.deepEqual(did.filter(([what]) => what === 'terminal.focus').map(([, where]) => where), [{ terminalId: 'new-1' }, { terminalId: 'new-2' }, { terminalId: 'new-1' }])
})

test('one whose agent has ended, while its terminal is still open, is started again and not shown as an empty terminal', async () => {
  const { did, press, runs } = await mount()
  const started = () => did.filter(([what]) => what === 'terminal.create').length
  await press()
  assert.deepEqual([await later(15_000, press), started()], ['', 1], 'its shell may still be busy with starting it')
  runs.add(ID)
  assert.deepEqual([await later(40_000, press), started(), did.at(-1)], ['', 1, ['terminal.focus', { terminalId: 'new-1' }]])
  runs.clear()
  assert.deepEqual([await later(40_000, press), started(), did.at(-1)], ['', 2, ['terminal.focus', { terminalId: 'new-2' }]])
})

test('the terminal that Orca has of a session is gone to while its agent runs; when that has ended, the session goes on in a new one, or it is said what to do', async () => {
  const going = { folder: '/here', words: RESUME }
  const running = await mount({ hasTerminal: true, going })
  running.runs.add(ID)
  assert.deepEqual([await running.press('here'), running.did.at(-1)], ['', ['terminal.focus', { terminalId: 'resumed' }]])
  running.runs.clear()
  assert.equal(await running.press('here'), '')
  assert.deepEqual(running.did.map(([what]) => what), ['agent.resume', 'terminal.focus', 'agent.resume', 'terminal.create', 'terminal.focus'], 'it was found running and not just started: that it is gone counts at once')
  const ended = await mount({ hasTerminal: true, going })
  assert.equal(await ended.press('here'), '')
  assert.deepEqual(ended.did.slice(1), [['terminal.create', { workspaceId: 'here', command: `cd /here && ${LINE}` }], ['terminal.focus', { terminalId: 'new-1' }]])
  const unread = await mount({ hasTerminal: true })
  assert.equal(await unread.press('here', 'gemini'), '它上次用的终端还开着，但里面的 Gemini 已经退出了。先关掉那个终端，再点一次')
  assert.deepEqual(unread.did.slice(1), [['terminal.focus', { terminalId: 'resumed' }]])
})

test('of two that are pressed one after the other the second stays in front, however long the first takes, and whether that is the session or a copy of it', async () => {
  const OTHER = '019f0000-2222-7222-8333-555555555555'
  const { did, press, copy, host } = await mount({ at: { at: { [OTHER]: 'done' } } })
  for (const first of [press, () => copy({ workspaceId: 'here', agent: 'codex', sessionId: ID })]) {
    let created!: () => void
    const isCreating = new Promise<void>((begins) => {
      host.respond('terminal.create', () => new Promise((resolve) => {
        created = () => resolve({ terminalId: 'slow' })
        begins()
      }))
    })
    const said = first()
    await isCreating
    assert.equal(await press(null, 'codex', OTHER), '')
    created()
    assert.equal(await said, '')
    assert.deepEqual(did.splice(0), [['terminal.focus', { terminalId: `t-${OTHER}` }]])
  }
  const inChat = await mount({ at: { at: { [OTHER]: 'done' } }, chats: { [ID]: ['repo::/web'] } })
  assert.deepEqual(await Promise.all([inChat.found({ workspaceId: 'here', agent: 'codex', sessionId: ID }).then(({ copy }) => copy?.sessionId), inChat.press(null, 'codex', OTHER)]), [ID, ''])
  assert.deepEqual(inChat.did, [['terminal.focus', { terminalId: `t-${OTHER}` }]], 'nor does the workspace of a chat come in front of it')
  for (const found of [{ terminalId: 'far' }, { workspaceId: 'here', isOpen: false }]) {
    const claudes = await mount({ at: { at: { [OTHER]: 'done' } } })
    let tell!: () => void
    const said = claudes.pressClaudes(() => new Promise((resolve) => { tell = () => resolve(found) }))
    assert.equal(await claudes.press(null, 'codex', OTHER), '')
    tell()
    assert.deepEqual([await said, claudes.did.filter(([what]) => what === 'terminal.focus')], ['', [['terminal.focus', { terminalId: `t-${OTHER}` }]]], 'it counts from when it was pressed, and not from when it was found')
  }
})

test('what was pressed last is in front also when Orca is still at bringing the one before there, and what was pressed between the two never comes', async () => {
  const [SECOND, LAST] = ['019f0000-2222-7222-8333-555555555555', '019f0000-3333-7222-8333-666666666666']
  for (const isGone of [false, true]) {
    const { found, press, host } = await mount({ at: { at: { [SECOND]: 'done', [LAST]: 'done' } }, chats: { [ID]: ['repo::/web'] } })
    const front: string[] = []
    let open!: () => void
    const isOpening = new Promise<void>((begins) => {
      host.respond('workspace.open', () => new Promise((resolve, reject) => {
        open = () => {
          if (isGone) return reject(hostError('action_failed', 'no workspace has this id'))
          front.push('the workspace of the chat')
          resolve({ opened: true })
        }
        begins()
      }))
    })
    host.respond('terminal.focus', ({ terminalId }: { terminalId: string }) => {
      front.push(terminalId)
      return { focused: true }
    })
    const first = found({ workspaceId: 'here', agent: 'codex', sessionId: ID })
    await isOpening
    const others: Promise<string>[] = []
    for (const sessionId of [SECOND, LAST]) {
      others.push(press(null, 'codex', sessionId))
      await new Promise((resolve) => setTimeout(resolve, 50)) // longer than it takes by itself
    }
    open()
    assert.deepEqual([(await first).copy?.sessionId, ...await Promise.all(others)], [ID, '', ''])
    assert.deepEqual(front, [...(isGone ? [] : ['the workspace of the chat']), `t-${LAST}`])
  }
})

test('one that Orca has in a chat is not started in a terminal as well: the chat’s workspace comes to the front where it is open, and a copy is offered', async () => {
  const session = { workspaceId: 'here', agent: 'codex', sessionId: ID }
  const open = await mount({ chats: { [ID]: ['repo::/web'] }, at: { at: { [ID]: 'done' }, chats: [ID] } })
  assert.deepEqual(await open.found(session), { said: '它在 Orca 的聊天里。已经切到它的工作区，点聊天标签“修登录”就能接着用', copy: session }, 'the name that the command has for the workspace of the chat is in no list of workspaces')
  assert.deepEqual(open.did, [['workspace.open', { workspaceId: 'repo::/web' }]])
  const closed = await mount({ chats: { [ID]: [] } })
  assert.deepEqual([await closed.found(session), closed.did], [{ said: `它在 Orca 的聊天里，聊天标签关着，Orca 没有重新打开它。再点一次；还是不行，就${IN_HISTORY}`, copy: session }, []])
  open.host.respond('workspace.open', () => { throw hostError('action_failed', 'no workspace has this id') })
  assert.equal((await open.found(session)).said, '它在 Orca 的聊天里。Orca 的窗口没有切过去：再点一次；还是不行，就在 Orca 左边栏里点它的工作区，点聊天标签“修登录”就能接着用', 'it does not say that it went there when it did not')
})

test('a copy of one that is in a chat goes on in a terminal, in the folder of the session and in the words of its agent, and once only', async () => {
  const session = { workspaceId: 'here', agent: 'codex', sessionId: ID }
  const { did, copy, host } = await mount({ inFront: 'closed', chats: { [ID]: ['here'] } })
  const started = () => did.filter(([what]) => what === 'terminal.create').length
  assert.deepEqual(await Promise.all([copy(session), copy(session)]), ['', ''])
  assert.deepEqual(did, [['terminal.create', { workspaceId: 'here', command: `cd /scratch && codex -c 'tui.resume_cwd=current' fork ${ID}` }], ['terminal.focus', { terminalId: 'new-1' }]])
  assert.deepEqual([await copy(session), started(), did.at(-1)], ['', 1, ['terminal.focus', { terminalId: 'new-1' }]], 'a press later on')
  host.respond('terminal.focus', ({ terminalId }: { terminalId: string }) => {
    if (terminalId === 'new-1') throw hostError('action_failed', 'no live terminal has this id')
    return { focused: true }
  })
  assert.deepEqual([await copy(session), started()], ['', 2], 'that terminal was closed')

  const lineOf = async (agent: string, words: string[], folder = '/here') => {
    const one = await mount({ going: { folder, words } })
    assert.equal(await one.copy({ ...session, workspaceId: null, agent }), '')
    return one.did[0]
  }
  assert.deepEqual(await lineOf('claude', ['claude', '--resume', ID]), ['terminal.create', { workspaceId: 'here', command: `cd /here && claude --resume ${ID} --fork-session` }])
  assert.deepEqual(await lineOf('pi', ['pi', '--session', '/s/a.jsonl']), ['terminal.create', { workspaceId: 'here', command: 'cd /here && pi --fork /s/a.jsonl' }])
  assert.deepEqual((await lineOf('codex', RESUME, 'D:\\web')).slice(-1), [`Set-Location -LiteralPath 'D:\\web' -ErrorAction Stop; codex -c 'tui.resume_cwd=current' fork ${ID}`])
})

test('a copy whose agent has ended, while its terminal is still open, is made anew; the agent that has the chat is not taken for that of the copy', async () => {
  for (const [agent, words, its] of [['codex', RESUME, `fork ${ID}`], ['claude', ['claude', '--resume', ID], `${ID} --fork-session`], ['pi', ['pi', '--session', '/s/a.jsonl'], '--fork /s/a.jsonl']] as const) {
    const { did, copy, runs, host } = await mount({ chats: { [ID]: ['here'] }, going: { folder: '/scratch', words: [...words] } })
    const again = () => copy({ workspaceId: 'here', agent, sessionId: ID })
    const started = () => did.filter(([what]) => what === 'terminal.create').length
    await again()
    assert.deepEqual([await later(15_000, again), started()], ['', 1])
    runs.add(ID).add(its)
    assert.deepEqual([await later(40_000, again), started(), did.at(-1)], ['', 1, ['terminal.focus', { terminalId: 'new-1' }]], agent)
    runs.delete(its)
    host.respond('agents.list', { agents: [{ terminalId: 'new-1', title: null, agent, state: 'done', stateStartedAt: 1, sessionId: 'the copy' }] })
    assert.deepEqual([await later(40_000, again), started(), did.at(-1)], ['', 1, ['terminal.focus', { terminalId: 'new-1' }]], 'its command line says nothing of it, as Pi’s, but Orca knows of it')
    host.respond('agents.list', { agents: [] })
    assert.deepEqual([await later(40_000, again), started(), did.at(-1)], ['', 2, ['terminal.focus', { terminalId: 'new-2' }]])
  }
})

test('a copy goes on in a workspace where its folder is gone; one that cannot be started says why, and starts nothing', async () => {
  const session = { workspaceId: 'here', agent: 'codex', sessionId: ID }
  const gone = await mount({ gone: ['/scratch'] })
  assert.equal(await gone.copy(session), '', 'where the folder is gone, the copy goes on in that of the workspace')
  const unread = await mount({ going: null })
  const notFound = `没找到它的记录，不知道它原来在哪个文件夹，没法复制。${IN_HISTORY}`
  assert.deepEqual([await unread.copy(session), await gone.copy({ ...session, agent: 'droid' })], [notFound, notFound])
  assert.deepEqual([gone.did.map(([what]) => what), unread.did], [['terminal.create', 'terminal.focus'], []], 'nothing was begun but the one that goes on in the workspace')
})

test('of an agent that Orca copies no session of, the same is said of the chat, and no copy is offered', async () => {
  const { found } = await mount({ chats: { [ID]: ['here'] } })
  assert.deepEqual(await found({ workspaceId: 'here', agent: 'droid', sessionId: ID }), { said: '它在 Orca 的聊天里。已经切到它的工作区，点聊天标签“修登录”就能接着用', copy: null })
})

/** What Orca was asked to do, by name, with the ids that differ each time left out. */
const names = (did: unknown[][]) => did.map(([what]) => what)

test('a closed session goes on in a chat of its own workspace, which comes to the front; no terminal is opened, and a press later on goes to that chat', async () => {
  const session = { workspaceId: 'here', agent: 'codex', sessionId: ID }
  const { did, found, press, host } = await mount({ inFront: 'closed', going: { folder: '/here', words: RESUME }, runtime: {} })
  assert.deepEqual(await Promise.all([found(session), found(session)]), [{ said: '', copy: session }, { said: '', copy: session }], 'two presses at once')
  const [[, create], [, reveal], opened, [, front]] = did as [string, Record<string, unknown>][]
  assert.deepEqual(names(did), ['agentSession.create', 'agentSession.reveal', 'workspace.open', 'session.tabs.activate'])
  const { envelope, ...asked } = create as { envelope: { sessionId: string } }
  assert.deepEqual(asked, { worktree: 'id:here', agent: 'codex', resumeFrom: { providerSessionId: ID } })
  assert.deepEqual([reveal, opened[1], front], [{ sessionId: envelope.sessionId }, { workspaceId: 'here' }, { worktree: 'id:here', tabId: `agent-session:${envelope.sessionId}` }])
  did.length = 0
  assert.deepEqual([await found(session), names(did)], [{ said: '', copy: session }, ['agentSession.reveal', 'workspace.open', 'session.tabs.activate']], 'later on')
  did.length = 0
  assert.deepEqual([await press('here'), names(did)], ['它在 Orca 的聊天里，已经切过去了', ['agentSession.reveal', 'workspace.open', 'session.tabs.activate']], 'nor is it started in a terminal as well when a terminal is wanted')
  assert.deepEqual(host.refusals, [], 'the manifest asks for all that this needs')
})

test('the tab of a chat is asked for once Orca’s window shows its workspace, as the window would not hear of it before; where it does not come to the front, the person is told where it is', async () => {
  const session = { workspaceId: 'here', agent: 'codex', sessionId: ID }
  let looked = 0
  const seen: number[] = []
  const windowShows = () => ({ windows: [{ view: { activeWorkspace: { workspaceKey: ++looked < 3 ? 'another' : 'here' } } }] })
  const slow = await mount({ chats: { [ID]: ['here'] }, runtime: { 'window.list': windowShows, 'session.tabs.activate': () => { seen.push(looked) } } })
  assert.deepEqual([await slow.found(session), seen], [{ said: '', copy: session }, [3, 3]], 'and once more a moment later, for a tab that was closed')
  const silent = await mount({ chats: { [ID]: ['here'] }, runtime: { 'window.list': () => { throw new OrcaCommandError('method_not_found', 'Unknown method: window.list') } } })
  assert.deepEqual([await silent.found(session), names(silent.did).at(-1)], [{ said: '', copy: session }, 'session.tabs.activate'], 'an Orca that does not tell what its window shows')
  const never = await mount({ chats: { [ID]: ['here'] }, runtime: { 'session.tabs.activate': () => { throw new OrcaCommandError('runtime_error', 'tab_not_found') } } })
  assert.equal((await never.found(session)).said, '它在 Orca 的聊天里。已经切到它的工作区，点聊天标签“修登录”就能接着用')
})

test('where Orca’s window takes no notice of a workspace of this computer, as with another one chosen for new projects, it is sent there by a terminal; one that is opened for that is closed again', async () => {
  const session = { workspaceId: 'here', agent: 'codex', sessionId: ID }
  /** A window that shows a workspace of another computer until it is sent to a terminal. */
  const away = async (terminals: string[], follows = true) => {
    const mounted = await mount({ going: { folder: '/here', words: RESUME }, runtime: { 'window.list': () => ({ windows: [{ view: { activeWorkspace: isHere() ? { hostId: 'local', workspaceKey: 'here' } : { hostId: 'runtime:far', workspaceKey: 'here' } } }] }) } })
    const isHere = () => follows && names(mounted.did).includes('terminal.focus')
    mounted.host.respond('terminal.list', { terminals: terminals.map((id) => ({ id })), truncated: false })
    return mounted
  }
  const withOne = await away(['t1', 't2'])
  assert.deepEqual(await withOne.found(session), { said: '', copy: session })
  assert.deepEqual([names(withOne.did).slice(2), withOne.did.find(([what]) => what === 'terminal.focus')![1]], [['workspace.open', 'terminal.focus', 'session.tabs.activate'], { terminalId: 't1' }])
  withOne.did.length = 0
  const from = Date.now()
  assert.deepEqual(await withOne.found(session), { said: '', copy: session })
  assert.ok(Date.now() - from < 1_200, 'the window is not waited for a second time')
  const without = await away([])
  assert.deepEqual(await without.found(session), { said: '', copy: session })
  assert.deepEqual([names(without.did).slice(2), without.did.at(-1)![1]], [['workspace.open', 'terminal.create', 'terminal.focus', 'session.tabs.activate', 'terminal.close'], { terminalId: 'new-1' }])
  assert.deepEqual(without.host.refusals, [], 'the manifest asks for all that this needs')
  const never = await away(['t1'], false)
  assert.equal((await never.found(session)).said, '它在 Orca 的聊天里，在工作区「here」。Orca 的窗口没有切过去：再点一次；还是不行，就在 Orca 左边栏里点这个工作区，点聊天标签就能接着用')
})

test('a chat whose workspace is no longer one of Orca’s says so, and what can be done', async () => {
  const session = { workspaceId: 'here', agent: 'codex', sessionId: ID }
  const { found, did } = await mount({ chats: { [ID]: [] }, runtime: { 'agentSession.reveal': () => ({ ok: false, refusal: { code: 'agent_session_workspace_removed', message: 'This workspace is no longer available.' } }) } })
  assert.deepEqual([await found(session), names(did)], [{ said: '它在 Orca 的聊天里，但那个聊天的工作区已经从 Orca 里去掉了。把那个文件夹加回 Orca，再点一次', copy: session }, ['agentSession.reveal']])
})

// Against: the README says 照样打开, and a press said to add a folder again that nobody has any more.
test('9 号：a chat whose workspace and folder are gone goes on nowhere: a press opens a copy with all that was said in the workspace in front, and says so; once only', async () => {
  const session = { workspaceId: null, agent: 'claude', sessionId: ID }
  const { found, did, runs } = await mount({ going: { folder: '/gone', words: ['claude', '--resume', ID] }, gone: ['/gone'], chats: { [ID]: [] }, runtime: { 'agentSession.reveal': () => ({ ok: false, refusal: { code: 'agent_session_workspace_removed', message: 'This workspace is no longer available.' } }) } })
  const copied = '这是带着全部对话另开的一份，没有共享；原来那个聊天在 Orca 里开不起来了'
  assert.deepEqual(await found(session), { said: `原来的文件夹不在了，所以开在这里：工作区「here」。${copied}`, copy: null })
  assert.deepEqual(did, [['agentSession.reveal', { sessionId: `chat-${ID}` }], ['terminal.create', { workspaceId: 'here', command: `cd /here && claude --resume ${ID} --fork-session` }], ['terminal.focus', { terminalId: 'new-1' }]])
  runs.add(`${ID} --fork-session`)
  assert.deepEqual([await later(40_000, () => found(session)), did.filter(([what]) => what === 'terminal.create').length, did.at(-1)], [{ said: copied, copy: null }, 1, ['terminal.focus', { terminalId: 'new-1' }]])
})

test('before anything is written, it is known that a closed session goes on nowhere: its folder is gone, and no chat has it, or one of Claude, which works in that folder alone', async () => {
  const [gone, chats] = [['/scratch'], { [ID]: [] }]
  const needs = async (agent: string, given: Given) => (await mount({ gone, ...given })).opener.needsPlace({ agent, sessionId: ID })
  assert.deepEqual([await needs('claude', { chats }), await needs('claude', {}), await needs('codex', {}), await needs('codex', { chats }), await needs('claude', { chats, gone: [] })], [true, true, true, false, false])
})

test('one of Codex whose folder is in no workspace goes on in a chat of the workspace in front, as Orca does it, and it is said where', async () => {
  const session = { workspaceId: null, agent: 'codex', sessionId: ID }
  const { did, found } = await mount({ inFront: 'closed', runtime: {} })
  assert.deepEqual(await found(session), { said: '这个聊天在工作区「closed」里接着聊，它原来的文件夹是 /scratch', copy: session })
  assert.equal((did[0][1] as { worktree: string }).worktree, 'id:closed')
})

test('where Orca has no chat for it, it goes on in a terminal, and it is said why, if there is something to say', async () => {
  const said = async (given: Given, agent = 'claude') => {
    const { did, found } = await mount({ going: { folder: '/主 文件夹', words: ['claude', '--resume', ID] }, ...given })
    return [await found({ workspaceId: null, agent, sessionId: ID }), names(did).filter((what) => what !== 'terminal.focus')]
  }
  const inTerminal = ['agentSession.create', 'terminal.create']
  assert.deepEqual(await said({ runtime: REFUSED({ code: 'agent_session_identity_required', details: { reason: 'transcriptUnreadable', otherFolder: true } }) }), [{ said: '它的文件夹 /主 文件夹 没有加到 Orca 里，所以只能开在终端里', copy: null, folder: '/主 文件夹' }, inTerminal])
  assert.deepEqual(await said({ runtime: REFUSED({ code: 'structured_agent_session_unsupported' }) }), [null, inTerminal], 'an agent without chats')
  const instead = (why: string) => ({ said: `${why}，所以开在了终端里。点那个终端上方的“在聊天中继续”，就能换成聊天`, copy: null })
  assert.deepEqual(await said({ runtime: REFUSED({ code: 'agent_session_identity_required', details: { reason: 'transcriptNotFound' } }) }), [instead('Orca 没找到它的记录'), inTerminal])
  assert.deepEqual(await said({ runtime: { 'status.get': () => ({ capabilities: ['agent-session.structured.v1'] }) } }), [instead('这个版本的 Orca 还不会把以前的会话开成聊天'), ['terminal.create']], 'which might begin a chat with nothing in it, and so is not asked')
  assert.deepEqual(await said({ runtime: null }), [instead('插件没能和 Orca 说上话'), ['terminal.create']])
})

test('what is on another computer is not asked for as a chat', async () => {
  const { did, press, host } = await mount({ runtime: {}, going: null })
  host.respond('workspace.list', { truncated: false, workspaces: [{ id: 'far', kind: 'worktree', name: 'far', path: '/far', branch: 'main', hostId: 'ssh:box' }, { id: 'wsl', kind: 'worktree', name: 'wsl', path: '\\\\wsl.localhost\\Ubuntu\\web', branch: 'main', hostId: 'local' }] })
  assert.deepEqual([await press('far', 'codex', ID, 'chat'), await press('wsl', 'claude', ID, 'chat')], ['', ''])
  assert.deepEqual(names(did), ['agent.resume', 'terminal.focus', 'agent.resume', 'terminal.focus'])
})

test('when Orca does not answer in time, it is looked whether the chat is there, and nothing is started a second time', async () => {
  const session = { workspaceId: 'here', agent: 'claude', sessionId: ID }
  const silent = (then = () => {}) => ({ 'agentSession.create': () => { then(); throw new OrcaCommandError('cut_off', 'no answer within 40000 ms') } })
  const gone = await mount({ runtime: silent() })
  assert.equal(await gone.press('here', 'claude', ID, 'chat'), 'Orca 没有及时回答，可能已经开了。先到 Orca 里看一眼，没有的话再点一次')
  assert.deepEqual(names(gone.did), ['agentSession.create'])
  for (const code of ['agent_session_operation_unknown', 'agent_session_ownership_unknown']) {
    const unknown = await mount({ runtime: REFUSED({ code, message: 'may be open' }) })
    assert.match(await unknown.press('here', 'claude', ID, 'chat'), /可能已经开了/, code)
    assert.match(String(await unknown.behind()), /may be open/)
    assert.deepEqual([...new Set(names(unknown.did))], ['agentSession.create'], 'and no terminal beside a chat that may be there')
  }
  const chats: Record<string, string[]> = {}
  const there = await mount({ chats, runtime: silent(() => { chats[ID] = ['here'] }) })
  assert.deepEqual([await there.found(session), names(there.did)], [{ said: '', copy: session }, ['agentSession.create', 'agentSession.reveal', 'workspace.open', 'session.tabs.activate']])
})

test('a session that another chat has, as only the refusal says, is gone to there; one that a terminal of Orca’s has is not started again', async () => {
  const held = { code: 'agent_session_conflict', details: { reason: 'conversationHeldElsewhere' } }
  const owned = await mount({ runtime: { ...REFUSED({ ...held, details: { ...held.details, owner: { sessionId: 'the-other', workspaceId: 'closed' } } }), 'agentSession.reveal': () => ({ ok: true, workspaceId: 'closed' }) } })
  assert.equal(await owned.press('here', 'claude', ID, 'chat'), '')
  assert.deepEqual(owned.did.slice(1).map(([, asked]) => asked), [{ sessionId: 'the-other' }, { workspaceId: 'closed' }, { worktree: 'id:closed', tabId: 'agent-session:the-other' }])
  const running = await mount({ runtime: REFUSED(held) })
  assert.match(await running.press('here', 'claude', ID, 'chat'), /^它正在 Orca 的一个终端里开着，但不知道是哪一个。/)
  assert.deepEqual(names(running.did), ['agentSession.create'])
})

test('what is open outside Orca is not opened beside that, not even in the chat that had it before', async () => {
  const VS_CODE = '这个会话正在 VS Code 里开着，不在 Orca 里。到那边接着用；要在 Orca 里打开，先把那边关掉'
  const inVsCode = async (_: unknown, isInChat: boolean) => (assert.equal(isInChat, true), { program: ' VS Code ' })
  const claudes = await mount({ runtime: {}, chats: { [ID]: ['here'] }, elsewhere: inVsCode })
  for (const way of ['chat', 'terminal'] as const) assert.equal(await claudes.pressClaudes(undefined, way), VS_CODE)
  assert.equal(await claudes.press('here', 'claude', ID, 'chat'), VS_CODE, 'one that only Orca lists, too')
  assert.deepEqual(claudes.did, [])
  const codex = await mount({ runtime: {}, elsewhere: async ({ agent, sessionId }, isInChat) => (assert.deepEqual([agent, sessionId, isInChat], ['codex', ID, false]), {}) })
  for (const way of ['chat', 'terminal'] as const) assert.match(await codex.press('here', 'codex', ID, way), /^这个会话正开着，但不在 Orca 的终端里。/)
  assert.deepEqual(codex.did, [])
  const unseen = await mount({ runtime: {}, going: { folder: '/here', words: RESUME }, elsewhere: async () => { throw new Error('no such program') } })
  assert.equal(await unseen.press('here', 'codex', ID, 'chat'), '', 'where that cannot be looked for, it can be opened all the same')
})

test('for a message a closed session is opened like by a press, and nothing comes to the front; whoever presses it meanwhile gets to the same one', async () => {
  const inChat = await mount({ runtime: {} })
  const [isInChat, said] = await Promise.all([inChat.behind(), inChat.pressClaudes(async () => ({ workspaceId: 'here', isOpen: false }), 'chat')])
  assert.deepEqual([isInChat, said, names(inChat.did).filter((what) => what === 'agentSession.create').length, names(inChat.did).at(-1)], [true, '', 1, 'session.tabs.activate'])
  inChat.did.length = 0
  assert.deepEqual([await inChat.behind(), inChat.did], [true, []])
  const inTerminal = await mount({ going: { folder: '/scratch', words: ['claude', '--resume', ID] } })
  assert.deepEqual([await inTerminal.behind(null), names(inTerminal.did)], [false, ['terminal.create']], 'in a workspace that is there, if its folder is in none')
  assert.deepEqual([await inTerminal.behind(null), await inTerminal.pressClaudes(async () => ({ workspaceId: null, isOpen: false })), names(inTerminal.did)], [false, '', ['terminal.create', 'terminal.focus']])
  const there = await mount()
  let started = 0
  const find = async (): Promise<Whereabouts> => ({ isOpen: false, start: async () => `far-${++started}` })
  assert.deepEqual([await there.opener.openBehind('claude', ID, find), await there.pressClaudes(find), started, there.did], [false, '', 1, [['terminal.focus', { terminalId: 'far-1' }]]], 'on another computer')
})

test('a message does not begin a session a second time that a terminal of Orca’s has already, though it is not known which', async () => {
  const { did, behind } = await mount({ runtime: REFUSED({ code: 'agent_session_conflict', details: { reason: 'conversationHeldElsewhere' } }) })
  const said = await behind()
  assert.ok(said instanceof NoWayInError)
  assert.match(said.message, /在主人 Orca 的一个终端里开着.*关掉那个终端以后，再发$/)
  assert.deepEqual(names(did), ['agentSession.create'], 'and no terminal')
})

test('a session of which Orca makes no chat goes on in a terminal for a message, on Windows as well', async () => {
  const refusal = { code: 'agent_session_identity_required', details: { reason: 'transcriptUnreadable', otherFolder: true } }
  const { did, behind } = await mount({ going: { folder: 'C:\\Users\\Administrator', words: ['claude', '--resume', ID] }, runtime: REFUSED(refusal) })
  assert.equal(await behind(null), false)
  assert.equal(names(did)[0], 'agentSession.create')
  assert.equal(names(did).length, 2, 'and then one terminal')
})

/** One of Codex’ is not opened for a message, with these words, and nothing is begun. */
const isRefused = async (words: RegExp, given: Given, workspaceId: string | null = 'here') => {
  const one = await mount({ going: { folder: '/here', words: RESUME }, ...given })
  const said = await one.behind(workspaceId, 'codex')
  assert.ok(said instanceof NoWayInError && words.test(said.message), String(said))
  assert.deepEqual(names(one.did).filter((what) => what !== 'agentSession.create'), [], 'nothing was begun')
}

test('for a message one of Codex’ goes on in a chat of its own workspace, once for all that come meanwhile, and in no terminal, as words get into none of its', async () => {
  // Guards: whoever wrote into a closed session of Codex' was told to have it opened in a chat first (2026-12-24).
  const { did, behind } = await mount({ going: { folder: '/here', words: RESUME }, runtime: {} })
  assert.deepEqual([await Promise.all([behind('here', 'codex'), behind('here', 'codex'), behind('here', 'codex')]), names(did)], [[true, true, true], ['agentSession.create']], 'and nothing comes to the front')
  assert.equal((did[0][1] as { worktree: string }).worktree, 'id:here')
  assert.deepEqual([await behind('here', 'codex'), names(did)], [true, ['agentSession.create']], 'a message later on finds it there')

  await isRefused(/正开在主人的一个终端里.*关掉那个终端以后再发/, { runtime: {}, at: { at: { [ID]: 'done' } } })
  await isRefused(/在主人的 Orca 外面开着/, { runtime: {}, elsewhere: async () => ({ program: ' VS Code ' }) })
  await isRefused(/正开在主人的一个终端里/, { runtime: {}, at: { at: { [ID]: 'done' } }, chats: { [ID]: [] } }) // a chat had it before; its owner went on with it in a terminal
  await isRefused(/文件夹不在了/, { runtime: {}, gone: ['/here'] })
  await isRefused(/文件夹没有加到主人的 Orca 里/, { runtime: {}, going: { folder: '/scratch', words: RESUME } }, null)
  await isRefused(/正开在主人的一个终端里/, { runtime: REFUSED({ code: 'agent_session_conflict', details: { reason: 'conversationHeldElsewhere' } }) })
  await isRefused(/没能把它开成聊天/, { runtime: REFUSED({ code: 'structured_agent_session_unsupported' }) })
  const there = await mount()
  await assert.rejects(there.opener.openBehind('codex', ID, async () => ({ isOpen: null, start: async () => assert.fail('no terminal is opened for it') })), /经 SSH 或 WSL 连着的电脑上/)
})

test('one of Codex’ is opened for a message in the workspace of its very folder alone: neither in one around that, nor in whichever is in front', async () => {
  // Guards: codex-beta3a 4. Codex works in the folder of the workspace, so somebody's words would have been done to other files.
  await isRefused(/文件夹没有加到主人的 Orca 里/, { runtime: {}, going: { folder: '/here/service', words: RESUME } })
  await isRefused(/文件夹没有加到主人的 Orca 里/, { runtime: {}, going: { folder: '/work/pay', words: RESUME } }, 'gone since')
})

test('for words of its owner the folder of a closed session of Codex’ is added to Orca where it is none of its projects, and that is told; for nobody else’s, and not the whole of a home folder', async () => {
  // Guards: most of one person's sessions of Codex' are in folders that Orca never had (2026-12-24).
  const inOwn = async (folder: string) => {
    const one = await mount({ going: { folder, words: RESUME }, gone: [`${folder}/.git`], runtime: {} })
    const told: string[] = []
    const list = one.host.callsOf('workspace.list').length
    assert.equal(list, 0)
    /** Orca has the new one a moment after it was asked to add it. */
    let looked = 0
    const before = { id: 'here', kind: 'worktree', name: 'here', path: '/here', branch: 'main', hostId: 'local' }
    one.host.respond('workspace.list', () => ({ truncated: false, workspaces: [before, ...(one.did.some(([what]) => what === 'orca') && ++looked > 1 ? [{ ...before, id: 'new', name: 'new', path: folder }] : [])] }))
    return { ...one, told, own: () => one.behind(null, 'codex', (added) => told.push(added)) }
  }
  const { own, behind, did, told } = await inOwn('/work/pay')
  const [colleagues, theirs, again] = await Promise.all([behind(null, 'codex'), own(), own()])
  assert.ok(colleagues instanceof NoWayInError && /请主人先在 Orca 里打开它一次，再发$/.test(colleagues.message), String(colleagues))
  assert.deepEqual([theirs, again, told], [true, true, ['/work/pay']], 'once, and told once')
  assert.deepEqual(did.filter(([what]) => what === 'orca'), [['orca', 'repo', 'add', '--path', '/work/pay', '--kind', 'folder']])
  assert.deepEqual(did.filter(([what]) => what === 'agentSession.create').map(([, how]) => (how as { worktree: string }).worktree), ['id:new'], 'it goes on in its own folder')

  for (const folder of [homedir(), path.dirname(homedir()), '/', 'D:\\', 'd:/', '\\\\nas\\work', '/mnt/disk']) {
    const whole = await inOwn(folder)
    assert.ok(await whole.own() instanceof NoWayInError, folder)
    assert.deepEqual([whole.did, whole.told], [[], []], folder)
  }
  // One of its own in a project that Orca has is added as well: only there does Codex find what it left.
  const within = await inOwn('/here/service')
  assert.deepEqual([await within.own(), within.told, within.did.filter(([what]) => what === 'agentSession.create').map(([, how]) => (how as { worktree: string }).worktree)], [true, ['/here/service'], ['id:new']])
})

test('the folder of a session is added to Orca as what it is, a repository or a plain folder, and only when it is there', async () => {
  const add = async (given: Given, agent = 'claude') => {
    const { did, opener } = await mount({ going: { folder: '/主 文件夹', words: ['claude', '--resume', ID] }, ...given })
    return [await opener.addFolder({ agent, sessionId: ID }).catch((error: Error) => error.message), did]
  }
  const asked = (kind: string) => [['orca', 'repo', 'add', '--path', '/主 文件夹', '--kind', kind]]
  assert.deepEqual(await add({ gone: ['/主 文件夹/.git'] }), ['/主 文件夹', asked('folder')])
  assert.deepEqual(await add({}), ['/主 文件夹', asked('git')])
  assert.deepEqual(await add({ gone: ['/主 文件夹'] }), ['找不到文件夹 /主 文件夹，可能删掉、改名或者挪走了', []])
  assert.deepEqual(await add({ refuses: new Error('no') }), ['Orca 没有加上文件夹 /主 文件夹。到 Orca 左边栏里自己添加它', asked('git')])
  assert.deepEqual(await add({ going: null }), ['没找到它的记录，不知道它原来在哪个文件夹。到 Orca 左边栏里自己添加那个文件夹', []])
})

test('one thing that Orca never answers does not keep all others from the front', async () => {
  const OTHER = '019f0000-2222-7222-8333-555555555555'
  const { did, press, host } = await mount({ at: { at: { [ID]: 'done', [OTHER]: 'done' } } })
  host.respond('terminal.focus', ({ terminalId }: { terminalId: string }) => (did.push(['terminal.focus', terminalId]), terminalId === `t-${ID}` ? new Promise(() => {}) : { focused: true }))
  void press()
  for (let tries = 0; did.length === 0 && tries < 100; tries++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(await press(null, 'codex', OTHER), '')
  assert.deepEqual(did, [['terminal.focus', `t-${ID}`], ['terminal.focus', `t-${OTHER}`]])
})

test('one that is open somewhere in Orca, and nobody can say in which terminal, is not started again either', async () => {
  const { did, press, host } = await mount({ at: { at: { [ID]: 'done' }, chats: [ID] } })
  assert.equal(await press('here'), '它在 Orca 里开着，但不知道是哪个标签。已经切到它的工作区，在那里的标签里找它')
  assert.deepEqual(did, [['workspace.open', { workspaceId: 'here' }]])
  host.respond('workspace.open', () => { throw hostError('action_failed', 'no workspace has this id') })
  assert.equal(await press('here'), `它在 Orca 里开着，但不知道是哪个标签。${IN_HISTORY}`)
})

test('one of Claude’s that runs in a terminal outside Orca is not started a second time; one that was opened here is gone to, though Orca has not heard of it yet', async () => {
  const claude = { folder: '/here', words: ['claude', '--resume', ID] }
  const { did, press, pressClaudes } = await mount({ going: claude })
  assert.equal(await pressClaudes(), '这个会话正开着，但不在 Orca 的终端里。到你打开它的地方接着用；要在 Orca 里打开，先把那边关掉')
  assert.equal(did.length, 0)
  assert.deepEqual([await press('here', 'claude'), await pressClaudes()], ['', ''])
  assert.deepEqual(did.map(([what]) => what), ['agent.resume', 'terminal.focus', 'terminal.focus'])
  const inOrca = await mount({ going: claude, at: { at: { [ID]: 'working' } } })
  assert.deepEqual([await inOrca.pressClaudes(), inOrca.did], ['', [['terminal.focus', { terminalId: `t-${ID}` }]]])
  const inChat = await mount({ going: claude, chats: { [ID]: ['repo::/web'] } })
  assert.match(await inChat.pressClaudes(), /^它在 Orca 的聊天里/)
})

test('one of Claude’s that was started on another computer is gone back to until the program there says that it runs, and then as well while Orca does not say where', async () => {
  let started = 0
  const start = async () => `far-${++started}`
  const { did, pressClaudes, host, worker } = await mount()
  const press = (isOpen: boolean) => pressClaudes(async () => ({ isOpen, start }))
  const last = () => [started, did.at(-1)]
  const inFront = (terminalId: string) => ['terminal.focus', { terminalId }]
  assert.equal(await press(true), '这个会话正开着，但不在 Orca 的终端里。到你打开它的地方接着用；要在 Orca 里打开，先把那边关掉')
  assert.deepEqual(last(), [0, undefined])
  assert.deepEqual([await press(false), await press(false), ...last()], ['', '', 1, inFront('far-1')], 'the shell there is still busy with starting it')
  assert.deepEqual([await later(40_000, () => press(true)), ...last()], ['', 1, inFront('far-1')])
  assert.deepEqual([await later(40_000, () => press(false)), ...last()], ['', 2, inFront('far-2')], 'it has ended, or never began')
  host.respond('terminal.focus', ({ terminalId }: { terminalId: string }) => {
    if (terminalId === 'far-2') throw hostError('action_failed', 'no live terminal has this id')
    return { focused: true }
  })
  assert.deepEqual([await press(false), started], ['', 3], 'its terminal was closed')
  // From when Orca lists the session, it says itself where that runs.
  orcaLists(host, [], { at: { [ID]: 'done' } })
  await worker.emit('agent.status.changed', { workspaceId: 'there', paneKey: 'p', state: 'done', receivedAt: 1, sessionId: ID })
  assert.deepEqual([await press(false), started], ['', 4])
})

test('what Orca refuses is said in plain words with what can be done, and Orca’s own words are in the log alone', async () => {
  const resuming = async (error: Error) => {
    const { host, press, worker } = await mount({ going: null })
    host.respond('agent.resume', () => { throw error })
    return [await press('here'), worker.logs.join('\n')]
  }
  const [said, log] = await resuming(hostError('action_failed', 'Orca could not prepare this session to resume'))
  assert.equal(said, `Orca 没有打开它，原因记在 Orca 左边“插件 → 团队会话”的日志里。过一会儿再点一次；还是不行，就${IN_HISTORY}`)
  assert.match(log, new RegExp(`没有打开 codex 会话 ${ID}：Orca could not prepare this session to resume`))
  assert.equal((await resuming(hostError('consent_required', 'plugin is no longer enabled')))[0], 'Orca 没有允许这个插件打开会话。到 Orca 左边的“插件”里批准，再点一次')
  const starting = async (refuses: Error) => (await mount({ going: { folder: 'D:\\web', words: RESUME }, refuses })).press()
  assert.equal(await starting(new OrcaCommandError('cut_off', 'timed out')), 'Orca 没有及时回答，可能已经开了。先到 Orca 里看一眼，没有的话再点一次')
  assert.equal(
    await starting(new OrcaCommandError('runtime_error', 'This workspace\'s project runs its terminals in WSL, so --shell powershell.exe cannot be applied. No terminal was created.')),
    '它在 Windows 上，而 Orca 里现在这个工作区的终端开在 WSL 里。切到一个终端开在 Windows 上的工作区，再点一次'
  )
})
