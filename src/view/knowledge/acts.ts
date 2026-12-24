/**
 * What can be done on the page 知识. A press asks the worker, and what is on screen changes when that has answered. Whatever
 * was done stands on top for a moment, with a press that takes it back.
 */
import type { Handing } from '../../hand-to-session'
import type { DefectRef } from '../../feishu/project/protocol'
import type { AgentDeed, Deed, Entry, Fields, Proposal, Root } from '../../knowledge/protocol'
import { idOf } from '../feishu/project/state'
import type { Beside, Needs } from '../shell/page'
import { fieldsIn, withTheirs } from './both-changed'
import { createDoing } from './doing'
import { toCure, toTry, toUse } from './handings'
import { createReading } from './reading'
import type { KnowledgeState, StandardDraft } from './state'
import { createTurningDown } from './turning-down'
import { isWhole } from './words'

export type KnowledgeActs = ReturnType<typeof createKnowledgeActs>
export const NOTHING_YET: Fields = { when: '', do: '', good: '', repository: '', kind: '' }
const beside = (kind: string, id = ''): Beside => ({ page: 'knowledge', kind, id })
export const besideEntry = (id: number): Beside => beside('entry', String(id))

export function createKnowledgeActs(needs: Needs<KnowledgeState>) {
  const { get, set, ask, around } = needs
  const reading = createReading(needs)
  const { readPage, readStandard, readVersions, readReading, readAgent, readEntry, readLog } = reading
  const doing = createDoing(needs, reading)
  const { act, carryOut, without } = doing
  const turningDown = createTurningDown(needs, reading, doing)

  async function write(): Promise<void> {
    const { writing } = get()
    if (!writing || !isWhole(writing)) return
    const done = await carryOut('write', { do: 'write', fields: writing })
    if (!done) return
    set({ writing: null })
    if (done.entry) around.openBeside(besideEntry(done.entry))
  }

  /** What was changed in the three fields, for an entry or for what was found. */
  async function saveEdit(): Promise<void> {
    const { editing } = get()
    if (!editing || !isWhole(editing.fields)) return
    const [what, id] = editing.key.split(' ')
    const deed: Deed = what === 'entry' ? { do: 'edit', id: Number(id), fields: editing.fields, rev: editing.rev, why: '' } : { do: 'take', id: Number(id), fields: editing.fields, seen: seenBy(Number(id)) }
    if (await carryOut(editing.key, deed)) return set({ editing: null })
    // Somebody else has changed it meanwhile: what they wrote is read, and where it is about the same field, this person chooses.
    if (get().failed[editing.key]?.kind !== 'refused') return
    await readPage()
    const now = entryOf(what, Number(id))
    if (now) set(({ editing: open }) => ({ editing: open?.key === editing.key ? { ...open, ...withTheirs(open, now), rev: now.rev } : open }))
  }

  /** The entry that is changed by what stands in the form; none for something new. */
  function entryOf(what: string, id: number): Entry | undefined {
    const { entries = [], proposals = [] } = get().page.value ?? {}
    const wanted = what === 'entry' ? id : proposals.find((one) => one.id === id)?.entries[0]
    return entries.find((one) => one.id === wanted)
  }

  /** The entries that something found is about, as they are on screen: what somebody else changes at this moment is not written over. */
  function seenBy(id: number): Record<number, number> {
    const { entries = [], proposals = [] } = get().page.value ?? {}
    const about = proposals.find((one) => one.id === id)?.entries ?? []
    return Object.fromEntries(entries.filter((one) => about.includes(one.id)).map((one) => [one.id, one.rev]))
  }

  async function undo(): Promise<void> {
    const { last } = get()
    if (!last?.undo) return
    set({ last: null })
    await carryOut('undo', { do: 'undo', undo: last.undo })
  }

  /** Into the box for a session, where this person sees it before it is sent. */
  const hand = (handing: Handing) => void around.handToSession(handing)

  /** @param why of whoever is no administrator: what for */
  async function saveStandard(why = ''): Promise<void> {
    const { draft } = get()
    if (!draft) return
    if (await carryOut('standard', { do: 'saveStandard', ...draft, why })) set({ draft: null })
    // Also when it did not work: somebody else may have changed it meanwhile, and then this person sees what.
    await readStandard()
  }

  /** What somebody else has written meanwhile was seen; what is written here takes its place. */
  function overTheirs(): void {
    const { value } = get().standard
    if (value) set(({ draft, failed }) => ({ draft: draft && { ...draft, basedOn: value.id }, failed: without(failed, 'standard') }))
  }

  /** Of an entry of which no agent has said yet how: it is put down among what need not happen any more, and goes into the box for a session. */
  async function cureEntry(entry: Entry): Promise<void> {
    const done = await carryOut(`entry ${entry.id}`, { do: 'root', id: entry.id })
    const root = done && get().page.value?.roots.find(({ id }) => id === Number(done.id))
    if (root) hand(toCure(root, entry))
  }

  async function tryStandard(): Promise<void> {
    const { draft, picked, standard } = get()
    const now = standard.value
    if (!now || picked.length === 0) return
    const { standard: text, additions } = draft ?? now
    if (await carryOut('try', { do: 'tryStandard', standard: text, additions, sessionIds: picked })) await readStandard()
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
    openLog(run: number): void {
      around.openBeside(beside('run', String(run)), true)
      void readLog(run)
    },
    openSession: (sessionId: string) => around.openSession(sessionId),
    openDefect: (ref: DefectRef) => around.openBeside({ page: 'feishu', kind: 'defect', id: idOf(ref) }, true),
    /** For the card of a defect, which is of another page. */
    needs: { ask, openLink: needs.openLink, tell: needs.tell },
    showPage: (half?: string) => around.showPage('knowledge', half),
    find: (find: string) => set({ find }),
    toggleGroup: (name: string) => set(({ folded }) => ({ folded: folded.includes(name) ? folded.filter((one) => one !== name) : [...folded, name] })),

    beginWriting(): void {
      const { kinds = [], repositories = [] } = get().page.value ?? {}
      set(({ writing }) => ({ writing: writing ?? { ...NOTHING_YET, kind: kinds[0] ?? '', repository: repositories[0] ?? '' } }))
      around.showPage('knowledge', 'todo')
    },
    typeWriting: (change: Partial<Fields>) => set(({ writing }) => ({ writing: writing && { ...writing, ...change } })),
    dropWriting: () => set({ writing: null }),
    write,

    beginEdit(key: string, fields: Fields, rev = 0): void {
      const [what, id] = key.split(' ')
      const now = entryOf(what, Number(id))
      set(({ failed }) => ({ editing: { key, fields: fieldsIn(fields), was: now ? fieldsIn(now) : null, rev }, failed: without(failed, key) }))
    },
    /** Whatever is typed or taken for a field, this person has seen by then what somebody else has written there. */
    typeEdit: (change: Partial<Fields>) => set(({ editing }) => {
      if (!editing) return {}
      const theirs = Object.fromEntries(Object.entries(editing.theirs ?? {}).filter(([name]) => !(name in change)))
      return { editing: { ...editing, fields: { ...editing.fields, ...change }, theirs } }
    }),
    dropEdit: () => set({ editing: null }),
    saveEdit,

    take: ({ id, what }: Proposal) => carryOut(`proposal ${id}`, { do: 'take', id, seen: seenBy(id) }, what === 'out'),
    takeAll: () => carryOut('all', { do: 'takeAll' }),
    leaveAll: () => carryOut('all', { do: 'leaveAll', why: '' }),
    takeWritten: (run: number) => carryOut('written', { do: 'takeWritten', run }),
    ...turningDown,
    holds: (id: number) => carryOut(`entry ${id}`, { do: 'holds', id }),
    blackOut: (id: number, rev: number) => carryOut(`black ${rev}`, { do: 'blackOut', id, rev }),
    useful: (id: number, sessionId?: string) => carryOut(`entry ${id}`, { do: 'useful', id, ...(sessionId && { sessionId }) }),
    /** As the session found out that it should read. */
    takeTrial: (entry: Entry) => carryOut(`entry ${entry.id}`, {
      do: 'edit', id: entry.id, rev: entry.rev, why: '', fields: { when: entry.when, do: entry.trial?.do || entry.do, good: entry.trial?.good || entry.good, repository: entry.repository, kind: entry.kind }
    }),
    makeSkill: (id: number, name: string, steps: string) => carryOut(`skill ${id}`, { do: 'skill', id, name, steps }),
    undo,
    goBack: (version: number) => carryOut(`version ${version}`, { do: 'goBack', version }),

    use: (entry: Entry) => hand(toUse(entry)),
    tryOut: (entry: Entry) => hand(toTry(entry)),
    cure: (root: Root) => hand(toCure(root, get().page.value?.entries.find(({ id }) => id === root.entryId))),
    rootDone: (id: number) => carryOut(`root ${id}`, { do: 'rootDone', id }),
    rootStop: (id: number) => carryOut(`root ${id}`, { do: 'rootStop', id }),

    beginDraft(): void {
      const { value } = get().standard
      if (value) set(({ draft }) => ({ draft: draft ?? { standard: value.standard, additions: value.additions, basedOn: value.id } }))
    },
    typeDraft: (change: (draft: StandardDraft) => StandardDraft) => set(({ draft }) => ({ draft: draft && change(draft) })),
    showStandardOf: (standardOf: string) => set({ standardOf }),
    dropDraft: () => set(({ failed }) => ({ draft: null, failed: without(failed, 'standard') })),
    saveStandard, tryStandard, overTheirs, cureEntry,
    pick: (sessionId: string) => set(({ picked }) => ({ picked: picked.includes(sessionId) ? picked.filter((one) => one !== sessionId) : [...picked, sessionId].slice(-5) })),
    standardBack: (id: number) => carryOut(`standard ${id}`, { do: 'standardBack', id }).then(readStandard),
    settleIdea: (id: number, isTaken: boolean, why = '') => carryOut(`idea ${id}`, { do: 'settleIdea', id, isTaken, why }).then(readStandard),

    setNight: (change: Extract<Deed, { do: 'night' }>['change']) => carryOut('night', { do: 'night', change }),
    start: () => carryOut('run', { do: 'start' }),
    halt: () => carryOut('run', { do: 'halt' }),
    async setReading(sessionId: string, isRead: boolean): Promise<void> {
      if (await carryOut(`read ${sessionId}`, { do: 'read', sessionId, isRead })) await readReading()
      if (needs.isShown()) return // it is said there
      const failure = get().failed[`read ${sessionId}`]
      needs.tell(failure ? 'danger' : 'ok', failure ? `没有改成：${failure.text}` : isRead ? '下次整理起会读它' : '每晚整理时不读它了')
    },
    /** One that is not known to be kept from it, is read. */
    async askIsRead(sessionId: string): Promise<boolean> {
      const answer = await ask('knowledge.isRead', { sessionId })
      return answer.ok ? answer.value : true
    },
    /** The session's own agent writes down what was found out in there; it waits for this person to look at it. */
    async writeDown(handing: Handing): Promise<void> {
      if (await around.handToSession(handing)) needs.tell('ok', '让它写了。写好以后，到“知识 → 要看的”里看一眼，点“记下来”')
    },

    /** What of the team's knowledge a session was given, for whoever reads it. */
    async readUsed(sessionId: string): Promise<void> {
      const answer = await ask('knowledge.usedIn', { sessionId })
      if (answer.ok) set(({ used }) => ({ used: { ...used, [sessionId]: answer.value } }))
    }
  }
}

export const isDoing = ({ doing }: Pick<KnowledgeState, 'doing'>, name: string): boolean => doing.includes(name)
