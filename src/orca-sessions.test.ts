/** What the worker asks Orca about the agents' sessions, and what it makes of the answers and of what Orca tells by itself. */
import type { OrcaWorkerApi } from 'orca/worker'
import { assert, hostError, mockHost, mountWorker, test, type MockHost, type TestWorker } from 'orca/testing'
import { OrcaSessions } from './orca-sessions'
import { orcaLists } from './worker/testing'

/** A worker of nothing but this; `told`: how often it said that there is something new to list. */
async function mount(host: MockHost, patience?: number, namedWithin?: number) {
  const asked = { told: 0 } as { told: number; sessions: OrcaSessions; worker: TestWorker }
  asked.worker = await mountWorker({ default: (orca: OrcaWorkerApi) => { asked.sessions = new OrcaSessions(orca, () => { asked.told++ }, patience, patience, namedWithin) } }, { host })
  return asked
}

test('lists what Orca has of every agent, as many as it gives, with the names people know the agents by and what those are at that run here', async () => {
  const host = mockHost()
  orcaLists(host, [
    { sessionId: 'a', agent: 'codex', title: '修支付', branch: 'pay', updatedAt: 9, messageCount: 12, running: true, workspaceId: 'here' }, { sessionId: 'b', agent: 'copilot', running: true },
    { sessionId: 'c', agent: 'rovo', running: true }, { sessionId: 'in wsl', agent: 'brand-new' }, { sessionId: 'e', agent: 'constructor' }
  ], { at: { a: 'working', b: 'blocked', 'in wsl': 'done' }, truncated: true })
  const { sessions } = await mount(host)
  const { orca, sessions: found } = await sessions.list()
  assert.deepEqual([orca, found[0]], [{ kind: 'listed', more: true }, { id: 'a', agent: { kind: 'codex', name: 'Codex' }, title: '修支付', project: 'here', branch: 'pay', updatedAt: 9, messages: 12, workspaceId: 'here', state: 'working', inChat: false }])
  assert.equal('project' in found[1], false, 'nobody knows what a folder in no workspace is part of')
  assert.deepEqual(found.map(({ agent, state }) => [agent.name, state]), [['Codex', 'working'], ['GitHub Copilot', 'waiting'], ['Rovo Dev', 'idle'], ['brand-new', 'idle'], ['constructor', 'unknown']], 'one that does not run in Orca can be open anywhere else')
  assert.deepEqual([host.callsOf('agent.listSessions'), host.callsOf('agents.list')], [[{ limit: 200 }], [{ workspaceId: 'here' }]], 'only where something is open on this computer')
  assert.deepEqual(host.refusals, [])
})

// Against: a Codex session opened from 我的 was said to be open in a terminal, and nothing could be written into it any more (real Orca on Windows, 2026-12-25). Its workspace had no terminal.
test('a chat that rests in a workspace without a terminal is known to be in a chat, though Orca calls that workspace inactive: once an agent was heard of there, and also after Orca was started, by its list (item 8)', async () => {
  for (const isHeard of [true, false]) {
    const host = mockHost()
    orcaLists(host, [{ sessionId: 'a', running: true, workspaceId: 'closed' }])
    host.respond('agents.list', { agents: [{ terminalId: null, title: null, agent: 'codex', state: 'done', stateStartedAt: 1, sessionId: 'a', task: null }] })
    host.respond('workspace.list', { truncated: false, workspaces: [{ id: 'closed', kind: 'worktree', name: 'closed', path: '/closed', branch: 'main', hostId: 'local', status: { state: 'inactive', unread: false, terminalCount: 0, lastActivityAt: null } }] })
    const { sessions, worker } = await mount(host)
    if (isHeard) {
      await worker.emit('agent.status.changed', { workspaceId: 'repo::/closed', workspaceListId: 'closed', paneKey: 'p', state: 'done', receivedAt: 1, sessionId: 'a' })
      assert.deepEqual(await sessions.openOnes(), [{ id: 'codex:a', state: 'idle', isInChat: true }], 'so the server hears it as well')
    }
    assert.deepEqual((await sessions.list()).sessions.map(({ state, inChat }) => [state, inChat]), [['idle', true]], isHeard ? 'heard of' : 'listed')
    await sessions.list()
    assert.equal(host.callsOf('agents.list').length, isHeard ? 3 : 2, 'it is asked once each time')
  }
})

