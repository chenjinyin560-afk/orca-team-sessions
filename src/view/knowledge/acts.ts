/**
 * What can be done on the page 知识. A press asks the worker, and what is on screen changes when that has answered. Whatever
 * was done stands on top for a moment, with a press that takes it back.
 */
import type { AgentDeed, Deed, Entry, Fields } from '../../knowledge/protocol'
import type { Beside, Needs } from '../shell/page'
import { fieldsIn, withTheirs } from './both-changed'
import { createDoing } from './doing'
import { toUse } from './handings'
import { createPublishing } from './publishing'
import { createReading } from './reading'
import { createStandardActs } from './standard-acts'
import type { KnowledgeState } from './state'
import { createTurningDown } from './turning-down'
import { isWhole } from './words'

export type KnowledgeActs = ReturnType<typeof createKnowledgeActs>
const NOTHING_YET: Fields = { when: '', do: '', good: '', repository: '', kind: '' }
const beside = (kind: string, id = ''): Beside => ({ page: 'knowledge', kind, id })
export const besideEntry = (id: number): Beside => beside('entry', String(id))

export function createKnowledgeActs(needs: Needs<KnowledgeState>) {
  const { get, set, ask, around } = needs
  const reading = createReading(needs)
  const { readPage, readStandard, readVersions, readReading, readAgent, readEntry } = reading
  const doing = createDoing(needs, reading)
  const { act, carryOut, without } = doing
  const turningDown = createTurningDown(needs, doing)
  const publishing = createPublishing(needs, reading, doing)

  /** What stands there now of what is changed under this name: of an entry, or of something that was found. */
  function nowOf(key: string): (Fields & { rev: number; seal: string }) | null {
    const [what, id] = [key.split(' ')[0], Number(key.split(' ')[1])]
    const { entries = [], proposals = [] } = get().page.value ?? {}
    const [entry, found] = what === 'entry' ? [entries.find((one) => one.id === id), undefined] : [undefined, proposals.find((one) => one.id === id)]
    return entry ? { ...fieldsIn(entry), rev: entry.rev, seal: '' } : found ? { ...fieldsIn({ ...NOTHING_YET, ...found }), rev: 0, seal: found.seal } : null
  }

  /** What was changed in the three fields, for an entry or for what was found. */
  async function saveEdit(): Promise<void> {
    const { editing } = get()
    if (!editing || !isWhole(editing.fields)) return
    const { key, fields, rev, seal } = editing
    const id = Number(key.split(' ')[1])
    if (await carryOut(key, seal ? { do: 'putRight', id, fields, seal } : { do: 'edit', id, fields, rev })) return set({ editing: null })
    // Somebody else has changed it meanwhile: what they wrote is read, and where it is about the same field, this person chooses.
    if (get().failed[key]?.kind !== 'refused') return
    await readPage()
    const now = nowOf(key)
    if (now) set(({ editing: open }) => ({ editing: open?.key === key ? { ...open, ...withTheirs(open, now), rev: now.rev, seal: now.seal } : open }))
  }

  async function undo(): Promise<void> {
    const { last } = get()
    if (!last?.undo) return
    set({ last: null })
    await carryOut('undo', { do: 'undo', undo: last.undo })
  }

  /** What an administrator does about the agent on the server. It takes a while, and the page hears when it is over. */
  async function connect(deed: AgentDeed): Promise<boolean> {
    const done = await act('agent', () => ask('knowledge.connect', deed))
    await readAgent()
    return done !== null
  }

  return {
    ...reading, connect,
    /** For 待办: a little that stands for all of it. */
    readTodo: () => Promise.all([readPage(), readReading()]),
    open: (kind: 'night' | 'versions' | 'standards', deeper = false) => {
      around.openBeside(beside(kind), deeper)
      if (kind === 'night') void Promise.all([readReading(), readAgent()])
      if (kind === 'versions') void readVersions()
      if (kind === 'standards') void readStandard()
    },
    openEntry(id: number, deeper = false): void {
      around.openBeside(besideEntry(id), deeper)
      void readEntry(id)
    },
    openSession: (sessionId: string) => around.openSession(sessionId),
    showPage: (half?: string) => around.showPage('knowledge', half),
    find: (find: string) => set({ find }),
    toggleGroup: (name: string) => set(({ folded }) => ({ folded: folded.includes(name) ? folded.filter((one) => one !== name) : [...folded, name] })),

    beginEdit(key: string, fields: Fields): void {
      const now = nowOf(key)
      set(({ failed }) => ({ editing: { key, fields: fieldsIn(fields), was: now && fieldsIn(now), rev: now?.rev ?? 0, seal: now?.seal ?? '' }, failed: without(failed, key) }))
    },
    /** Whatever is typed or taken for a field, this person has seen by then what somebody else has written there. */
    typeEdit: (change: Partial<Fields>) => set(({ editing }) => {
      if (!editing) return {}
      const theirs = Object.fromEntries(Object.entries(editing.theirs ?? {}).filter(([name]) => !(name in change)))
      return { editing: { ...editing, fields: { ...editing.fields, ...change }, theirs } }
    }),
    dropEdit: () => set({ editing: null }),
    saveEdit,

    takeWritten: (run: number) => carryOut('written', { do: 'takeWritten', run }),
    ...turningDown, ...publishing, ...createStandardActs(needs, reading, doing),
    withdraw: ({ id }: Entry) => carryOut(`entry ${id}`, { do: 'withdraw', id }),
    undo,
    goBack: (version: number) => carryOut(`version ${version}`, { do: 'goBack', version }),
    /** Into the box for a session, where this person sees it before it is sent. */
    use: (entry: Entry) => void around.handToSession(toUse(entry)),

    setNight: (change: Extract<Deed, { do: 'night' }>['change']) => carryOut('night', { do: 'night', change }),
    start: () => carryOut('run', { do: 'start' }),
    halt: () => carryOut('run', { do: 'halt' }),
    async setReading(sessionId: string, isRead: boolean): Promise<void> {
      if (await carryOut(`read ${sessionId}`, { do: 'read', sessionId, isRead })) await readReading()
    },
    /** One that is not known to be kept from it, is read. */
    async askIsRead(sessionId: string): Promise<boolean> {
      const answer = await ask('knowledge.isRead', { sessionId })
      return answer.ok ? answer.value : true
    },
    /** What of the team's knowledge a session was given, for whoever reads it. */
    async readUsed(sessionId: string): Promise<void> {
      const answer = await ask('knowledge.usedIn', { sessionId })
      if (answer.ok) set(({ used }) => ({ used: { ...used, [sessionId]: answer.value } }))
    }
  }
}

export const isDoing = ({ doing }: Pick<KnowledgeState, 'doing'>, name: string): boolean => doing.includes(name)
