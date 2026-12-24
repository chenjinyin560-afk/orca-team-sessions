/** What the panel knows, and how it asks the worker for it. */
import { atom, plugin, read, set, type Atom, type PluginRequestArgs, type PluginRequestOptions, type PluginRequestOutput, type PluginRequests } from 'orca'
import type { Access, Answer, Change, ValueOf, Computer, Filter, LogEntry, Member, OwnSession, Page, Person, Rules, Session, SessionDetails, Status, Visit, WorkspaceChoice } from '../protocol'

/**
 * Whose access is being decided: a session on the server, or one that only is on a computer so far. `envMissing`: its
 * owner has to know before others see it that passwords may be left in it. `oldProgram`: nobody knows whether they are,
 * as the program on its computer is from before it looked.
 */
export type Sharing = { title: string; sharedId: string | null; hostId: string; sessionId: string; access: Access; visits?: Visit[]; envMissing?: boolean; oldProgram?: boolean }

export const status = atom<Status | null>(null)
export const tab = atom('tab', 'team', { persist: 'plugin' })
export const inSettings = atom(false)
/** What is being done right now; one thing at a time. */
export const doing = atom('')
export const problem = atom('')
export const news = atom('')
/** What went well but needs a second look, such as code that differs. */
export const caution = atom('')

export const people = atom<Person[]>([])
export const projects = atom<string[]>([])
export const filter = atom<Filter>({})
/** How many sessions the list asks for. */
export const PAGE = 40
const MANY = 200
export const listed = atom(PAGE)
export const sessions = atom<Session[] | null>(null)
/** The words the list on screen was searched for; what is typed and not yet searched for is not it. */
export const searchedFor = atom('')
/** Every session that is open somewhere, however long ago it was used: who waits for a person must not drop off the list. */
export const active = atom<Session[]>([])

export const computers = atom<Computer[] | null>(null)
/** The place of the computer whose sessions are listed. */
export const computer = atom<string | null>(null)
export const ownSessions = atom<OwnSession[] | null>(null)

export const reading = atom<SessionDetails | null>(null)
/** The session last asked for, and the page of it: answers about any other come too late. */
let wanted: string | null = null
let wantedPage: number | null = null
/** What was typed but not sent, by session. */
export const drafts = atom<Record<string, string>>('drafts', {})
/** The session whose draft was written on an earlier visit and not touched since. */
export const kept = atom<string | null>(null)
/** What this person sent into a session and the conversation does not show yet. */
export const sent = atom<Record<string, { text: string; at: number }[]>>({})
/** Whether the question before a session stops being shared is on screen. */
export const removing = atom(false)
export const page = atom<Page | null>(null)
/** Where the page on screen ends; null for the newest one, which stays up to date. */
export const pageBefore = atom<number | null>(null)
export const takingOver = atom<WorkspaceChoice[] | null>(null)
/** How many of the exchanges before the last one are listed. */
const EARLIER = 3
export const earlierShown = atom(EARLIER)
export const sharing = atom<Sharing | null>(null)

export const rules = atom<Rules | null>(null)
export const members = atom<Member[] | null>(null)
export const log = atom<LogEntry[]>([])
/** A code to pass on, and what it is for. */
export const invitation = atom<{ server: string; code: string; for: 'self' | 'colleague' | 'relogin' | 'return' } | null>(null)

/** A session that something was asked for in. */
type Place = { id: string; title: string }

/** By the time it is done, another session may be on screen. */
const about = (place: Place | undefined, text: string) => (place && !isOpen(place.id) ? `「${place.title}」：${text}` : text)
export function tell(text: string, place?: Place, warning = ''): void {
  set(news, about(place, text))
  set(caution, warning && about(place, warning))
}
/** Takes away what the last action led to, when it has been read. */
export const forget = () => tell('')

/** Does what a person asked for, one thing at a time, and shows what went wrong. */
export async function act(what: string, work: () => Promise<unknown>, place?: Place): Promise<void> {
  if (read(doing)) return
  set(doing, what)
  forget()
  await load(work, place)
  set(doing, '')
}

