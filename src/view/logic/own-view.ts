/**
 * 我的 as this person wants it: which of their sessions are listed, in which groups and order, and how many of the rows are
 * drawn. The sessions are those that the lists of the computers have and the older ones that were read since.
 */
import type { State } from '../store'
import { groupOwn, groupRuns, inWorkspace, NO_WORKSPACE, ranAs, RUNS, type Group, type Grouping } from './groups'
import { wordsIn } from './markdown'
import { computerOf, keysOn, knownSince, listedOf } from './own-computers'
import { keysOf, sharedKeyOf, type Rec } from './records'
import { isOpen, isRunning } from './states'

/** What a session is at, as far as one looks for it: `waiting`, for this person; `resting`, open and at nothing. Of one that nobody can tell, it is not open as far as anybody knows. */
export type At = 'waiting' | 'running' | 'resting' | 'closed'
const isAt: Record<At, (rec: Rec) => boolean> = {
  waiting: ({ state }) => state === 'waiting',
  running: ({ state }) => isRunning(state),
  resting: ({ state }) => state === 'idle',
  closed: ({ state }) => !isOpen(state)
}

/**
 * Kept for the next time. `words`: each of them is in the title, the branch, the project, the workspace or the agent's
 * name. `place`: that of the one computer that is looked at. `agents`: the kinds that are listed; all of them where none
 * is named. `workspace`: as `inWorkspace` calls it, or `NO_WORKSPACE`. '' stands for every one.
 */
export type OwnView = { words: string; place: string; agents: string[]; project: string; workspace: string; at: At | ''; by: Grouping; order: 'used' | 'title' }
/** Nothing keeps a row away, on whichever computer it is. */
export const EVERY_ONE = { words: '', agents: [], project: '', workspace: '', at: '' } satisfies Partial<OwnView>
export const FIRST_VIEW: OwnView = { ...EVERY_ONE, place: '', by: 'time', order: 'used' }

/** So many rows are drawn at first, and so many more at a time; older sessions are asked for in batches as large. */
export const BATCH = 50

type Known = Pick<State, 'computers' | 'mine' | 'own' | 'ownView' | 'records'>

/** What came of it the last time, as long as nothing has changed that it comes from: one drawing asks for the same many times, and there can be thousands of sessions. */
function remembered<R>(work: (state: Known) => R, from: (state: Known) => unknown[]): (state: Known) => R {
  let last: { from: unknown[]; is: R } | null = null
  return (state) => {
    const now = from(state)
    if (!last || now.some((one, nth) => one !== last!.from[nth])) last = { from: now, is: work(state) }
    return last.is
  }
}
/** A list says from the moment after its last one, hence the one. */
const sinceEnd = (known: Rec[], since: number | null) => known.filter(({ updatedAt }) => updatedAt >= (since ?? 0) - 1)
const whatIsKnown = ({ computers, mine, own, ownView, records }: Known): unknown[] => [computers.value, mine, own.older, own.end, ownView.place, records]

/**
 * Whatever is known, the newest first. Of one computer that is all that it said. Of several, one can be known further back
 * than another: what is from before all of them are known waits until they are, as the list would leave some out in between.
 * What only Orca lists here, and a program on another computer has read, is the same session, as one in WSL: that row counts.
 */
export const knownOwn = remembered((state): Rec[] => {
  const listed = listedOf(state)
  const keys = new Set(listed.flatMap(({ place }) => keysOn(state, place)))
  const isReadThere = new Set([...keys].filter((key) => sharedKeyOf(key) !== key).map(sharedKeyOf))
  const known = [...keys].map((key) => state.records[key]).filter((rec) => rec && (rec.own || rec.ownId || !isReadThere.has(rec.key))).toSorted((a, b) => b.updatedAt - a.updatedAt)
  return listed.length > 1 ? sinceEnd(known, knownSince(state)) : known
}, whatIsKnown)

/**
 * Those that are known for good, as far back as every session is. Orca's list goes further back than the program's: of what
 * is there before, some are missing, and of the others it is not known yet whether they can be shared, or who had them.
 */
export const knownForGood = remembered((state): Rec[] => sinceEnd(knownOwn(state), knownSince(state)), whatIsKnown)

