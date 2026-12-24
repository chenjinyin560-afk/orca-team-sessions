/**
 * What the settings know and do. Each block is read by itself: one that cannot be read says so in its place, and the
 * others are there. What is done there says that it goes on at its own button, and why it did not work where it was begun.
 */
import type { Answer, Computer, Failure, LogEntry, Member, Rules, Status } from '../protocol'
import type { Asker } from './ask'
import { isShared } from './logic/records'
import { overOf, rulesForm, type CodeKind, type Deed, type RulesDraft } from './logic/settings'
import type { Notice, Read, Store } from './store'

/** A code to pass on. `hasPage`: the server has a page for whoever gets it, whose address is all of it; what lets somebody back in is never one. `copied`: whether the last press on “复制” put it on the clipboard; null before any. */
export type Code = { kind: CodeKind; server: string; code: string; hasPage: boolean; copied: boolean | null }
/** The member whose dialog is open, and what was chosen in it. */
export type Managing = { id: string; deed: Deed | null; successorId: string }

export type SettingsState = {
  rules: Read<Rules>
  members: Read<Member[]>
  log: Read<LogEntry[]>
  /** What is being done now, each under its name; and under the same name why it did not work, until it is tried again. */
  doing: string[]
  failed: Record<string, Failure>
  /** The codes that were made, by whom they are for: `self`, `colleague`, or a member's id. */
  codes: Record<string, Code>
  isLeaving: boolean
  managing: Managing | null
  draft: RulesDraft
  /** How what is in the draft was saved when it was begun to be changed: by this the server knows whether somebody else has changed the same since. */
  draftedOver: Partial<Rules>
  /** Whether all of the log is shown. */
  wholeLog: boolean
  /** The block that the settings were opened for, to bring it into sight. */
  wanted: 'members' | 'computers' | null
}

const unread = { value: null, reading: false, failure: null }

export const initialSettings = (): SettingsState => ({
  rules: unread, members: unread, log: unread, doing: [], failed: {}, codes: {}, isLeaving: false, managing: null, draft: {}, draftedOver: {}, wholeLog: false, wanted: null
})

export type SettingsActs = ReturnType<typeof createSettingsActs>

const without = (failed: Record<string, Failure>, name: string) => Object.fromEntries(Object.entries(failed).filter(([one]) => one !== name))

/** More than anybody has on the server. */
const ALL = 1_000

const READS = { rules: 'team.rules', members: 'team.members', log: 'team.log' } as const

