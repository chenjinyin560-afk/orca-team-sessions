/**
 * For tests of 飞书项目 at the worker: a made-up Feishu with a stand-in for `meegle` in the PATH, signed in as 小李, and
 * around the parts that are tested what the rest of the plugin would be. Nothing here is asked of the real one.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fakeFeishu, LI, SPACE } from '../../../test/fake-meegle.mjs'
import type { Handing, Place, Ready } from '../../hand-to-session'
import { storageLikeOrcas } from '../../worker/testing'
import { FeishuProject, type Given } from './project'
import type { DefectRef } from './protocol'
import type { ToolCode, ToolError } from './tool'

/** What the team server says to a request; what it throws, the worker gets. */
type Server = (method: string, path: string, body: any) => unknown

export type Here = {
  folder: string
  feishu: ReturnType<typeof fakeFeishu>
  meegle: ReturnType<ReturnType<typeof fakeFeishu>['install']>
  /** What Orca has stored for the plugin. */
  kept: Map<string, string>
  logs: string[]
  /** What the panel was told of. */
  told: string[]
  /** What was asked of the team server, less the word before each path. */
  asked: { method: string; path: string; body: any }[]
  server: Server
  /** What each session is at, by its name in the agent's files; one that is not named rests. */
  states: Record<string, string>
  /** What went to a session, or into the box; `into` says what becomes of it there. */
  handed: Handing[]
  into: (what: Handing, claim?: () => Promise<void>) => Ready | Promise<Ready>
  /** What is found out later of one of which nobody knew whether it got in. */
  became: 'in' | 'lost' | null
  given: Given
  /** As it is when Orca is started anew: only what is kept is known. */
  begin(): FeishuProject
  ref(number: string): DefectRef
  /** Waits until it is so. */
  until<T>(check: () => T | Promise<T>): Promise<NonNullable<T>>
  end(): void
}

/** What went wrong, by its kind; `words`: and what it says. */
export const failsAs = (code: ToolCode, words = /./) => (error: unknown): boolean => (error as ToolError).code === code && words.test((error as Error).message)

const AT = '/api/feishu/project/'
export const readyFrom = (what: Handing, about: Partial<Ready> = {}): Ready => {
  const { into: _, send: __, along = [], ...rest } = what
  return { ...rest, along, id: 'box-1', at: 1, goes: { to: 'place', place: PLACE }, state: 'sent', ...about }
}
export const PLACE: Place = { agent: { kind: 'claude', name: 'Claude' }, title: '修登录', session: { workspaceId: 'w1', agent: 'claude', sessionId: 's1' }, hostId: 'h1' }

export function feishuHere(as: string | null = LI): Here {
  const folder = mkdtempSync(path.join(tmpdir(), 'feishu-here-'))
  const [home, at] = ['home', 'feishu'].map((name) => path.join(folder, name))
  for (const one of [home, at]) mkdirSync(one)
  const before = { PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }
  const feishu = fakeFeishu(at)
  const meegle = feishu.install(home, as)
  Object.assign(process.env, { PATH: `${meegle.path}${path.delimiter}${before.PATH}`, HOME: home, USERPROFILE: home })
  const { state, orca } = storageLikeOrcas()
  const here: Here = {
    states: {}, folder, feishu, meegle, kept: state.kept, logs: [], told: [], asked: [], handed: [],
    server: (_, name) => (name === 'work/of' ? [] : {}),
    into: (what) => readyFrom(what), became: null,
    given: null as unknown as Given,
    begin: () => new FeishuProject(here.given),
    ref: (number) => ({ space: SPACE.key, number }),
    async until(check) {
      for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 20))) {
        const found = await check()
        if (found) return found as never
      }
      throw new Error(`Did not happen: ${check}`)
    },
    end() {
      Object.assign(process.env, before)
      rmSync(folder, { recursive: true, force: true })
    }
  }
  const call = async (method: string, where: string, body?: unknown) => {
    const name = where.replace(AT, '').replace(/\?.*$/, '')
    here.asked.push({ method, path: name, body })
    return here.server(method, where.startsWith(AT) ? name : where, body)
  }
  here.given = {
    orca: {
      ...orca, log: (line: string) => here.logs.push(line), panels: { handle: () => {}, post: () => {} },
      host: { call: async (method: string) => (method === 'workspace.list' ? { workspaces: [{ id: 'w1', name: 'web', path: '/w1', hostId: 'local', kind: 'worktree', branch: 'main' }], truncated: false } : {}) }
    },
    team: { status: { me: { id: 'li', name: '小李', isAdmin: false }, online: true, blocks: ['feishu'] }, hostId: 'h1', link: { call }, tell: () => {}, whenLoginEnds: () => {}, askOwn: async ({ sourceId }: { sourceId: string }) => ({ state: here.states[sourceId] ?? 'idle' }) },
    last: { forgetPart: () => {} },
    computers: { allSessions: async () => ({ sessions: [] }), hostIds: async () => new Map([['local', 'h1']]), list: async () => [] },
    hands: {
      hand: async (what: Handing, claim?: () => Promise<void>) => {
        here.handed.push(what)
        return here.into(what, claim)
      },
      drop: async (id: string) => void here.handed.push({ about: `dropped ${id}`, title: '', words: '' }), prepares: () => {}, whenSent: () => {}, placeOf: () => null, list: () => [], whatBecame: async () => here.became
    },
    tell: (about?: string) => here.told.push(about ?? '')
  } as unknown as Given
  if (homedir() !== home) throw new Error('The tests would touch the files of whoever runs them')
  return here
}
