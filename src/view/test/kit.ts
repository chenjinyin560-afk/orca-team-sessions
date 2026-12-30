/**
 * For tests of the panel: a page that is not drawn (happy-dom), a stand-in for Orca in it whose worker answers what the
 * test says, a clock that the test moves, and hands to press things with. The steps are the ones the prototype was
 * tried with: click, type, enter, tick.
 */
import { isDeepStrictEqual } from 'node:util'
import { Window } from '../../../node_modules/happy-dom/lib/index.js'
import type { OrcaFrameApi } from 'orca/frame'
import { OTHERS } from '../../../host/agents.mjs'
import { agentOf, CLAUDE, sourceIdOf } from '../../agents'
import { LastRead } from '../../last-read'
import type { Answer, Change, Colleague, Computer, Failure, InstalledAgent, Job, ListedSession, OlderList, Opening, OwnList, Session, Status, TeamView, Trouble } from '../../protocol'
import type { Noted } from '../../reports/protocol'
import type { Clock } from '../clock'
import { start, type Panel } from '../main'
import './elements'

/** Orca lets a panel ask this often in this long; beyond that it refuses, as it does whatever is larger than so many bytes. */
const [ASKS, IN, MOST_BYTES] = [120, 10_000, 64 * 1024]

/** How large a message is, by Orca's own count (`structuredCloneMessageBytes`), as far as there is only JSON in it. */
function bytesOf(value: unknown): number {
  if (typeof value === 'string') return Buffer.byteLength(value)
  if (typeof value === 'number') return 8
  if (typeof value !== 'object' || value === null) return 1
  if (Array.isArray(value)) return value.reduce<number>((sum, one) => sum + 4 + bytesOf(one), 8)
  return Object.entries(value).reduce((sum, [key, one]) => sum + 4 + Buffer.byteLength(key) + bytesOf(one), 0)
}
const refusal = (code: string, retryAfterMs?: number) => Object.assign(new Error(code), { code, retryAfterMs })

export const fail = (kind: Trouble, text: string): Failure => ({ ok: false, kind, text })

/** What the worker answers to a request: a value, a failure, or a function of what was asked that gives either; it may be a promise. `shell.openExternal`: what Orca says about opening an address. */
export type Answers = Record<string, unknown>

export type TestClock = Clock & {
  /** Moves the time on, and does what was to be done by then, in its order. */
  tick(ms: number): Promise<void>
}

/** What the tests take for now: noon on this computer, so that today and yesterday are the same days in every time zone. */
export const NOON = new Date(2026, 11, 23, 12, 0, 0).getTime()

export function testClock(from = NOON): TestClock {
  let now = from
  let waiting: { at: number; work: () => void }[] = []
  const later = (ms: number, work: () => void) => {
    const entry = { at: now + ms, work }
    waiting.push(entry)
    return () => { waiting = waiting.filter((one) => one !== entry) }
  }
  return {
    now: () => now,
    later,
    wait: (ms) => new Promise((resolve) => later(ms, resolve)),
    async tick(ms) {
      const end = now + ms
      for (;;) {
        const next = waiting.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at)[0]
        if (!next) break
        waiting = waiting.filter((one) => one !== next)
        now = Math.max(now, next.at)
        next.work()
        await settle()
      }
      now = end
      await settle()
    }
  }
}

/** Lets everything that is ready go on: answers that have arrived, and what is drawn from them. */
export const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Unfolds every place in 我的, of which only the first is open to begin with. */
export const unfold = ({ root }: Page): void => { for (const head of root.querySelectorAll<HTMLElement>('.left .u-fold[aria-expanded=false]')) head.click() }

/** Presses one of the choices behind 筛选, which stays open for the next one, as it does for a person: `by` is the head that it stands under. */
export async function narrow({ root }: Page, by: '谁的' | '项目' | '哪种 AI', name: string): Promise<void> {
  const choices = () => root.querySelector(`[role=dialog][aria-label=筛选] [aria-label="${by}"]`)
  if (!choices()) root.querySelector<HTMLElement>('.left [aria-haspopup=dialog]')!.click()
  await settle()
  const one = [...choices()?.querySelectorAll('button') ?? []].find((button) => wordsIn(button) === name)
  if (!one) throw new Error(`No “${name}” under “${by}”`)
  one.click()
  await settle()
}

/** An answer that the test lets arrive when it chooses. */
export function held<T>() {
  let release!: (value: T) => void
  const answer = new Promise<T>((resolve) => { release = resolve })
  return { answer, release }
}