/** Reads what a view needs, without holding up what a person does meanwhile. */
export async function load(work: () => Promise<unknown>, place?: Place): Promise<void> {
  set(problem, '')
  try {
    await work()
  } catch (error) {
    set(problem, about(place, (error as Error).message))
  }
}

/** Longer than the worker may take, so that its own words arrive and not Orca's. */
const PATIENCE = 70_000

/** Asks the worker, which says in its answer what went wrong: here that is an error with its words, as it was before. */
export async function ask<K extends keyof PluginRequests>(name: K, ...[input, options]: PluginRequestArgs<K>): Promise<ValueOf<PluginRequestOutput<K>>> {
  const answer = await (plugin.request as (name: string, input: unknown, options: PluginRequestOptions) => Promise<Answer<never>>)(name, input, { timeoutMs: PATIENCE, ...options })
  if (!answer.ok) throw new Error(answer.text)
  return answer.value
}

/** Fills an atom; an answer that is overtaken by a newer question is dropped. */
function loader<T>(target: Atom<T>, ask: () => Promise<T>): () => Promise<void> {
  let newest = 0
  return async () => {
    const mine = ++newest
    const answer = await ask()
    if (mine === newest) set(target, answer)
  }
}

export const loadStatus = loader(status, () => ask('team.status'))
const loadListed = loader(sessions, async () => {
  const { search = '' } = read(filter)
  const found = await ask('sessions.list', { ...read(filter), limit: read(listed) })
  set(searchedFor, search)
  return found
})
const loadActive = loader(active, () => {
  const { ownerId, project } = read(filter)
  return ask('sessions.list', { ...(ownerId && { ownerId }), ...(project && { project }), running: true, limit: MANY })
})
export const loadSessions = () => Promise.all([loadListed(), loadActive()])
/** Requests carry JSON, which has no undefined. */
export function narrow(change: Filter): void {
  set(listed, PAGE)
  set(filter, Object.fromEntries(Object.entries({ ...read(filter), ...change }).filter(([, value]) => value !== undefined)))
}
export const loadPeople = loader(people, () => ask('team.people'))
const loadProjects = loader(projects, () => ask('sessions.projects'))
export const loadComputers = loader(computers, () => ask('computers.list'))
export const loadOwnSessions = loader(ownSessions, async () => {
  const all = read(computers) ?? []
  const chosen = all.find(({ place }) => place === read(computer)) ?? all.find((one) => one.online) ?? all[0]
  set(computer, chosen?.place ?? null)
  return chosen?.online && chosen.hostId ? ask('computers.sessions', { hostId: chosen.hostId }) : []
})
const loadRules = loader(rules, () => ask('team.rules'))
export const loadMembers = loader(members, () => ask('team.members'))
const loadLog = loader(log, () => ask('team.log'))

const plain = (text: string) => text.replace(/\s+/g, ' ').trim()
const WAIT_FOR_SENT = 10 * 60_000

/** What was sent is in the conversation by now, or its computer never said so. */
function forgetArrived(id: string, { turns }: Page): void {
  const said = new Set(turns.filter(({ from }) => from === 'person').map(({ text }) => plain(text)))
  const waiting = (read(sent)[id] ?? []).filter(({ text, at }) => !said.has(plain(text)) && Date.now() - at < WAIT_FOR_SENT)
  set(sent, { ...read(sent), [id]: waiting })
}

async function loadPage(id: string, before: number | null): Promise<void> {
  wantedPage = before
  try {
    const answer = await ask('session.page', { id, ...(before && { before }) })
    if (wanted !== id || wantedPage !== before) return
    set(page, answer)
    set(pageBefore, before)
    if (!before) forgetArrived(id, answer)
  } catch (error) {
    if (wantedPage === before) wantedPage = read(pageBefore)
    throw error
  }
}

const LOAD: Record<string, () => Promise<unknown>> = {
  team: () => Promise.all([loadSessions(), loadPeople(), loadProjects()]),
  mine: async () => {
    await loadComputers()
    await loadOwnSessions()
  },
  settings: () => Promise.all([loadComputers(), loadRules(), ...(read(status)?.me?.isAdmin ? [loadMembers(), loadPeople(), loadLog()] : [])])
}
const shown = () => (read(inSettings) ? 'settings' : read(tab) === 'mine' ? 'mine' : 'team')