/** `tell`: says on top what went well. `takeStatus`: who this person is now, after they left. */
export function createSettingsActs(store: Store, asker: Asker, tell: (tone: Notice['tone'], text: string) => void, takeStatus: (status: Status) => void) {
  const { get, set } = store
  /** The newest question of each kind; an answer to an older one comes too late. */
  const newest = { computers: 0, rules: 0, members: 0, log: 0 }
  const change = (part: Partial<SettingsState> | ((now: SettingsState) => Partial<SettingsState>)) => set(({ settings }) => ({ settings: { ...settings, ...(typeof part === 'function' ? part(settings) : part) } }))
  const me = () => get().status.value?.me

  // ----- reading -----

  async function read(what: keyof typeof READS): Promise<void> {
    const mine = ++newest[what]
    change((now) => ({ [what]: { ...now[what], reading: true } }))
    const answer: Answer<unknown> = await asker.ask(READS[what])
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

  const readTeam = () => (me()?.isAdmin ? Promise.all([read('members'), read('log')]) : Promise.resolve())
  /** Everything the settings show, each block by itself. */
  const readAll = () => Promise.all([readComputers(), read('rules'), readTeam()])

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
    if (made) change(({ codes }) => ({ codes: { ...codes, [kind]: { kind, ...made.value, copied: null } } }))
  }

  async function leave(): Promise<void> {
    const left = await act('leave', () => asker.ask('team.leave'))
    if (left) takeStatus(left.value)
  }

  async function saveRules(): Promise<void> {
    const { rules, draft, draftedOver } = get().settings
    const toSave = rules.value && rulesForm(rules.value, draft).toSave
    if (!toSave) return
    const saved = await act('rules', () => asker.ask('team.setRules', { ...toSave, before: { ...rules.value!, ...draftedOver } }))
    if (!saved) {
      // Somebody else can have changed the same. That was said, so the next press goes by what is saved now.
      await read('rules')
      return change(({ rules: now, draft: mine }) => ({ draftedOver: overOf(mine, now.value) }))
    }
    newest.rules++ // what was asked for before this is older than what was saved
    change({ rules: { value: saved.value, reading: false, failure: null }, draft: {}, draftedOver: {} })
    tell('ok', '已保存，各台电脑马上按新的来。')
    await read('log')
  }

  /** Does what was chosen in the dialog about a member. */
  async function carryOut(): Promise<void> {
    const { managing, members } = get().settings
    const member = members.value?.find(({ id }) => id === managing?.id)
    if (!managing?.deed || !member) return
    const { deed } = managing
    const name = `deed ${member.id}`
    if (deed === 'relogin' || deed === 'return') {
      const made = await act(name, () => asker.ask('team.relogin', { userId: member.id }))
      if (!made) return
      change(({ codes }) => ({ codes: { ...codes, [member.id]: { kind: deed, ...made.value, hasPage: false, copied: null } } }))
      return read('log')
    }
    if (deed === 'promote') {
      if (!await act(name, () => asker.ask('team.promote', { userId: member.id }))) return
      tell('ok', `${member.name} 现在是管理员。`)
    } else {
      const successor = members.value?.find(({ id, leftAt }) => id === managing.successorId && !leftAt)
      if (!successor) return
      if (!await act(name, () => asker.ask(deed === 'remove' ? 'team.removeMember' : 'team.handOver', { userId: member.id, successorId: successor.id }))) return
      // The server made every code void that someone who leaves may know: only those for one's own computers still work.
      if (deed === 'remove') change(({ codes }) => ({ codes: Object.fromEntries(Object.entries(codes).filter(([, { kind }]) => kind === 'self')) }))
      tell('ok', deed === 'remove' ? `${member.name} 已不能登录，会话交给了 ${successor.name}。` : `${member.name} 留下的会话已经交给 ${successor.name}。`)
    }
    change(({ managing: now }) => ({ managing: now?.id === member.id ? null : now }))
    await readTeam()
  }

  return {
    readAll, readComputers, readRules: () => read('rules'), readMembers: () => read('members'), readLog: () => read('log'),
    /** The settings were opened; `wanted`: for this block. */
    opened(wanted: SettingsState['wanted'] = null): void {
      change({ wanted })
      void readAll()
    },
    disconnect, countShared, invite, leave, saveRules, carryOut,
    copied: (whose: string, done: boolean) => change(({ codes }) => ({ codes: codes[whose] ? { ...codes, [whose]: { ...codes[whose], copied: done } } : codes })),
    setLeaving: (isLeaving: boolean) => change(({ failed }) => ({ isLeaving, failed: without(failed, 'leave') })),
    manage: (id: string) => change({ managing: { id, deed: null, successorId: '' } }),
    choose: (part: Partial<Pick<Managing, 'deed' | 'successorId'>>) => change(({ managing }) => ({ managing: managing && { ...managing, ...part } })),
    stopManaging: () => change({ managing: null }),
    draft: (part: RulesDraft) => change(({ draft, rules, draftedOver }) => ({ draft: { ...draft, ...part }, draftedOver: { ...overOf(part, rules.value), ...draftedOver } })),
    dropDraft: () => change({ draft: {}, draftedOver: {} }),
    toggleWholeLog: () => change(({ wholeLog }) => ({ wholeLog: !wholeLog }))
  }
}
