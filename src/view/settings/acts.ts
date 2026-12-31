/**
 * What the settings know and do. Each block is read by itself: one that cannot be read says so in its place, and the
 * others are there. What is done there says that it goes on at its own button, and why it did not work where it was begun.
 */
import type { PageId } from '../shell/page'
import type { Answer, Computer, Failure, GoesWith, InstallFrom, Invitation, LogEntry, Member, Status, TeamPage } from '../../protocol'
import type { Asker } from '../ask'
import { isShared } from '../logic/records'
import { canChange, changesIn } from './state'
import { isAskedFirst, questionFor, type CodeKind, type Deed } from './words'
import { withLast, type Notice, type Read, type Store } from '../store'
import { notSo } from '../still-so'

/** A code to pass on. `hasPage`: the server has a page for whoever gets it, whose address is all of it; what lets somebody back in is never one. `id`: of an `Invitation`, by which more than one come in; without it, it works once. `copied`: whether the last press on “复制” put it on the clipboard; null before any. */
export type Code = { kind: CodeKind; server: string; code: string; hasPage: boolean; installFrom?: InstallFrom; id?: string; copied: boolean | null }
/** The member that something is asked about before it is done, and what that is. `keepsInvitations`: of one who is removed, those that they made let people in as before; `keepsWayIn`: and the one by which they came in. `goes`: what is deleted with them, or why that is not known; undefined as long as it is asked for. */
type Managing = { id: string; deed: Deed; keepsInvitations: boolean; keepsWayIn: boolean; goes?: Answer<GoesWith> }

export type SettingsHalf = 'me' | 'team'
export type SettingsState = {
  members: Read<Member[]>
  /** Those that still let people in. */
  invitations: Read<Invitation[]>
  pages: Read<TeamPage[]>
  log: Read<LogEntry[]>
  /** What is being done now, each under its name; and under the same name why it did not work, until it is tried again. */
  doing: string[]
  failed: Record<string, Failure>
  /** The codes that were made, by whom they are for: `self`, `colleague`, or a member's id. */
  codes: Record<string, Code>
  isLeaving: boolean
  managing: Managing | null
  /** What is typed for this person's own name; null: it was not touched. */
  name: string | null
  /** How often something was saved here. */
  saved: number
  /** Whether all of the log is shown. */
  wholeLog: boolean
  /** This person's own, or for administrators what is the team's. */
  half: SettingsHalf
  /** The block that the settings were opened for, to bring it into sight. */
  wanted: 'members' | 'computers' | PageId | null
}

const unread = { value: null, reading: false, failure: null }

export const initialSettings = (): SettingsState => ({
  members: unread, invitations: unread, pages: unread, log: unread, name: null, saved: 0, doing: [], failed: {}, codes: {}, isLeaving: false, managing: null, wholeLog: false, half: 'me', wanted: null
})

export type SettingsActs = ReturnType<typeof createSettingsActs>

const without = (failed: Record<string, Failure>, name: string) => Object.fromEntries(Object.entries(failed).filter(([one]) => one !== name))

/** More than anybody has on the server. */
const ALL = 1_000

const READS = { members: 'team.members', invitations: 'team.invitations', pages: 'team.pages', log: 'team.log' } as const