export type Step = { click: string } | { type: [what: string, text: string] } | { enter: string } | { key: [what: string, key: string] } | { tick: number }

export type Page = {
  panel: Panel
  root: HTMLElement
  clock: TestClock
  /** Every request to the worker, in order. */
  asked: [name: string, input: unknown][]
  /** What it told of itself that went wrong; those are not among `asked`. */
  noted: Noted[]
  answers: Answers
  /** What the plugin's storage holds. */
  storage: Record<string, unknown>
  /** What went wrong in the page: an error thrown while drawing or in a handler. */
  errors: string[]
  /** How often Orca refused a request because the panel asked too often. */
  refused: number
  /** The addresses Orca was asked to open outside. */
  links: string[]
  /** Whether the keys that are pressed come to the panel; once Orca has brought a terminal to the front, they do not. */
  hasKeys: boolean
  last(name: string): unknown
  count(name: string): number
  /** The words on screen, with one space where elements meet. */
  text(): string
  shows(words: string | RegExp): boolean
  /** By a CSS selector (starting with #, . or [), else the thing to press whose words are these, else whose words contain them. */
  find(what: string): HTMLElement | null
  click(what: string): Promise<void>
  type(what: string, text: string): Promise<void>
  /** A key in a field or on a row; Enter by default. */
  key(what: string, key?: string, how?: { ctrlKey?: boolean; shiftKey?: boolean }): Promise<void>
  /** A key where the focus is: on the page itself where nothing has it. @returns whether the panel took it for something */
  press(key: string, how?: { ctrlKey?: boolean; shiftKey?: boolean }): Promise<boolean>
  choose(what: string, value: string): Promise<void>
  /** The worker tells that something changed. */
  post(change: Change): Promise<void>
  tick(ms: number): Promise<void>
  /** The sidebar shows something else, or the panel again: the page goes on, and Chromium says that it is hidden, or not any more. */
  putAway(isAway: boolean): Promise<void>
  run(steps: Step[]): Promise<void>
  close(): void
}

/** What can be pressed: buttons, and rows that open something. */
export const PRESSABLE = 'button, [role=button], select'

const wordsOf = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim()

function read(node: Node): string {
  let words = ''
  for (const child of node.childNodes) words += child.nodeType === 3 ? child.textContent : child.nodeType === 1 ? ` ${read(child)} ` : ''
  return words
}

/** The words under a node as a person reads them: what one element says stays together, and elements are a space apart. */
export const wordsIn = (node: Node) => read(node).replace(/\s+/g, ' ').trim()

/** What an element is and what it says, in a few words. */
export const nameOf = (element: HTMLElement): string => (
  `${element.tagName.toLowerCase()} “${(element.getAttribute('aria-label') ?? wordsIn(element)).slice(0, 40)}”${element.dataset.key ? ` ${element.dataset.key}` : ''}`
)

/**
 * '' while the focus is on `wanted`, otherwise what has it. No test compares elements themselves: where two differ, the
 * whole page that hangs on them is written down, and the test runs out of memory before it says what is wrong.
 */
export function focusElsewhere({ root }: Page, wanted: Element | null): string {
  const now = root.ownerDocument.activeElement as HTMLElement | null
  return now === wanted ? '' : `the focus is on ${now ? nameOf(now) : 'nothing'}`
}

/** What a worker knows of the last time, with a storage of its own; handed from one page to the next, Orca runs on while the panel is closed. */
export function lastReadBy(storage = new Map<string, unknown>()): LastRead {
  return new LastRead({
    log: () => {}, panels: { handle: (_name: string, handler: unknown) => handler },
    storage: { keys: async () => [...storage.keys()], get: async (key: string) => storage.get(key) ?? null, set: async (key: string, value: unknown) => void storage.set(key, value), delete: async (key: string) => void storage.delete(key) }
  } as never, async () => ({ id: 'me' }))
}

/**
 * `worker`: a real worker to ask in the place of `answers`; it gets what the panel asks, and its answer goes to the panel as it is.
 * `isAway`: the panel opens out of sight, see `putAway`.
 */
export type Options = { answers?: Answers; storage?: Record<string, unknown>; clock?: TestClock; worker?: (name: string, input: unknown) => Promise<unknown>; isAway?: boolean; lastRead?: LastRead }