test('says why Orca listed nothing: it is too old, does not allow it, or it did not work', async () => {
  const answer = async (host: MockHost) => (await (await mount(host)).sessions.list())
  const failing = (error: Error) => mockHost({ results: { 'workspace.list': { workspaces: [], truncated: false }, 'agent.listSessions': () => { throw error } } })
  assert.deepEqual(await answer(failing(hostError('unknown_method'))), { orca: { kind: 'old' }, sessions: [] })
  assert.deepEqual(await answer(failing(hostError('consent_required'))), { orca: { kind: 'not_allowed' }, sessions: [] })
  assert.deepEqual(await answer(failing(hostError('action_failed', 'the scan stopped'))), { orca: { kind: 'failed', why: 'the scan stopped' }, sessions: [] })
  const without = mockHost({ capabilities: ['workspace:read', 'agent:read'], results: { 'workspace.list': { workspaces: [], truncated: false } } })
  assert.deepEqual([(await answer(without)).orca, without.refusals.map(({ code }) => code)], [{ kind: 'not_allowed' }, ['capability_denied']])
})

test('when Orca does not say what the agents are at, their sessions are listed all the same: as open, if they are', async () => {
  for (const method of ['workspace.list', 'agents.list']) {
    const host = mockHost()
    orcaLists(host, [{ running: true }, {}], { at: { s0: 'working' } })
    host.respond(method, () => { throw hostError('action_failed') })
    const { sessions, worker } = await mount(host)
    assert.deepEqual((await sessions.list()).sessions.map(({ state }) => state), ['idle', 'unknown'], method)
    assert.match(worker.logs.join(), /没有说会话正在做什么/)
  }
})

test('does not wait long for Orca: says that it is still at it, or what it said last, and tells when it has an answer', async () => {
  const host = mockHost()
  orcaLists(host, [{}])
  const list = { truncated: false, sessions: [] }
  let release!: () => void
  const slowly = () => host.respond('agent.listSessions', () => new Promise((resolve) => { release = () => resolve(list) }))
  slowly()
  const asked = await mount(host, 30)
  assert.deepEqual([await asked.sessions.list(), asked.told], [{ orca: { kind: 'reading' }, sessions: [] }, 0])
  release()
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(asked.told, 1)
  orcaLists(host, [{ title: '修支付' }])
  assert.deepEqual((await asked.sessions.list()).sessions.map(({ title }) => title), ['修支付'])
  slowly()
  assert.deepEqual((await asked.sessions.list()).sessions.map(({ title }) => title), ['修支付'], 'what it said last stands meanwhile')
  release()
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(asked.told, 2)
})

test('what the agents are at does not hold the list back: it is given with what was known of them last, and that is told of when it comes, if it is something else', async () => {
  const host = mockHost()
  orcaLists(host, [{ running: true }, {}])
  let release!: () => void
  host.respond('agents.list', () => new Promise((resolve) => {
    release = () => resolve({ agents: [{ terminalId: 't', title: null, agent: 'codex', state: 'working', stateStartedAt: 1, sessionId: 's0' }] })
  }))
  const asked = await mount(host, 10_000)
  const given = async () => {
    const from = Date.now()
    const { orca, sessions } = await asked.sessions.list()
    assert.ok(Date.now() - from < 5_000, 'it waits for the sessions that long, and not for this')
    release()
    await new Promise((resolve) => setTimeout(resolve, 10))
    return [orca.kind, ...sessions.map(({ state }) => state), asked.told]
  }
  assert.deepEqual(await given(), ['listed', 'idle', 'unknown', 1])
  assert.deepEqual(await given(), ['listed', 'working', 'unknown', 1], 'Orca is as slow again, and says the same')
})

