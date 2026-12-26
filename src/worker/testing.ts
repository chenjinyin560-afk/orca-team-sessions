/** For tests of the worker: asked as the panel that is open, and its answers read the short way, as what was asked for or an error with the words. */
import { setTimeout as sleep } from 'node:timers/promises'
import type { PluginRequestArgs, PluginRequestOutput, PluginRequests } from 'orca'
import type { HostResult } from 'orca/host'
import { assert, mountWorker, type MockHost, type MountWorkerOptions, type TestWorker, type WorkerModule } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { KEY as NAME_OF_THIS_ORCA } from '../cli/orca-name'
import type { Answer, Job, Trouble, ValueOf, Work, WorkResult } from '../protocol'
import { PANEL } from '../show-panel'

/** What the worker said when it did not do what it was asked: `kind` is the kind of trouble. */
export class Refused extends Error {
  readonly kind: Trouble

  constructor(kind: Trouble, text: string) {
    super(text)
    this.kind = kind
  }
}

type Value<K extends keyof PluginRequests> = ValueOf<PluginRequestOutput<K>>
type What<K extends Work['kind']> = Omit<Extract<Work, { kind: K }>, 'kind' | 'title'>
/**
 * `request` gives the value or throws `Refused`; `answer` gives the answer as the panel gets it. `finish` begins what takes
 * long, reads what became of it as this person does, and gives that or throws `Refused`; of a message it always says how it went.
 */
export type PlainWorker = Omit<TestWorker, 'request'> & {
  request<K extends keyof PluginRequests>(name: K, ...args: PluginRequestArgs<K>): Promise<Value<K>>
  answer<K extends keyof PluginRequests>(name: K, ...args: PluginRequestArgs<K>): Promise<PluginRequestOutput<K>>
  finish<K extends Work['kind']>(kind: K, what: What<K>): Promise<WorkResult[K]>
  /** Asks as a program does that is no panel, such as `orca plugin dev request`. */
  asProgram(name: string, input?: unknown): Promise<unknown>
}

/** Asks the worker as the panel that is open, which says so when the worker wants to know: see `KnownPanels`. */
export function asPanel(worker: TestWorker): (name: string, input?: unknown) => Promise<unknown> {
  const ask = (name: string, input?: unknown) => (worker.request as (name: string, input: unknown, caller: { panel: string }) => Promise<unknown>)(name, input, { panel: PANEL })
  let heard = 0
  const hear = () => {
    for (; heard < worker.posts.length; heard++) {
      const { event, payload } = worker.posts[heard]
      if (event === 'cli.hello') void ask('cli.greet', payload)
    }
  }
  return async (name, input) => {
    const hearing = setInterval(hear, 10)
    try {
      return await ask(name, input)
    } finally {
      clearInterval(hearing)
    }
  }
}

export async function mountPlain(module: WorkerModule, options?: MountWorkerOptions): Promise<PlainWorker> {
  const worker = await mountWorker(module, options)
  const ask = asPanel(worker)
  const answer = async (name: string, input?: unknown) => {
    const got = await ask(name, input) as Answer<unknown>
    // Orca refuses an answer that has anything but JSON in it, such as a property that is undefined; this stand-in does not.
    assert.deepEqual(got, JSON.parse(JSON.stringify(got)), `${name} answered with something that is not JSON`)
    return got
  }
  const request = async (name: string, input?: unknown) => {
    const got = await answer(name, input)
    if (!got.ok) throw new Refused(got.kind, got.text)
    return got.value
  }
  /** Whoever began the same thing meanwhile waits for the same end. */
  const ends = new Map<string, Promise<Job>>()
  const endOf = async (id: string): Promise<Job> => {
    for (;;) {
      const job = (await request('jobs.list') as Job[]).find((one) => one.id === id)
      if (!job) throw new Error('What was begun is not in the list any more')
      if (job.state !== 'running') {
        await request('jobs.dismiss', { id, takenBack: true })
        return job
      }
      await sleep(20)
    }
  }
  const finish = async (kind: Work['kind'], what: object) => {
    const { id } = await request('jobs.start', { kind, title: '', ...what }) as Job
    const end = ends.get(id) ?? endOf(id)
    ends.set(id, end)
    const { state, result, failure } = await end
    if (state === 'failed' && kind !== 'say') throw new Refused(failure!.kind, failure!.text)
    return result
  }
  return new Proxy(worker, {
    get(target, key) {
      if (key === 'request') return request
      if (key === 'answer') return answer
      if (key === 'finish') return finish
      if (key === 'asProgram') return (name: string, input?: unknown) => (target.request as (name: string, input?: unknown) => Promise<unknown>)(name, input)
      const value = Reflect.get(target, key) as unknown
      return typeof value === 'function' ? value.bind(target) : value
    }
  }) as unknown as PlainWorker
}

