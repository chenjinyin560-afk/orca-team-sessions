/**
 * Which of one's own sessions wait in Orca, and going to one: only to a terminal in which this very session waits at that
 * moment, as whoever comes there allows whatever is on screen. Orca is a stand-in. The numbers in brackets are those of the
 * reviews of the gaps on real computers: M2 the second, M3 the last one.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { afterEach, assert, beforeEach, hostError, mockHost, mountWorker, test, type MockHost } from 'orca/testing'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { OrcaSession } from './orca-sessions'
import { OrcaSessions } from './orca-sessions'
import type { Known } from './own-list'
import { joined } from './own-list'
import { WaitingInOrca } from './waiting-in-orca'

type Agent = { sessionId: string; terminalId: string | null; agent?: string; state?: string; title?: string }
let home: string
const before = { HOME: process.env.HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR }
beforeEach(() => {
  home = process.env.HOME = mkdtempSync(path.join(tmpdir(), 'waiting-in-orca-'))
  delete process.env.CLAUDE_CONFIG_DIR
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true })
})
afterEach(() => {
  Object.assign(process.env, before)
  rmSync(home, { recursive: true, force: true })
})

/**
 * Orca with these agents in its workspaces: `here` on this computer, `there` on one behind SSH, `ubuntu` in WSL. A function
 * may fail. `read`: the sessions here that a program can read; `shared`: those on the server.
 */
async function play(agents: Record<string, Agent[] | (() => never)>, { read = [] as string[], isAsked = true } = {}) {
  const host: MockHost = mockHost({ results: { 'terminal.focus': { focused: true }, 'workspace.open': { opened: true } } })
  const place = { here: 'local', there: 'ssh:box', ubuntu: 'wsl:Ubuntu' } as Record<string, string>
  const lists = { ...agents }
  host.respond('workspace.list', () => {
    if (!isAsked) throw hostError('action_failed', 'the list cannot be read')
    return { truncated: false, workspaces: Object.keys(lists).map((id) => ({ id, kind: 'worktree', name: id, path: `/${id}`, branch: 'main', hostId: place[id], status: { state: 'active', unread: false, terminalCount: 1, lastActivityAt: null } })) }
  })
  host.respond('agents.list', ({ workspaceId }: { workspaceId: string }) => {
    const there = lists[workspaceId]!
    return { agents: (typeof there === 'function' ? there() : there).map((one) => ({ title: null, agent: 'claude', state: 'blocked', stateStartedAt: 1, ...one })) }
  })
  let waiting!: WaitingInOrca
  const worker = await mountWorker({
    default(orca: OrcaWorkerApi) {
      const team = {
        hostId: 'h1', alsoHere: [],
        async aboutWaiting(sourceId: string) {
          if (!read.includes(sourceId)) throw new Error('这台电脑上没有它的记录')
          return { title: `读到的 ${sourceId}`, project: 'web', branch: 'main', updatedAt: 2, model: '', messages: 3, doing: { name: 'Bash', about: 'npm test' }, sharedId: null }
        }
      }
      const computers = {
        hostIds: async () => new Map([['local', 'h1'], ['ssh:box', 'h2']]),
        rows: async (hostId: string) => (from: Pick<Known, 'files' | 'untold'>, inOrca: OrcaSession[]) => joined({ hostId, ...from, shared: [], withSharing: (one) => ({ ...one, visibility: 'private' as const }) }, inOrca)
      }
      waiting = new WaitingInOrca(orca, team as never, new OrcaSessions(orca, () => {}), computers as never)
    }
  }, { host })
  return { host, waiting, lists, logs: worker.logs, focused: () => host.callsOf('terminal.focus') }
}
const TO_A = { agent: 'claude', sessionId: 'a' }
const refusalOf = (work: Promise<unknown>) => work.then(() => '', (error: Error) => error.message)

test('it goes to the terminal while the session waits there, and says so when it does not any more (M2)', async () => {
  const { waiting, lists, focused } = await play({ here: [{ sessionId: 'a', terminalId: 't1' }] })
  const at = { workspaceId: 'here', terminalId: 't1' }
  assert.equal(await refusalOf(waiting.goTo(at, TO_A)), '')
  assert.deepEqual(focused(), [{ terminalId: 't1' }])
  const over = '它在那里已经不等你了。到 Orca 里看一眼'
  for (const [what, now] of [
    ['another session waits in that terminal', [{ sessionId: 'b', terminalId: 't1' }]], ['it goes on working', [{ sessionId: 'a', terminalId: 't1', state: 'working' }]],
    ['it waits in another terminal', [{ sessionId: 'a', terminalId: 't2' }]], ['the terminal is closed', []], ['another agent calls its session the same', [{ sessionId: 'a', terminalId: 't1', agent: 'codex' }]]
  ] as [string, Agent[]][]) {
    lists.here = now
    assert.equal(await refusalOf(waiting.goTo(at, TO_A)), over, what)
  }
  assert.equal(focused().length, 1, 'nothing was brought to the front')
})