/** Opens the panel in a new page. `answers` are the worker's; see `sample` for ones to start from. */
export async function open({ answers = {}, storage = {}, clock = testClock(), worker, isAway = false, lastRead = lastReadBy() }: Options = {}): Promise<Page> {
  const window = new Window({ url: 'https://panel.test/' })
  const document = window.document as unknown as Document
  const globals = globalThis as { document?: Document; window?: unknown }
  globals.document = document
  document.body.innerHTML = '<div id="root"></div>'
  const root = document.getElementById('root')!
  const asked: Page['asked'] = []
  const noted: Noted[] = []
  const errors: string[] = []
  const links: string[] = []
  const listeners = new Set<(change: Change) => void>()
  const times: number[] = []
  // What it answered before, the worker knows as the real one does; a panel that opens in another page knows it by `lastRead`.
  const noting = lastRead.listening() as unknown as { panels: { handle(name: string, answer: () => unknown): (input: unknown) => Promise<unknown> } }
  let refused = 0
  let isClosed = false
  // Most tests are about the team's list, or go where they want to be; those of whole flows begin as a person does.
  if (!worker) storage.panel ??= { tab: 'team' }
  /** Counts as Orca does: every request and every use of the storage. A page that is closed asks for nothing. */
  const admit = async (method: string, params: object): Promise<void> => {
    if (isClosed) return new Promise(() => {})
    const now = clock.now()
    while (times.length > 0 && times[0] <= now - IN) times.shift()
    if (times.length >= ASKS) {
      refused++
      throw refusal('rate_limited', times[0] + IN - now)
    }
    times.push(now)
    if (bytesOf({ orca: 1, kind: 'req', id: times.length, method, params }) > MOST_BYTES) throw refusal('too_large')
  }
  /** Nor does it hear any more what it was still to be answered. */
  const heard = <T>(answer: T): T | Promise<T> => (isClosed ? new Promise(() => {}) : answer)
  const request = async (name: string, input?: unknown) => {
    await admit('plugin.request', { name, input })
    if (name === 'reports.note') {
      noted.push(input as Noted)
      return heard(worker ? await worker(name, input) : { ok: true, value: null })
    }
    if (name !== 'last.read') asked.push([name, input])
    else if (!worker) return heard({ ok: true, value: await lastRead.look((input as { those: { name: string; input?: unknown }[] }).those) })
    if (worker) return heard(await worker(name, input))
    const saidAs = name === 'computers.allSessions' && !(name in page.answers) ? 'computers.sessions' : name
    if (!(saidAs in page.answers)) throw Object.assign(new Error(`no handler for ${name}`), { code: 'unknown_method' })
    const answer = page.answers[saidAs]
    let value = await (typeof answer === 'function' ? answer(input) : answer)
    // A test that is not about other agents says which sessions Claude has there, and Orca has found no more.
    if (saidAs !== name && Array.isArray(value)) value = ownList(value.map((one) => ({ ...one, hostId: (input as { hostId: string }).hostId })))
    const whole = value && typeof value === 'object' && typeof (value as { ok?: unknown }).ok === 'boolean' ? value : { ok: true, value }
    return heard(await noting.panels.handle(name, () => whole)(input))
  }
  /** The session that is open in the panel has a name of its own in the storage, see kept.ts: a test calls it as the panel does. */
  const renamed = (key: string, value: unknown, from: string, to: string): unknown => {
    if (key !== 'panel' || !value || typeof value !== 'object' || !(from in value)) return value
    const { [from]: one, ...rest } = value as Record<string, unknown>
    return { ...rest, [to]: one }
  }
  const fake = {
    plugin: {
      request,
      on: (event: string, listener: (change: Change) => void) => {
        if (event !== 'changed') return { dispose: () => {} } // the worker behind this panel asks nothing of it
        listeners.add(listener)
        return { dispose: () => listeners.delete(listener) }
      }
    },
    storage: {
      keys: async () => { await admit('storage.keys', {}); return Object.keys(page.storage) },
      get: async (key: string) => { await admit('storage.get', { key }); return key in page.storage ? renamed(key, structuredClone(page.storage[key]), 'open', 'openHere') : null },
      async set(key: string, value: unknown) {
        await admit('storage.set', { key, value })
        if (!isDeepStrictEqual(value, JSON.parse(JSON.stringify(value)))) throw refusal('invalid_params') // such as a property that is undefined
        page.storage[key] = renamed(key, structuredClone(value), 'openHere', 'open')
      },
      delete: async (key: string) => { await admit('storage.delete', { key }); delete page.storage[key] }
    },
    shell: { openExternal: async (address: string) => { links.push(address); return page.answers['shell.openExternal'] ?? { opened: true } } }
  } as unknown as OrcaFrameApi
  const trap = (event: { error?: Error; reason?: Error; message?: string }) => errors.push(String(event.error?.stack ?? event.reason?.stack ?? event.message))
  window.addEventListener('error', trap as never)
  const onRejection = (reason: unknown) => errors.push(`unhandled: ${(reason as Error)?.stack ?? reason}`)
  process.on('unhandledRejection', onRejection)

  const find = (what: string): HTMLElement | null => {
    if (/^[#.[]/.test(what)) return root.querySelector<HTMLElement>(what)
    const all = [...root.querySelectorAll<HTMLElement>(`${PRESSABLE}, [role=tab], [role=radio], input, textarea`)]
    const named = (element: HTMLElement) => element.getAttribute('aria-label') ?? ''
    return all.find((element) => wordsOf(element) === what || named(element) === what)
      ?? all.filter((element) => wordsOf(element).includes(what)).sort((a, b) => wordsOf(a).length - wordsOf(b).length)[0] ?? null
  }
  const hide = (isHidden: boolean) => Object.defineProperty(document, 'hidden', { value: isHidden, configurable: true })
  const need = (what: string) => {
    const element = find(what)
    if (!element) throw new Error(`Nothing to press or fill in for “${what}”. On screen: ${page.text().slice(0, 600)}`)
    return element
  }
  const page: Page = {
    panel: undefined as unknown as Panel, root, clock, asked, noted, answers, storage, errors, links, hasKeys: false,
    get refused() { return refused },
    last: (name) => asked.findLast(([one]) => one === name)?.[1],
    count: (name) => asked.filter(([one]) => one === name).length,
    text: () => wordsIn(root),
    shows: (words) => (typeof words === 'string' ? page.text().includes(words) : words.test(page.text())),
    find,
    async click(what) {
      const element = need(what)
      if ((element as HTMLButtonElement).disabled) throw new Error(`“${what}” cannot be pressed now`)
      element.click()
      await settle()
    },
    async type(what, text) {
      const element = need(what) as HTMLInputElement
      element.value = text
      element.dispatchEvent(new window.Event('input', { bubbles: true }) as unknown as Event)
      await settle()
    },
    async key(what, key = 'Enter', how = {}) {
      need(what).dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...how }) as unknown as Event)
      await settle()
    },
    async press(key, how = {}) {
      const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...how }) as unknown as Event
      ;(document.activeElement ?? document.body).dispatchEvent(event)
      await settle()
      return event.defaultPrevented
    },
    async choose(what, value) {
      const element = need(what) as HTMLSelectElement
      element.value = value
      element.dispatchEvent(new window.Event('change', { bubbles: true }) as unknown as Event)
      await settle()
    },
    async post(change) {
      for (const listener of [...listeners]) listener(change)
      await settle()
    },
    tick: (ms) => clock.tick(ms),
    async putAway(isAway) {
      hide(isAway)
      document.dispatchEvent(new window.Event('visibilitychange') as unknown as Event)
      await settle()
    },
    async run(steps) {
      for (const step of steps) {
        if ('click' in step) await page.click(step.click)
        else if ('type' in step) await page.type(...step.type)
        else if ('enter' in step) await page.key(step.enter)
        else if ('key' in step) await page.key(...step.key)
        else await page.tick(step.tick)
      }
    },
    close() {
      isClosed = true
      page.panel.stop()
      process.off('unhandledRejection', onRejection)
      void window.happyDOM.close()
    }
  }
  document.hasFocus = () => page.hasKeys
  hide(isAway)
  page.panel = start(root, fake, clock)
  await page.panel.started
  await settle()
  return page
}

