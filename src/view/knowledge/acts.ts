/**
 * What can be done on the page 知识. A press asks the worker, and what is on screen changes when that has answered. Whatever
 * was done stands on top for a while, with a press that takes it back.
 */
import type { AgentDeed, Entry, Proposal, Texts } from '../../knowledge/protocol'
import type { Beside, Needs } from '../shell/page'
import { textsIn, typedSince, withTheirs } from './both-changed'
import { createDoing } from './doing'
import { toUse } from './handings'
import { createPublishing } from './publishing'
import { createReading } from './reading'
import { createStandardActs } from './standard-acts'
import type { KnowledgeState } from './state'
import { isWhole } from './words'

export type KnowledgeActs = ReturnType<typeof createKnowledgeActs>
const NOTHING_YET: Texts = { when: '', do: '', good: '' }
const beside = (kind: string, id: string): Beside => ({ page: 'knowledge', kind, id })
export const besideEntry = (id: number): Beside => beside('entry', String(id))
/** '' is the one for all repositories. */
export const besideStandard = (repository: string): Beside => beside('standard', repository)
export const besideProposal = (id: number): Beside => beside('proposal', String(id))
/** What was published before, and which of one's own sessions are read: there is one of each. */
export const [besidePast, besideMine]: Beside[] = [beside('past', ''), beside('mine', '')]