test('while that cannot be found out, nobody is led to whatever is in the terminal; the next press may find it out (M3-2)', async () => {
  const { waiting, lists, focused, logs } = await play({ here: () => { throw hostError('action_failed', 'timed out') } })
  const at = { workspaceId: 'here', terminalId: 't1' }
  assert.equal(await refusalOf(waiting.goTo(at, TO_A)), '没查到它还在不在等你，所以没有切过去。再试一次，或者到 Orca 里看一眼')
  assert.deepEqual(focused(), [])
  assert.ok(logs.some((line) => line.includes('timed out')), 'what Orca said is in the log')
  lists.here = [{ sessionId: 'a', terminalId: 't1' }]
  assert.equal(await refusalOf(waiting.goTo(at, TO_A)), '')
  assert.equal(focused().length, 1)
})

test('one that Orca names no terminal of is gone to by its workspace; where Orca does not go there, that is said (M2)', async () => {
  const { waiting, host } = await play({ here: [] })
  assert.equal(await refusalOf(waiting.goTo({ workspaceId: 'here', terminalId: null }, TO_A)), '')
  assert.deepEqual(host.callsOf('workspace.open'), [{ workspaceId: 'here' }])
  host.respond('workspace.open', () => { throw hostError('action_failed', 'no window') })
  assert.equal(await refusalOf(waiting.goTo({ workspaceId: 'here', terminalId: null }, TO_A)), 'Orca 没有切过去：no window。到 Orca 里看一眼')
})

test('those on every computer that this Orca reaches are listed, each with the way there; what one waits for is known of those here (M: 待办 left out what nobody shared)', async () => {
  const { waiting } = await play({
    here: [{ sessionId: 'a', terminalId: 't1' }, { sessionId: 'c', terminalId: null }, { sessionId: 'w', terminalId: 't3', state: 'working' }],
    there: [{ sessionId: 'b', terminalId: 't2', agent: 'codex', title: '开发机上的' }], ubuntu: [{ sessionId: 'u', terminalId: 't4', title: '虚拟机里的' }]
  }, { read: ['a'] })
  const { sessions, unsaid } = await waiting.list()
  assert.deepEqual(unsaid, [])
  const about = Object.fromEntries(sessions.map(({ id, title, hostId, isAt, ownId, onlyOn, doing }) => [id, { title, hostId, at: isAt?.terminalId, ownId, onlyOn, doing: doing?.about }]))
  assert.deepEqual(about, {
    a: { title: '读到的 a', hostId: 'h1', at: 't1', ownId: 'here a', onlyOn: undefined, doing: 'npm test' },
    c: { title: '没有标题', hostId: null, at: null, ownId: undefined, onlyOn: undefined, doing: undefined },
    'codex:b': { title: '开发机上的', hostId: null, at: 't2', ownId: undefined, onlyOn: 'h2', doing: undefined },
    u: { title: '虚拟机里的', hostId: null, at: 't4', ownId: undefined, onlyOn: undefined, doing: undefined }
  }, 'and not the one that works')
})

test('of one that its file tells of, too, it is said whether it waits in a chat or in a terminal, and of one that Orca names no place of, nothing', async () => {
  const { waiting } = await play({ here: [{ sessionId: 'a', terminalId: 't1' }, { sessionId: 'c', terminalId: null }] }, { read: ['a', 'c', 'mine'] })
  writeFileSync(path.join(home, '.claude', 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: 'mine', status: 'waiting', entrypoint: 'cli' }))
  const { sessions } = await waiting.list()
  assert.deepEqual(Object.fromEntries(sessions.map(({ id, inChat }) => [id, inChat])), { a: false, c: true, mine: undefined })
})

test('of a workspace that Orca says nothing of, it is said that nobody knows; when it says nothing at all, only what Claude notes itself is there, and with nothing it fails (M2, M3-5)', async () => {
  const one = await play({ here: [{ sessionId: 'a', terminalId: 't1' }], there: () => { throw hostError('action_failed') } })
  const { sessions, unsaid } = await one.waiting.list()
  assert.deepEqual([sessions.map(({ id }) => id), unsaid], [['a'], ['there']])

  const none = await play({ here: [] }, { isAsked: false, read: ['mine'] })
  await assert.rejects(none.waiting.list(), /the list cannot be read/) // that nothing waits would not be true
  writeFileSync(path.join(home, '.claude', 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: 'mine', status: 'waiting', entrypoint: 'cli' }))
  const claudes = await none.waiting.list()
  assert.deepEqual([claudes.sessions.map(({ id, isAt }) => [id, isAt]), claudes.unsaid], [[['mine', null]], null])
})