// ----- answers to start from -----

export const ann = { id: 'ann', name: '安' }
export const bob = { id: 'bob', name: '博' }
export const cat = { id: 'cat', name: '陈' }
export const nobody: Status = { me: null, server: '', online: false, problem: '', connects: true }
export const joined: Status = { me: { ...ann, isAdmin: false }, server: 'https://team.example.com', online: true, problem: '', connects: true }
export const admin: Status = { ...joined, me: { ...ann, isAdmin: true } }

/** A session of 博's that the team may write into; `about` says what differs. */
export function session(about: Partial<Session> = {}): Session {
  return {
    id: 's1', agent: CLAUDE, title: '修登录', owner: '博', ownerId: 'bob', project: 'web', remote: 'git.example.com/web', branch: 'main', state: 'idle', updatedAt: NOON - 3_600_000,
    visibility: 'team', role: 'edit', mine: false, canOpen: true, canEdit: true, preview: { from: 'agent', text: '通过了' }, messages: 12, composer: { kind: 'direct' }, ...about
  }
}

export const colleague = (person: { id: string; name: string }, about: Partial<Colleague> = {}): Colleague => ({ ...person, ...about })

export function teamView(about: Partial<TeamView> = {}): TeamView {
  return { people: [colleague(ann), colleague(bob), colleague(cat)], projects: ['web'], sessions: [session()], active: [], ...about }
}

