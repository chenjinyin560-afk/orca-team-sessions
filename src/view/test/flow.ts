/**
 * For tests of whole flows: the panel's page with the real worker behind it, a real team server and, in the worker, the
 * real program that reads sessions. Only Orca is a stand-in. Time is real here, so these wait for what they expect.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { mockHost, mountWorker, type MockHost, type TestWorker } from 'orca/testing'
import { ServerLink } from '../../../host/link.mjs'
import { createApp } from '../../../server/app.mjs'
import { Store } from '../../../server/store.mjs'
import { startProxy } from '../../../test/stand-ins.mjs'
import type { Change } from '../../protocol'
import * as main from '../../worker'
import { asPanel } from '../../worker/testing'
import { realClock } from '../clock'
import { open, settle, type Page, type TestClock } from './kit'

export const SESSION = '11111111-2222-4333-8444-555555555555'

export type Flow = {
  page: Page
  worker: TestWorker
  /** Asks the worker as the panel does, for what the test wants to know or to have done beside it. */
  ask(name: string, input?: unknown): Promise<unknown>
  host: MockHost
  /** The address the worker is told: something stands between it and the server, to break the connection with. */
  server: string
  /** The server cannot be reached from this Orca any more, and what was connected is cut. Colleagues still reach it. */
  away(): void
  back(): void
  /** What becomes of a request of this Orca's by its path, as `treat` in test/stand-ins.mjs has it, until it is told otherwise; null: nothing any more. */
  treat(how: ((path: string) => number | 'hang' | 'lose' | null | Promise<null>) | null): void
  store: Store
  /** The first one in the team, an administrator, who is somewhere else. */
  boss: ServerLink
  /** A code to join with. */
  invite(): Promise<string>
  /** Someone else in the team, somewhere else. */
  colleague(name: string): Promise<ServerLink>
  /** Opens the panel anew, as after the sidebar showed something else. */
  reopen(): Promise<Page>
  /** Orca is closed and opened again: worker and panel begin anew, with what is stored. */
  restart(): Promise<Page>
  close(): Promise<void>
}

/** Waits until it is so; says what was on screen when it never was. */
export async function until<T>(check: () => Promise<T> | T, page?: Page): Promise<NonNullable<T>> {
  for (const end = Date.now() + 8_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 40))) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}${page ? `\nOn screen: ${page.text()}` : ''}`)
}

const waiting: TestClock = { ...realClock, tick: (ms) => new Promise((resolve) => setTimeout(resolve, ms)).then(settle) }

/** A team server with its first member, an Orca in which nobody has joined yet with one session in its owner's files, and the panel open in it. */
export async function openFlow(): Promise<Flow> {
  const root = mkdtempSync(path.join(tmpdir(), 'team-sessions-flow-'))
  const [home, web] = [path.join(root, 'ann'), path.join(root, 'ann', 'web')]
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  mkdirSync(web, { recursive: true })
  const folder = path.join(home, '.claude', 'projects', web.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(folder, { recursive: true })
  const record = { type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd: web, sessionId: SESSION, version: '1', message: { role: 'user', content: '修登录' } }
  writeFileSync(path.join(folder, `${SESSION}.jsonl`), `${JSON.stringify(record)}\n`)
  // The worker must not touch this person's own files.
  process.env.HOME = process.env.USERPROFILE = home
  delete process.env.CLAUDE_CONFIG_DIR
  // Nor may it find an Orca that is installed here.
  process.env.ORCA_APP_RESOURCES_PATH = path.join(root, 'orca')

  const store = new Store(':memory:')
  const app = createApp({ store, setupCode: 'setup' })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const direct = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  const proxy = await startProxy(direct)
  const join = async (name: string, code: string) => new ServerLink({ server: direct, token: (await new ServerLink({ server: direct, token: '' }).call('POST', '/api/join', { name, code })).token })
  const boss = await join('老板', 'setup')
  const invite = async () => (await boss.call('POST', '/api/invites', { self: false })).code as string
  const host = mockHost({ results: { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': { truncated: false, workspaces: [] } } })
  let worker = await mountWorker(main, { host })
  let ask = asPanel(worker)
  const storage: Record<string, unknown> = {}
  let told = 0
  let page: Page
  let isOpening = false
  const opened = async () => {
    [told, isOpening] = [worker.posts.length, true]
    page = await open({ clock: waiting, storage, worker: ask })
    isOpening = false
    return page
  }
  // What the worker posts reaches the page that is open, as in Orca; what it posts while one is being opened, that one, and not the one that was closed.
  const passing = setInterval(() => {
    if (isOpening) return
    for (; told < worker.posts.length; told++) {
      const { event, payload } = worker.posts[told]
      if (event === 'changed') void page?.post(payload as Change)
    }
  }, 20)
  const flow: Flow = {
    page: await opened(), worker, ask, host, server: proxy.server, store, boss, invite,
    away() {
      proxy.treat = () => 502
      app.server.closeAllConnections()
    },
    back() {
      proxy.treat = () => null
    },
    treat(how) {
      proxy.treat = how ?? (() => null)
    },
    colleague: async (name) => join(name, await invite()),
    async reopen() {
      page.close()
      flow.page = await opened()
      return flow.page
    },
    async restart() {
      page.close()
      await worker.deactivate()
      worker = await mountWorker(main, { host })
      ask = asPanel(worker)
      Object.assign(flow, { worker, ask })
      flow.page = await opened()
      return flow.page
    },
    async close() {
      clearInterval(passing)
      page.close()
      await worker.deactivate()
      proxy.end()
      await app.stop()
      rmSync(root, { recursive: true, force: true })
    }
  }
  return flow
}