export const isNarrowed = ({ words, agents, project, workspace, at }: OwnView): boolean => agents.length > 0 || [words, project, workspace, at].some((one) => one !== '')

/** The same for what was found among these. */
const foundIn = new WeakMap<Rec[], { view: OwnView; found: Rec[] }>()

/** Those of the known ones that this person looks for. */
export function foundOwn({ ownView: view, ...state }: Known, known = knownOwn({ ownView: view, ...state })): Rec[] {
  const before = foundIn.get(known)
  if (before?.view === view) return before.found
  const found = lookedFor(view, known)
  foundIn.set(known, { view, found })
  return found
}

function lookedFor(view: OwnView, known: Rec[]): Rec[] {
  const { words, agents, project, workspace, at } = view
  const wanted = wordsIn(words.toLowerCase())
  return known.filter((rec) => {
    const said = [rec.title, rec.branch, rec.project, rec.workspace?.name, rec.agent.name].join('\n').toLowerCase()
    return (agents.length === 0 || agents.includes(rec.agent.kind)) && (project === '' || rec.project === project)
      && (workspace === '' || (workspace === NO_WORKSPACE ? rec.workspace === null : inWorkspace(rec) === workspace))
      && (at === '' || isAt[at](rec)) && wanted.every((word) => said.includes(word))
  })
}

/** Those among them that this person had. The others ran by themselves: they are listed, but not what anybody goes back for. */
export const hadThemselves = (found: Rec[]): Rec[] => found.filter((rec) => ranAs(rec) === null)

/** What was found by words is one list, as in Orca's own history: nothing of it is folded away. After all of these comes what ran by itself. */
export function groupsOf(found: Rec[], state: Known & Pick<State, 'now'>): Group[] {
  const { words, by, order } = state.ownView
  const had = hadThemselves(found)
  const groups = [
    ...(words ? [{ name: '', keys: keysOf(had) }] : groupOwn(had, by, state.now, (rec) => computerOf(state, rec)?.name ?? '')),
    ...groupRuns(found)
  ].filter(({ keys }) => keys.length > 0)
  if (order === 'used') return groups
  const titles = new Map(found.map(({ key, title }) => [key, title]))
  return groups.map(({ name, keys }) => ({ name, keys: keys.toSorted((a, b) => titles.get(a)!.localeCompare(titles.get(b)!, 'zh-CN', { numeric: true })) }))
}

/** What the store calls a group once it was pressed; an agent and a project may have the same name. */
export const idOf = (name: string, { by, words }: Pick<OwnView, 'by' | 'words'>) => `mine ${words ? 'found' : by} ${name}`

/** What ran by itself is folded until it is pressed, except where words were looked for; every other group is not. */
export const isFolded = (name: string, { ownView, folded }: Pick<State, 'ownView' | 'folded'>): boolean => folded.includes(idOf(name, ownView)) !== (RUNS.includes(name) && !ownView.words)

/** `keys`: the rows of it that are drawn. */
export type Drawn = { id: string; name: string; count: number; isFolded: boolean; keys: string[] }

/**
 * As many rows as are wanted, of the groups that are not folded; a group whose turn has not come is not there yet. What
 * ran by itself is there from the first row on, and has as many rows of its own once it is opened. `left`: how many rows
 * come after those.
 */
export function drawn(groups: Group[], state: Pick<State, 'ownView' | 'ownShown' | 'folded'>): { groups: Drawn[]; left: number } {
  const { ownView, ownShown } = state
  let room = ownShown
  let left = 0
  const all = groups.map(({ name, keys }): Drawn => {
    const isRuns = RUNS.includes(name)
    const isClosed = isFolded(name, state)
    const shown = isClosed ? [] : keys.slice(0, isRuns ? ownShown : room)
    const isItsTurn = isRuns || room > 0
    if (!isClosed) left += keys.length - shown.length
    if (!isRuns) room -= shown.length
    return { id: idOf(name, ownView), name, count: isItsTurn ? keys.length : 0, isFolded: isClosed, keys: shown }
  })
  return { groups: all.filter(({ count }) => count > 0), left }
}