/** What the plugin keeps in Orca's storage, but for the four signs by which this Orca is told from another one: these say nothing of anybody, and stay when a login goes. */
export function keptBy(host: MockHost): Record<string, unknown> {
  const { [NAME_OF_THIS_ORCA]: _, ...kept } = host.data().storage
  return kept
}

/** What Orca stores for a plugin, for a part of the worker alone. It refuses a value that is too large, as Orca does; `isFull`: it takes nothing more. */
export function storageLikeOrcas(): { state: { kept: Map<string, string>; isFull: boolean }; orca: OrcaWorkerApi } {
  const kept = new Map<string, string>()
  const state = { kept, isFull: false }
  const storage = {
    keys: async () => [...kept.keys()],
    get: async (key: string) => (kept.has(key) ? JSON.parse(kept.get(key)!) as unknown : null),
    set: async (key: string, value: unknown) => {
      const text = JSON.stringify(value)
      if (state.isFull || Buffer.byteLength(text) > 256 * 1024) throw new Error('value exceeds 262144 bytes')
      kept.set(key, text)
    },
    delete: async (key: string) => void kept.delete(key)
  }
  return { state, orca: { storage, log: () => {} } as unknown as OrcaWorkerApi }
}

type InHistory = HostResult<'agent.listSessions'>['sessions'][number]
type At = HostResult<'agents.list'>['agents'][number]['state']

/**
 * Has Orca list these agents' sessions on this computer. `at`: what the agents are at, by session, that run in the
 * workspace `here`, each in a terminal but for those in `chats`; Orca says of the other workspaces that nothing is open in
 * them, or that they are on another computer.
 */
export function orcaLists(host: MockHost, sessions: Partial<InHistory>[], { at = {}, chats = [], truncated = false }: { at?: Record<string, At>; chats?: string[]; truncated?: boolean } = {}): void {
  const workspace = (id: string, hostId: string, state: 'active' | 'inactive') => ({ id, kind: 'worktree', name: id, path: `/${id}`, branch: 'main', hostId, status: { state, unread: false, terminalCount: state === 'active' ? 1 : 0, lastActivityAt: null } })
  host.respond('workspace.list', { truncated: false, workspaces: [workspace('here', 'local', 'active'), workspace('closed', 'local', 'inactive'), workspace('there', 'ssh:box', 'active')] })
  host.respond('agents.list', { agents: Object.entries(at).map(([sessionId, state]) => ({ terminalId: chats.includes(sessionId) ? null : `t-${sessionId}`, title: null, agent: null, state, stateStartedAt: 1, sessionId })) })
  host.respond('agent.listSessions', {
    truncated, sessions: sessions.map((session, nth) => ({
      sessionId: `s${nth}`, agent: 'codex', title: `第 ${nth + 1} 个`, workspaceId: null, hostId: 'local', branch: null, createdAt: null, updatedAt: Date.now() - nth * 60_000, messageCount: 4, totalTokens: 100, running: false, ...session
    }))
  })
}