/** What opening the panel answers; `team` may also be a failure, or a function of the filter that was asked for. */
export const opening = (status: Status = joined, team: Answer<TeamView> | TeamView | null = teamView(), jobs: Job[] = []): Opening => ({
  status, jobs, team: team === null || 'ok' in team ? team as Answer<TeamView> | null : { ok: true, value: team }
})

/** One of Claude's that the program on this computer has read. */
/** It works in the folder of its project. */
export const own = (about: Partial<ListedSession> = {}): ListedSession => ({ space: { name: about.project || 'web', folder: `/work/${about.project || 'web'}` }, id: 'own', agent: CLAUDE, hostId: 'h1', title: '我的会话', state: 'idle', updatedAt: NOON - 2 * 3_600_000, sharedId: null, visibility: 'private', project: 'web', composer: { kind: 'own' }, ...about })
export const CODEX = agentOf('codex')
/** One that Orca alone lists; it has a project where its folder is in one of Orca's workspaces. `id`: what its agent calls it. */
export const listed = ({ id = 'codex', agent = CODEX, ...about }: Partial<ListedSession> = {}): ListedSession => {
  const { composer: _, ...session } = own({ id: sourceIdOf(agent, id), agent, hostId: null, title: '修支付', messages: 8, state: agent === CLAUDE ? 'closed' : 'unknown', project: undefined, ...about })
  return session
}
/** What the worker answers about a computer's sessions; Orca has listed those of every agent unless `about` says otherwise. */
export const ownList = (sessions: ListedSession[], about: Partial<OwnList> = {}): OwnList => ({ sessions, agents: ['claude', ...OTHERS.filter((kind) => (about.others?.[kind]?.kind ?? 'read') === 'read')], others: { codex: { kind: 'read', unreadable: 0 } }, orca: { kind: 'listed', more: false }, ...about })
export const thisComputer: Computer = { place: 'local', hostId: 'h1', name: '笔记本（这台）', online: true }

export const installed: InstalledAgent[] = [{ kind: 'codex', name: 'Codex', isDefault: false }, { kind: 'claude', name: 'Claude', isDefault: true }]

/** What the worker says of a session whose row was unfolded. */
/**
 * A computer on which this person has used an agent for long: Orca lists the newest of these sessions and says that there
 * are more, and whoever asks for older ones gets those, from that of the last one on. `all`: the newest first.
 */
export const longHistory = (all: ListedSession[], listed = 200): Answers => ({
  'computers.allSessions': ownList(all.slice(0, listed), all.length > listed ? { orca: { kind: 'listed', more: true }, allSince: all[listed - 1].updatedAt + 1 } : {}),
  'computers.olderSessions': ({ before, limit }: { before: number; limit: number }): OlderList => {
    const older = all.filter(({ updatedAt }) => updatedAt < before)
    return { sessions: older.slice(0, limit), more: older.length > limit }
  }
})

/** The worker's answers for someone who has joined and sees one session of a colleague's. Orca does not go to it: so it opens in the panel, which most tests are about. */
export function sample(special: Answers = {}): Answers {
  return {
    'panel.open': opening(), 'team.status': joined, 'jobs.list': [], 'jobs.dismiss': null, 'session.leftBehind': { pictures: 0, cut: 0, hasEarlier: false },
    'computers.list': [thisComputer], 'computers.sessions': [own()], 'computers.olderSessions': { sessions: [], more: false }, 'session.page': { turns: [], before: null }, 'workspaces.agents': installed, 'orca-side.shown': { state: 'off' }, 'orca-side.open': fail('failed', 'Orca 还没有来连'), ...special
  }
}