export function openTab(value: string): void {
  wanted = null
  set(tab, value)
  set(inSettings, false)
  forget()
  void load(LOAD[shown()])
}

export function openSettings(): void {
  set(inSettings, true)
  forget()
  void load(LOAD.settings)
}

export function connectTo(place: string): void {
  void act(`connect ${place}`, async () => {
    await ask('computers.connect', { place }, { timeoutMs: 60_000 })
    await LOAD[shown()]()
  })
}

export async function openPanel(): Promise<void> {
  await load(async () => {
    await loadStatus()
    if (read(status)?.me) await Promise.all([loadPeople(), LOAD[shown()]()])
  })
}

/** Keeps what is on screen current. What cannot be read now is read after the next change. */
export async function refresh(change: Change): Promise<void> {
  const open = read(reading)
  const isNewest = open !== null && wantedPage === null
  try {
    const wasIn = Boolean(read(status)?.me)
    if (change.what === 'status') {
      await loadStatus()
      if (read(status)?.online) set(problem, '') // what failed while it was away is read again below
    }
    if (!read(status)?.me) return
    if (!wasIn) return await openPanel()
    if (isNewest && (change.what === 'status' || (change.what === 'items' && change.sessionId === open.id))) await loadPage(open.id, null)
    if (change.what === 'items' && !open && shown() === 'team') reloadListSoon()
    if (change.what === 'sessions') {
      if (open) await loadDetails(open.id)
      else if (shown() !== 'mine' || change.mine) await LOAD[shown()]()
    }
    if (change.what === 'computers' && !open && shown() !== 'team') await LOAD[shown()]()
  } catch {
    // The connection is gone; its return is a change, too.
  }
}

/** The list says what each session is at, and running sessions change every second: often enough is enough. */
const LIST_EVERY = 3_000
let listTimer: ReturnType<typeof setTimeout> | null = null

function reloadListSoon(): void {
  listTimer ??= setTimeout(() => {
    listTimer = null
    if (!read(reading) && shown() === 'team') void loadSessions().catch(() => {}) // the next change tries again
  }, LIST_EVERY)
}

async function loadDetails(id: string): Promise<void> {
  const details = await ask('session.get', { id })
  if (wanted !== id) return
  if (details) set(reading, details)
  else closeSession('这个会话已经停止共享')
}

/** Shows at once what the list already knows about it; the rest follows. */
export function openSession(session: { id: string } | Session): void {
  const { id } = session
  leaveSession()
  wanted = id
  forget()
  set(kept, read(drafts)[id] ? id : null)
  if ('title' in session) set(reading, session)
  void load(async () => {
    await loadDetails(id)
    if (wanted === id) await loadPage(id, null)
  })
}

export function turnPage(before: number | null): void {
  void load(() => loadPage(read(reading)!.id, before))
}

/** Nothing begun in one session may go on in the next. */
export function leaveSession(): void {
  wanted = null
  wantedPage = null
  set(reading, null)
  set(page, null)
  set(pageBefore, null)
  set(takingOver, null)
  set(removing, false)
  set(earlierShown, EARLIER)
}

export const isOpen = (id: string) => wanted === id

/** Opens the form at once; who there is to share with follows. */
export function openSharing(target: Sharing): void {
  forget()
  set(removing, false)
  set(sharing, target)
  void load(() => Promise.all([loadPeople(), loadRules()]))
}

export function closeSession(why = ''): void {
  leaveSession()
  openTab(read(tab))
  set(problem, why)
}

/** Opens who may see a session that is on the server, with who has been there. */
export function manageSharing(id: string): void {
  void act(`sharing ${id}`, async () => {
    const details = await ask('session.get', { id })
    if (!details) throw new Error('这个会话已经不在服务器上了')
    const { title, visibility, role, grants = [], visits, envMissing } = details
    const isPrivate = visibility === 'private'
    openSharing({ title, sharedId: id, hostId: '', sessionId: '', access: { visibility: isPrivate ? 'team' : visibility, role, grants }, visits, envMissing: isPrivate && envMissing })
  })
}