test('older ones come from each workspace on this computer, which is asked once for however many batches; one that Orca says nothing of hides none of the others', async () => {
  const host = mockHost()
  orcaLists(host, [])
  const row = (sessionId: string, updatedAt: number, workspaceId: string | null, title = sessionId) => ({ sessionId, agent: 'gemini', title, workspaceId, hostId: 'local', branch: null, createdAt: null, updatedAt, messageCount: 2, totalTokens: 9, running: false })
  const inEach: Record<string, unknown[]> = { here: [row('a', 9, 'here'), row('b', 7, 'here')], broken: [] }
  let newest = [row('a', 9, 'here'), row('none', 8, null)]
  host.respond('agent.listSessions', ({ workspaceId }: { workspaceId?: string }) => {
    if (workspaceId === 'closed') throw hostError('action_failed', 'no workspace has this id')
    return { truncated: true, sessions: workspaceId ? inEach[workspaceId] : newest }
  })
  const { sessions, worker } = await mount(host)
  await sessions.list()
  const older = async () => (await sessions.older()).map(({ id, title, updatedAt }) => [id, title, Math.floor(updatedAt)])
  assert.deepEqual(await older(), [['a', 'a', 9], ['b', 'b', 7], ['a', 'a', 9], ['none', 'none', 8]])
  assert.match(worker.logs.join(), /没有列出工作区里更早的会话：no workspace has this id/)
  newest = [row('b', 12, 'here', '又用了'), row('a', 9, 'here')]
  await sessions.list()
  assert.deepEqual(await older(), [['a', 'a', 9], ['b', 'b', 7], ['b', '又用了', 12], ['a', 'a', 9]], 'one that was used again since is there as it is now, too: that is the row that counts')
  const asked = host.callsOf('agent.listSessions') as { workspaceId?: string; limit: number }[]
  assert.deepEqual(asked.filter(({ workspaceId }) => workspaceId), [{ workspaceId: 'here', limit: 200 }, { workspaceId: 'closed', limit: 200 }], 'not the one over SSH: Orca has no history of that')
})

test('while Orca still looks through the workspaces it is said, so that nobody takes what there is for all; what it finds is there for who asks again', async () => {
  const host = mockHost()
  orcaLists(host, [])
  let release!: () => void
  host.respond('agent.listSessions', () => new Promise((resolve) => { release = () => resolve({ truncated: false, sessions: [] }) }))
  host.respond('workspace.list', { truncated: false, workspaces: [{ id: 'here', kind: 'worktree', name: 'here', path: '/here', branch: 'main', hostId: null }] })
  const { sessions } = await mount(host, 30)
  await assert.rejects(sessions.older(), /Orca 还在找其他 AI 工具更早的会话，过一会儿再试一次/)
  release()
  assert.deepEqual(await sessions.older(), [])
})

test('an answer that comes late is told of when it says something else than was given out meanwhile: who asks anew for each that is told comes to an end', async () => {
  const host = mockHost()
  orcaLists(host, [])
  let release!: () => void
  const asked = await mount(host, 30)
  /** Asks while Orca is slow, and has Orca answer after that. */
  const askLate = async (answer: (resolve: (list: object) => void, reject: (error: Error) => void) => void) => {
    host.respond('agent.listSessions', () => new Promise<object>((resolve, reject) => { release = () => answer(resolve, reject) }))
    const { orca } = await asked.sessions.list()
    release()
    await new Promise((resolve) => setTimeout(resolve, 10))
    return [orca.kind, asked.told]
  }
  const found = (more: boolean) => askLate((resolve) => resolve({ truncated: more, sessions: [] }))
  const failed = () => askLate((_, reject) => reject(hostError('action_failed', 'the scan stopped')))
  assert.deepEqual([await found(false), await found(false), await found(false)], [['reading', 1], ['listed', 1], ['listed', 1]])
  assert.deepEqual([await found(true), await found(true)], [['listed', 2], ['listed', 2]])
  assert.deepEqual([await failed(), await failed(), await failed()], [['listed', 3], ['failed', 3], ['failed', 3]], 'nor is it told again and again that it does not work')
})

test('tells when an agent is at something else, not with every step of it', async () => {
  const asked = await mount(mockHost())
  const step = (state: 'working' | 'waiting', sessionId?: string, paneKey = 'p') => asked.worker.emit('agent.status.changed', { workspaceId: 'here', paneKey, state, receivedAt: 1, ...(sessionId && { sessionId }) })
  for (let nth = 0; nth < 3; nth++) await step('working', 'a')
  assert.equal(asked.told, 1)
  await step('waiting', 'a')
  await step('working', 'b')
  await step('working')
  assert.equal(asked.told, 3, 'nobody knows whose the last one is')
  await step('working', 'b', 'q')
  assert.equal(asked.told, 4, 'that may be another agent, which calls its session the same')
})