/** `tell`: says on top what went well. `takeStatus`: who this person is now, after they left. */
export function createSettingsActs(store: Store, asker: Asker, tell: (tone: Notice['tone'], text: string) => void, takeStatus: (status: Status) => void) {
  const { get, set } = store
  /** The newest question of each kind; an answer to an older one comes too late. */
  const newest = { computers: 0, members: 0, invitations: 0, pages: 0, log: 0 }
  const change = (part: Partial<SettingsState> | ((now: SettingsState) => Partial<SettingsState>)) => set(({ settings }) => ({ settings: { ...settings, ...(typeof part === 'function' ? part(settings) : part) } }))
  const me = () => get().status.value?.me

  // ----- reading -----

  async function read(what: keyof typeof READS): Promise<void> {
    const mine = ++newest[what]
    change((now) => ({ [what]: { ...now[what], reading: true } }))
    const answer: Answer<unknown> = await asker.askWithLast(READS[what], undefined, (last) => { if (mine === newest[what] && me()) change((now) => ({ [what]: withLast<unknown>(now[what], last) })) })
    if (mine !== newest[what] || !me()) return
    change((now) => ({ [what]: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...now[what], reading: false, failure: answer } }))
  }

  async function readComputers(): Promise<void> {
    const mine = ++newest.computers
    set(({ computers }) => ({ computers: { ...computers, reading: true } }))
    const answer = await asker.ask('computers.list')
    if (mine !== newest.computers || !me()) return
    set(({ computers }) => ({ computers: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...computers, reading: false, failure: answer } }))
  }

  /** Before a right is given or taken: where what stands there of it is of the last time, it is read first. */
  const notAsSeen = (what: keyof typeof READS, of: (value: never) => unknown) => notSo(() => {
    const { value, isLast }: Read<unknown> = get().settings[what]
    return { isLast, what: value === null ? null : of(value as never) }
  }, () => read(what))

  const readTeam = () => (me()?.isAdmin ? Promise.all([read('members'), read('log'), read('invitations'), ...(canChange(get()) ? [read('pages')] : [])]) : Promise.resolve())
  /** Everything the settings show, each block by itself. */
  const readAll = () => Promise.all([readComputers(), readTeam()])

  // ----- doing -----

  /** Does one thing under one name, once at a time. @returns null when it did not work, which is said where the name is shown */
  async function act<T>(name: string, ask: () => Promise<Answer<T>>): Promise<{ value: T } | null> {
    if (get().settings.doing.includes(name)) return null
    change(({ doing, failed }) => ({ doing: [...doing, name], failed: without(failed, name) }))
    const answer = await ask()
    change(({ doing, failed }) => ({ doing: doing.filter((one) => one !== name), failed: answer.ok ? failed : { ...failed, [name]: answer } }))
    return answer.ok ? { value: answer.value } : null
  }

  async function disconnect({ place, hostId, name }: Computer): Promise<void> {
    if (!hostId || !await act(`disconnect ${place}`, () => asker.ask('computers.disconnect', { hostId }))) return
    tell('ok', `${name} 已断开。`)
    await readComputers()
  }

  /** How many of this person's shared sessions are on a computer. The server is asked: no list in the panel need have all of them. */
  async function countShared(hostId: string): Promise<Answer<number>> {
    const answer = await asker.ask('sessions.list', { ownerId: me()?.id ?? '', limit: ALL })
    return answer.ok ? { ok: true, value: answer.value.filter((one) => one.hostId === hostId && isShared(one)).length } : answer
  }

  async function invite(kind: 'self' | 'colleague'): Promise<void> {
    const made = await act(`code ${kind}`, () => asker.ask('team.invite', { self: kind === 'self' }))
    if (!made) return
    change(({ codes }) => ({ codes: { ...codes, [kind]: { kind, ...made.value, copied: null } } }))
    if (made.value.id) void read('invitations')
  }

  /** Whoever has that invitation does not get in any more, so what stands here to be passed on goes as well. */
  async function callOff(id: string): Promise<void> {
    if (!await act(`call off ${id}`, async () => await notAsSeen('invitations', (all: Invitation[]) => all.some((one) => one.id === id)) ?? asker.ask('team.callOff', { id }))) return
    change(({ codes, invitations }) => ({
      codes: Object.fromEntries(Object.entries(codes).filter(([, code]) => code.id !== id)), invitations: { ...invitations, value: invitations.value?.filter((one) => one.id !== id) ?? null }
    }))
    tell('ok', '作废了，拿着那一串的人进不来了。')
    void read('log')
  }

  async function leave(): Promise<void> {
    const left = await act('leave', () => asker.ask('team.leave'))
    if (left) takeStatus(left.value)
  }

  /** Why it could not be saved is said under the field, and what was typed stays there. */
  async function saveName(): Promise<void> {
    const { name } = changesIn(get())
    if (!name || !await act('name', () => asker.ask('team.rename', { name }))) return
    // So it is called from now on, also before the worker has said who one is.
    set(({ status }) => ({ status: { ...status, value: status.value?.me ? { ...status.value, me: { ...status.value.me, name } } : status.value } }))
    change(({ saved }) => ({ name: null, saved: saved + 1 }))
  }

  async function turnPage(name: string, isOn: boolean): Promise<void> {
    if (!await act(`page ${name}`, async () => await notAsSeen('pages', (all: TeamPage[]) => all.find((one) => one.name === name)?.isOn) ?? asker.ask('team.turnPage', { name, isOn }))) return
    change(({ pages }) => ({ pages: { ...pages, value: pages.value?.map((one) => (one.name === name ? { ...one, isOn } : one)) ?? null } }))
    void read('log')
  }

  /** The address works once, so it is asked for each time. */
  async function openAdminPage(): Promise<void> {
    const made = await act('admin page', () => asker.ask('team.adminPage'))
    if (made && !await asker.openLink(made.value.address)) tell('warn', '浏览器没有打开，过几秒再点一次。')
  }

  /** A code for a member whose login is lost, or for somebody who left. */
  async function giveCode(id: string, kind: 'relogin' | 'return'): Promise<void> {
    const made = await act(`code ${id}`, () => asker.ask('team.relogin', { userId: id }))
    if (!made) return
    change(({ codes }) => ({ codes: { ...codes, [id]: { kind, ...made.value, hasPage: false, copied: null } } }))
    void read('log')
  }

  /** Something is to be done about a member: at once, or after a question. */
  function manage(id: string, deed: Deed): void {
    if (!isAskedFirst(deed)) return void giveCode(id, deed as 'relogin' | 'return')
    change(({ failed }) => ({ managing: { id, deed, keepsInvitations: false, keepsWayIn: false }, failed: without(failed, `deed ${id}`) }))
    if (deed === 'remove') void countWhatGoes(id)
  }

  /** What goes with somebody is said before they are removed. While nobody knows it, they are not. What was counted the last time is there at once: the server removes nobody where it is not so any more, and then it is counted `isAnew`. */
  async function countWhatGoes(id: string, isAnew = false): Promise<void> {
    const know = (goes?: Answer<GoesWith>) => change(({ managing }) => ({ managing: managing?.id === id && managing.deed === 'remove' ? { ...managing, goes } : managing }))
    know()
    know(await (isAnew ? asker.ask('team.goesWith', { userId: id }) : asker.askWithLast('team.goesWith', { userId: id }, (last) => know({ ok: true, value: last }))))
  }

  /** Does what was asked about. */
  async function carryOut(): Promise<void> {
    const { managing, members, invitations } = get().settings
    const member = members.value?.find(({ id }) => id === managing?.id)
    if (!managing || !member) return
    const { deed, keepsInvitations, keepsWayIn, goes } = managing
    const { id: userId } = member
    const isMe = userId === me()?.id
    if (deed === 'remove' && !goes?.ok) return countWhatGoes(userId)
    const isAsSeen = (all: Member[]) => all.filter((one) => one.id === userId).map(({ isAdmin, leftAt }) => [isAdmin, leftAt])
    const does = async () => await notAsSeen('members', isAsSeen) ?? (goes?.ok ? asker.ask('team.removeMember', { userId, goes: goes.value, keepsInvitations, keepsWayIn }) : asker.ask(deed === 'promote' ? 'team.promote' : 'team.demote', { userId }))
    if (!await act(`deed ${userId}`, does)) {
      // It may be more by now than they have read, and nobody is removed then.
      if (deed === 'remove' && get().settings.failed[`deed ${userId}`]?.kind === 'refused') await countWhatGoes(userId, true)
      return
    }
    // Their own code is void. One for a colleague that has no `id` is of a server from before, which made all of those void.
    if (deed === 'remove') change(({ codes }) => ({ codes: Object.fromEntries(Object.entries(codes).filter(([whose, { kind, id }]) => whose !== userId && (kind !== 'colleague' || id))) }))
    tell('ok', questionFor(deed, member, { isMe, invitations: invitations.value ?? [] }).done)
    change(({ managing: now }) => ({ managing: now?.id === userId ? null : now }))
    // Before the server is asked who one is by now: what only administrators read is refused from here on.
    if (isMe) set(({ status }) => ({ status: { ...status, value: status.value?.me ? { ...status.value, me: { ...status.value.me, isAdmin: false } } : status.value } }))
    await readTeam()
  }

  return {
    readAll, readComputers, readMembers: () => read('members'), readInvitations: () => read('invitations'), readPages: () => read('pages'), readLog: () => read('log'),
    /** The settings were opened; `wanted`: for this block. */
    opened(wanted: SettingsState['wanted'] = null): void {
      change({ wanted, half: wanted === 'members' ? 'team' : 'me' })
      void readAll()
    },
    disconnect, countShared, invite, callOff, leave, saveName, manage, carryOut, openAdminPage, turnPage: (name: string, isOn: boolean) => void turnPage(name, isOn),
    showHalf: (half: SettingsHalf) => change({ half, wanted: null }),
    typeName: (name: string) => change(({ failed }) => ({ name, failed: without(failed, 'name') })),
    copied: (whose: string, done: boolean) => change(({ codes }) => ({ codes: codes[whose] ? { ...codes, [whose]: { ...codes[whose], copied: done } } : codes })),
    setLeaving: (isLeaving: boolean) => change(({ failed }) => ({ isLeaving, failed: without(failed, 'leave') })),
    stopManaging: () => change({ managing: null }),
    keep: (keeps: Partial<Pick<Managing, 'keepsInvitations' | 'keepsWayIn'>>) => change(({ managing }) => ({ managing: managing && { ...managing, ...keeps } })),
    dropName: () => change({ name: null }),
    toggleWholeLog: () => change(({ wholeLog }) => ({ wholeLog: !wholeLog }))
  }
}