export function createKnowledgeActs(needs: Needs<KnowledgeState>) {
  const { get, set, ask, around } = needs
  const reading = createReading(needs)
  const { readPage, readReading, readAgent, readEntry, readHistory, readStandard } = reading
  const doing = createDoing(needs, reading)
  const { act, carryOut, without } = doing

  /** What stands there now of what is changed under this name: of an entry, or of something that was found. */
  function nowOf(key: string): { texts: Texts; rev: number; seal: string } | null {
    const [what, id] = [key.split(' ')[0], Number(key.split(' ')[1])]
    const { entries = [], proposals = [] } = get().page.value ?? {}
    const [entry, found] = what === 'entry' ? [entries.find((one) => one.id === id), undefined] : [undefined, proposals.find((one) => one.id === id)]
    return entry ? { texts: textsIn(entry), rev: entry.rev, seal: '' } : found ? { texts: textsIn({ ...NOTHING_YET, ...found }), rev: 0, seal: found.seal } : null
  }

  /** What was changed in the three fields, for an entry or for what was found. */
  async function saveEdit(): Promise<void> {
    const { editing } = get()
    if (!editing || !isWhole(editing.fields)) return
    const { key, fields, rev, seal } = editing
    const id = Number(key.split(' ')[1])
    if (await carryOut(seal ? 'todo' : 'all', key, seal ? { do: 'putRight', id, fields, seal } : { do: 'edit', id, fields, rev })) return settle(key, fields)
    // Somebody else has changed it meanwhile: what they wrote is read, and where it is about the same field, this person chooses.
    if (get().failed[key]?.kind !== 'refused') return
    await readPage()
    const now = nowOf(key)
    if (now) set(({ editing: open }) => ({ editing: open?.key === key ? { ...open, ...withTheirs(open, now.texts), rev: now.rev, seal: now.seal } : open }))
  }

  /** It is saved. What they went on typing meanwhile, there or at something else, stays open. */
  function settle(key: string, saved: Texts): void {
    const now = nowOf(key)
    set(({ editing: open }) => {
      const typed = open?.key === key && now ? typedSince(open, saved, now.texts) : null
      return open?.key !== key ? {} : { editing: typed && now ? { ...open, ...typed, rev: now.rev, seal: now.seal } : null }
    })
  }

  async function undo(): Promise<void> {
    const { last } = get()
    if (!last?.undo) return
    set({ last: null })
    await carryOut(last.half, 'undo', { do: 'undo', undo: last.undo })
  }

  /** What an administrator does about the agent on the server. It takes a while, and the page hears when it is over. */
  async function connect(deed: AgentDeed): Promise<boolean> {
    const done = await act('agent', () => ask('knowledge.connect', deed))
    await Promise.all([readAgent(), readPage()])
    return done !== null
  }

  /** The most for a month, as it was typed. */
  async function keepMost(): Promise<void> {
    const { most, page } = get()
    if (most === null) return
    const change = { [({ dollars: 'monthlyDollars', yuan: 'monthlyYuan', tokens: 'monthlyTokens' } as const)[page.value?.night.agent?.unit ?? 'dollars']]: Number(most) }
    if (await carryOut('night', 'most', { do: 'night', change })) set(({ timesKept }) => ({ most: null, timesKept: timesKept + 1 }))
  }

  return {
    ...reading, connect,
    /** For 待办: a little that stands for all of it. */
    readTodo: () => readPage(),
    openProposal: (id: number) => around.openBeside(besideProposal(id)),
    openPast(): void {
      around.openBeside(besidePast)
      void reading.readVersions()
    },
    openMine(): void {
      around.openBeside(besideMine)
      void readReading()
    },
    openEntry(id: number, deeper = false): void {
      around.openBeside(besideEntry(id), deeper)
      void readEntry(id)
    },
    openStandard(repository: string): void {
      around.openBeside(besideStandard(repository))
      void Promise.all([readStandard(), readHistory(repository)])
    },
    openSession: (sessionId: string) => around.openSession(sessionId),
    showPage: (half: string) => around.showPage('knowledge', half),
    find: (find: string) => set({ find }),

    beginEdit(key: string): void {
      const now = nowOf(key)
      if (now) set(({ failed }) => ({ editing: { key, fields: now.texts, was: now.texts, rev: now.rev, seal: now.seal }, failed: without(failed, key) }))
    },
    /** Whatever is typed or taken for a field, this person has seen by then what somebody else has written there. */
    typeEdit: (change: Partial<Texts>) => set(({ editing }) => {
      if (!editing) return {}
      const theirs = Object.fromEntries(Object.entries(editing.theirs ?? {}).filter(([name]) => !(name in change)))
      return { editing: { ...editing, fields: { ...editing.fields, ...change }, theirs } }
    }),
    dropEdit: () => set({ editing: null }),
    saveEdit,

    ...createPublishing(needs, reading, doing), ...createStandardActs(needs, reading, doing),
    /** It is gone from the list with that, and nothing is left to be read beside it. */
    async leave({ id, what }: Proposal): Promise<void> {
      if (await carryOut('todo', `proposal ${id}`, { do: 'leave', id }, what === 'out')) around.closeBeside()
    },
    withdraw: ({ id }: Entry) => carryOut('all', `entry ${id}`, { do: 'withdraw', id }),
    /** This one alone; `to` is the `id` of one of its changes. */
    entryBack: ({ id, rev }: Entry, to: number) => carryOut('all', `entry ${id}`, { do: 'back', id, to, rev }),
    undo,
    forgetLast: () => set({ last: null }),
    goBack: (version: number) => carryOut('todo', `version ${version}`, { do: 'goBack', version }),
    /** Into the box for a session, where this person sees it before it is sent. */
    use: (entry: Entry) => void around.handToSession(toUse(entry)),

    turnNight: (isOn: boolean) => carryOut('night', 'night', { do: 'night', change: { isOn } }),
    typeMost: (most: string) => set({ most }),
    dropMost: () => set(({ failed }) => ({ most: null, failed: without(failed, 'most') })),
    keepMost,
    start: () => carryOut('night', 'run', { do: 'start' }),
    halt: () => carryOut('night', 'run', { do: 'halt' }),
    /** 用哪个 AI 账号, in a drawer. */
    chooseAgent: () => around.openPageDialog('knowledge', 'agent'),
    async setReading(sessionId: string, isRead: boolean): Promise<void> {
      if (await carryOut('night', `read ${sessionId}`, { do: 'read', sessionId, isRead })) await readReading()
    },
    /** One that is not known to be kept from it, is read. */
    async askIsRead(sessionId: string): Promise<boolean> {
      const answer = await ask('knowledge.isRead', { sessionId })
      return answer.ok ? answer.value : true
    }
  }
}

export const isDoing = ({ doing }: Pick<KnowledgeState, 'doing'>, name: string): boolean => doing.includes(name)