test('that a chat has another session than before is told as such, as when it was taken back to something said before; that its agent is at something else is not (item 7)', async () => {
  const heard: unknown[] = []
  const chats: unknown[] = []
  const worker = await mountWorker({ default: (orca: OrcaWorkerApi) => { new OrcaSessions(orca, (another) => { chats.push(another?.chat); heard.push(another && [another.before, another.now, another.isAtRest, another.hasWorked]) }) } }, { host: mockHost() })
  const says = (sessionId: string, state: 'working' | 'done') => worker.emit('agent.status.changed', { workspaceId: 'here', paneKey: 'chat', state, receivedAt: 1, sessionId })
  await says('a', 'working')
  await says('a', 'done')
  await says('b', 'done')
  await says('b', 'working')
  assert.deepEqual(heard, [[null, 'a', false, true], undefined, ['a', 'b', true, true], undefined], 'also of one that was not heard of before: it can have been taken back while nobody listened')
  // As Orca writes it for a chat (1.4.320); a terminal's pane is called otherwise.
  const inPane = (paneKey: string) => worker.emit('agent.status.changed', { workspaceId: 'here', paneKey, state: 'done', receivedAt: 1, sessionId: 'c' })
  await inPane('structured-agent-session-5a973f61-acbf-4e02-90c9-f25b78075c55:0f0f0f0f-0000-4000-a000-000000000000')
  await inPane('9a1:2b3')
  assert.deepEqual(chats, [undefined, undefined, undefined, undefined, '5a973f61-acbf-4e02-90c9-f25b78075c55', undefined], 'and in which chat that is')
})

test('a chat at rest that Orca tells of once more may have got another name: that is told once its file has it, and once however often Orca says it (item 6)', async () => {
  const asked = await mount(mockHost(), undefined, 40)
  const says = (state: 'working' | 'done') => asked.worker.emit('agent.status.changed', { workspaceId: 'here', paneKey: 'p', state, receivedAt: 1, sessionId: 'a' })
  await says('working')
  await says('done')
  assert.equal(asked.told, 2)
  for (let nth = 0; nth < 3; nth++) await says('done')
  assert.equal(asked.told, 2, 'not before its file has it')
  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.equal(asked.told, 3)
})

test('says where a session is open: its workspace and its terminal, or that Orca names none; and nothing of one that is closed', async () => {
  const host = mockHost()
  orcaLists(host, [], { at: { a: 'working', b: 'done' }, chats: ['b'] })
  const { sessions } = await mount(host)
  assert.deepEqual(await Promise.all(['a', 'b', 'c'].map(async (sessionId) => {
    const { workspaceId, terminalId } = await sessions.whereIs({ workspaceId: null, agent: 'codex', sessionId }) ?? {}
    return [workspaceId, terminalId]
  })), [['here', 't-a'], ['here', null], [undefined, undefined]])
})

test('two agents that call a session the same are told apart; the two versions of OpenCode count as one, and one that Orca names no agent for may be any', async () => {
  const host = mockHost()
  orcaLists(host, [['same', 'codex'], ['same', 'claude'], ['oc', 'opencode'], ['x', 'droid']].map(([sessionId, agent]) => ({ sessionId, agent })))
  const at = (terminalId: string, agent: string | null, state: 'working' | 'waiting' | 'done', sessionId: string) => ({ terminalId, title: null, agent, state, stateStartedAt: 1, sessionId })
  host.respond('agents.list', { agents: [at('t1', 'codex', 'working', 'same'), at('t2', 'opencode2', 'done', 'oc'), at('t3', null, 'waiting', 'x')] })
  const { sessions } = await mount(host)
  assert.deepEqual((await sessions.list()).sessions.map(({ agent, state }) => [agent.kind, state]), [['codex', 'working'], ['claude', 'closed'], ['opencode', 'idle'], ['droid', 'waiting']])
  const terminalOf = async (agent: string, sessionId: string) => (await sessions.whereIs({ workspaceId: null, agent, sessionId }))?.terminalId
  assert.deepEqual([await terminalOf('codex', 'same'), await terminalOf('claude', 'same'), await terminalOf('opencode', 'oc'), await terminalOf('droid', 'x')], ['t1', undefined, 't2', 't3'])
})
