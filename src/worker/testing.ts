/** For tests of the worker: its answers read the short way, as what was asked for or an error with the words. */
import type { PluginRequestArgs, PluginRequestOutput, PluginRequests } from 'orca'
import type { HostResult } from 'orca/host'
import { assert, mountWorker, type MockHost, type MountWorkerOptions, type TestWorker, type WorkerModule } from 'orca/testing'
import type { Answer, Trouble, ValueOf } from '../protocol'

/** What the worker said when it did not do what it was asked: `kind` is the kind of trouble. */
export class Refused extends Error {
  readonly kind: Trouble

  constructor(kind: Trouble, text: string) {
    super(text)
    this.kind = kind
  }
}

type Value<K extends keyof PluginRequests> = ValueOf<PluginRequestOutput<K>>
/** `request` gives the value or throws `Refused`; `answer` gives the answer as the panel gets it. */
export type PlainWorker = Omit<TestWorker, 'request'> & {
  request<K extends keyof PluginRequests>(name: K, ...args: PluginRequestArgs<K>): Promise<Value<K>>
  answer<K extends keyof PluginRequests>(name: K, ...args: PluginRequestArgs<K>): Promise<PluginRequestOutput<K>>
}

export async function mountPlain(module: WorkerModule, options?: MountWorkerOptions): Promise<PlainWorker> {
  const worker = await mountWorker(module, options)
  const answer = async (name: string, input?: unknown) => {
    const got = await (worker.request as (name: string, input?: unknown) => Promise<Answer<unknown>>)(name, input)
    // Orca refuses an answer that has anything but JSON in it, such as a property that is undefined; this stand-in does not.
    assert.deepEqual(got, JSON.parse(JSON.stringify(got)), `${name} answered with something that is not JSON`)
    return got
  }
  const request = async (name: string, input?: unknown) => {
    const got = await answer(name, input)
    if (!got.ok) throw new Refused(got.kind, got.text)
    return got.value
  }
  return new Proxy(worker, {
    get(target, key) {
      if (key === 'request') return request
      if (key === 'answer') return answer
      const value = Reflect.get(target, key) as unknown
      return typeof value === 'function' ? value.bind(target) : value
    }
  }) as unknown as PlainWorker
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
