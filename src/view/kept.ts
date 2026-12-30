/**
 * What has to be there again after the panel was closed: where this person was. Orca ends the page without a word, half an
 * hour after the sidebar began to show something else or before that, so it is saved as it changes, a moment after the last
 * change. What they had written into sessions is kept apart: unsent.ts.
 */
import type { OrcaFrameApi } from 'orca/frame'
import type { Clock } from './clock'
import { keptForNow, keptOf } from './shell/pages'
import type { Narrowing, State } from './store'

const KEY = 'panel'
const SAVE_AFTER = 500

/** What is kept of all that the panel knows; the words in the search box are searched for again. `marks`: up to where sessions were read. */
const NAMES = ['page', 'tab', 'halves', 'beside', 'cameFrom', 'pageStates', 'inSettings', 'open', 'typed', 'narrowing', 'limit', 'allRunning', 'foldedShelves', 'ownView', 'listWidth', 'scrolled', 'seen', 'marks', 'lastCopy', 'firsts', 'stoppedHere'] as const satisfies readonly (keyof State)[]
export type Kept = Pick<State, typeof NAMES[number]>
const only = <T extends object>(from: T, names: readonly (keyof T)[]): T => Object.fromEntries(names.flatMap((name) => (from[name] === undefined ? [] : [[name, from[name]]]))) as T
/** What the list of the team can be narrowed down by. A panel of before had more, which nobody sees in this one, nor could take off. */
const NARROWED_BY = ['ownerId', 'project', 'agent'] as const satisfies readonly (keyof Narrowing)[]
/** A panel of before may have kept less. */
const kept = (from: Partial<Kept>): Partial<Kept> => ({ ...only(from, NAMES), ...(from.narrowing && { narrowing: only(from.narrowing, NARROWED_BY) }) })

/** The session that is open in the panel, by its name in the storage. A panel of before wrote down as `open` whichever one was looked at: that is in Orca now, and does not open here again. */
type Stored = Omit<Partial<Kept>, 'open'> & { openHere?: Kept['open'] }
const toStore = ({ open: openHere, ...rest }: Partial<Kept>): Stored => ({ ...rest, openHere })
const fromStored = ({ openHere: open, ...rest }: Stored): Partial<Kept> => kept({ ...rest, open, ...(rest.pageStates && { pageStates: keptForNow(rest.pageStates) }) })

export type Keeper = {
  read(): Promise<Partial<Kept>>
  /**
   * Saves it a moment after it last changed, so that typing does not use up what Orca lets a panel ask. To be called
   * with every change in the panel, whatever changed: what Orca did not take is tried again with the next call.
   */
  save(now: Kept): void
}

export function createKeeper(orca: OrcaFrameApi, clock: Clock): Keeper {
  let waiting: (() => void) | null = null
  /** What the storage has, as far as it has said so, and what is to be there. */
  let [stored, wanted] = ['', '']
  return {
    async read() {
      const was = await orca.storage.get(KEY).catch(() => null)
      stored = wanted = JSON.stringify(was)
      return was && typeof was === 'object' && !Array.isArray(was) ? fromStored(was as Stored) : {}
    },
    save(now) {
      const saved = toStore(kept({ ...now, pageStates: keptOf(now.pageStates) }))
      const text = JSON.stringify(saved)
      // Most calls change nothing here: those do not put off what waits to be saved, and what is saved is not saved again.
      if (text === wanted && (waiting || text === stored)) return
      wanted = text
      waiting?.()
      waiting = clock.later(SAVE_AFTER, () => {
        waiting = null
        if (text === stored) return
        // Stored only once Orca says so. What it refused is still wanted and not stored: the next call tries again.
        void orca.storage.set(KEY, JSON.parse(text)).then(() => { stored = text }, () => {})
      })
    }
  }
}
