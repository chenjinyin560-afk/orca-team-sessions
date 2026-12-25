/**
 * 我的 as it is listed: this person's own sessions by the place in which each works, whichever agent it is of, the one that
 * was used last first. The sessions are those that the lists of the computers have and the older ones that were read since.
 */
import type { State } from '../store'
import { ranByItself } from './groups'
import { wordsIn } from './markdown'
import { computerOf, isHere, keysOn, knownSince, listedOf } from './own-computers'
import type { Space } from '../../protocol'
import { sharedKeyOf, type Rec } from './records'

/**
 * Kept for the next time. `words`: each of them is in the title, the branch, the project, the place or the agent's name; ''
 * stands for every one. `open`: the places whose sessions are in sight, by `OwnPlace.id`; `folded`: those that this person
 * has put out of it themselves.
 */
export type OwnView = { words: string; open: string[]; folded: string[] }
export const FIRST_VIEW: OwnView = { words: '', open: [], folded: [] }

/** Older sessions are asked for in batches of so many. */
export const BATCH = 50
/** Of a place, so many rows are in sight at first; while words are searched for, and with each press on 再看, so many more. */
const [FIRST_ROWS, MORE_ROWS] = [5, 50]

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
const whatIsKnown = ({ computers, mine, own, records }: Known): unknown[] => [computers.value, mine, own.older, own.end, records]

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

/** The same of what was found among these. */
const foundIn = new WeakMap<Rec[], { words: string; found: Rec[] }>()

/** Those that this person had; with words in the box, all in which these are. What ran by itself is found by its words, and is in no list: nobody goes back for it. */
export function foundOwn(state: Known, known = knownOwn(state)): Rec[] {
  const { words } = state.ownView
  const before = foundIn.get(known)
  if (before?.words === words) return before.found
  const wanted = wordsIn(words.toLowerCase())
  const found = known.filter((rec) => {
    if (wanted.length === 0) return !ranByItself(rec)
    const said = [rec.title, rec.branch, rec.project, rec.space?.project, rec.space?.name, rec.space?.folder, rec.agent.name].join('\n').toLowerCase()
    return wanted.every((word) => said.includes(word))
  })
  foundIn.set(known, { words, found })
  return found
}

/** One place with its sessions. `on`: its computer, as `Computer.place`. `whole`: all of its name, for who points at it. `note`: the workspace, where `name` is the project that it is of; what tells it from another one of the same name; and on which computer it is where that is not this one. */
export type OwnPlace = { id: string; on: string; name: string; whole: string; note: string; keys: string[] }

/**
 * A place by the words that Orca's own sidebar has for it: the project, and the workspace under it. Many workspaces are called
 * alike, as each project's first one is `main`: that name alone tells nobody which it is. A folder that is a project by itself has one name.
 */
export const wordsOf = ({ name, project }: Pick<Space, 'name' | 'project'>): { title: string; under: string } => (project && project !== name ? { title: project, under: name } : { title: name, under: '' })

const partsOf = (folder: string) => folder.split(/[\\/]+/).filter(Boolean)
/** Of a folder, the one around it, as far as that is needed to tell it from these others. */
function around(folder: string, others: string[]): string {
  const over = partsOf(folder).slice(0, -1)
  const enough = over.findIndex((_, nth) => others.every((other) => partsOf(other).slice(0, -1).slice(-(nth + 1)).join('/') !== over.slice(-(nth + 1)).join('/')))
  return (enough < 0 ? over : over.slice(-(enough + 1))).join('/')
}

/** The places, the one with the newest session first; at the end what works in a folder that nobody says. */
export function placesOf(found: Rec[], state: Known): OwnPlace[] {
  const by = new Map<string, { on: string; name: string; under: string; folder: string; computer: string; keys: string[] }>()
  for (const rec of found) {
    const there = computerOf(state, rec)
    const [on, folder] = [there?.place ?? 'local', rec.space?.folder ?? '']
    const id = `${on} ${folder}`
    const { title, under } = wordsOf(rec.space ?? { name: '' })
    if (!by.has(id)) by.set(id, { on, name: title, under, folder, computer: there && !isHere(there) ? there.name : '', keys: [] })
    by.get(id)!.keys.push(rec.key)
  }
  const all = [...by].map(([id, one]) => ({ id, ...one }))
  return [...all.filter(({ folder }) => folder), ...all.filter(({ folder }) => !folder)].map(({ id, on, name, under, folder, computer, keys }) => {
    const others = all.filter((one) => one.id !== id && one.name === name && one.under === under && one.computer === computer).map((one) => one.folder)
    return {
      id, on, keys, name: name || '不知道哪个文件夹', note: [under, folder && others.length > 0 ? around(folder, others) : '', computer].filter(Boolean).join(' · '),
      whole: folder ? `${folder}${computer ? `（在${computer}）` : ''}` : 'Orca 没有说这几个会话在哪个文件夹里'
    }
  })
}

/** Which of its rows are in sight. While words are searched for nothing is folded away. `left`: how many come after those with the next press. */
export function rowsOf({ id, keys }: Pick<OwnPlace, 'id' | 'keys'>, { ownView: { words, open }, own: { rows } }: Pick<State, 'ownView' | 'own'>): { isFolded: boolean; keys: string[]; left: number } {
  const isFolded = !words && !open.includes(id)
  const shown = isFolded ? [] : keys.slice(0, (words ? MORE_ROWS : FIRST_ROWS) + (rows[id] ?? 0))
  return { isFolded, keys: shown, left: isFolded ? 0 : Math.min(keys.length - shown.length, MORE_ROWS) }
}
/**
 * The place on top is the one that this person used last, as a workspace that they have just opened, or their other computer
 * that has just come: it is open, unless they folded it. It stays open once another one is on top, so that nothing jumps.
 */
export function withTopOpen(view: OwnView, places: Pick<OwnPlace, 'id'>[]): OwnView {
  const [top] = places
  return !top || view.words || view.open.includes(top.id) || view.folded.includes(top.id) ? view : { ...view, open: [...view.open, top.id] }
}
/** With a press on its name. */
export const toggled = (view: OwnView, id: string): OwnView => (view.open.includes(id)
  ? { ...view, open: view.open.filter((one) => one !== id), folded: [...view.folded, id] }
  : { ...view, open: [...view.open, id], folded: view.folded.filter((one) => one !== id) })

/** With the next press on it. */
export const withMore = (rows: Record<string, number>, id: string): Record<string, number> => ({ ...rows, [id]: (rows[id] ?? 0) + MORE_ROWS })

