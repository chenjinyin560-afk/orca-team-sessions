/**
 * What is kept of the sessions that were open, for when their reader comes back: the last few as they were on screen, and
 * of many more, also after the panel was closed, up to where they were read. From that comes the line over what is new.
 */
import { atLatest, type Clock } from './clock'
import { turnsOf, type Conversation } from './logic/conversation'
import { newestIn } from './logic/what-is-new'
import type { Opened, Place } from './opened'
import type { Store } from './store'

/** So many sessions are as they were left, as in Orca's chat; of so many more it is known up to where they were read. */
const [MOST_LEFT, MOST_MARKS] = [16, 60]
/**
 * Up to where a session was read is written down so long after it changed: for a reader at its end seldom, as while it
 * runs that changes every second, and each time all that is kept is written anew; for who reads back soon, as they would
 * have to look for the place again.
 */
const [SEEN_WITHIN, PLACE_WITHIN] = [10_000, 1_000]

/** `asOf`: when the session was used last, as far as its reader has it. */
export type Left = Opened & { asOf: number }

const newestOf = (value: Conversation): number => newestIn(turnsOf(value)) ?? 0

export function createLeft({ get, set }: Store, clock: Clock) {
  /** By key; the last one was left last. */
  const left = new Map<string, Left>()
  /** Where the reader of the open session is now. */
  let at: Place | null = null
  /** The panel is out of sight. */
  let isAway = false

  /** Up to where all is read: to the end, or, for who has not got there from the line over what is new, up to that line. */
  const readUpTo = ({ following, line }: Opened, value: Conversation): number => (line !== null && (isAway || !following.atNewest) ? line : newestOf(value))
  const placeIn = ({ following }: Opened): Place | null => (following.atNewest ? null : at)

  function note(): void {
    const { opened, marks } = get()
    if (!opened?.conversation.value) return
    const { [opened.key]: before, ...others } = marks
    const mark = { seen: readUpTo(opened, opened.conversation.value), place: placeIn(opened) }
    if (JSON.stringify(mark) === JSON.stringify(before)) return
    set({ marks: Object.fromEntries([...Object.entries(others), [opened.key, mark]].slice(-MOST_MARKS)) })
  }

  const noteWithin = atLatest(clock, note)
  /** Not at once, as the reader may go on, and more may come in. Whoever leaves the session has it noted then. */
  const noteSoon = () => noteWithin(get().opened?.following.atNewest ? SEEN_WITHIN : PLACE_WITHIN)

  /** The line stays only over something. */
  const lineOver = (value: Conversation, line: number | null): number | null => (isAway || (line !== null && newestOf(value) > line) ? line : null)

  return {
    newestOf, lineOver, noteSoon,
    /** The session as it was left; undefined for one that was not open here, or long ago. */
    of: (key: string): Left | undefined => left.get(key),
    /** The session that is open, if there is one, is about to be left. */
    leave(): void {
      note()
      isAway = false
      const { opened, records } = get()
      if (!opened?.conversation.value) return
      const wholes = Object.fromEntries(Object.entries(opened.wholes).filter(([, { value }]) => value)) // nobody waits for the others any more
      left.delete(opened.key)
      left.set(opened.key, { ...opened, wholes, find: { ...opened.find, isOpen: false }, place: placeIn(opened), asOf: records[opened.key]?.updatedAt ?? 0 })
      if (left.size > MOST_LEFT) left.delete(left.keys().next().value!)
    },
    /** One that is not shared any more is not shown any more either, and whoever left the team keeps nothing of it. */
    drop: (key: string): void => void left.delete(key),
    dropAll: (): void => left.clear(),
    /** The reader of the open session is here now. */
    readAt(place: Place | null): void {
      at = place
      noteSoon()
    },
    /** The panel is put away, or in sight again: what is read meanwhile, nobody has seen. */
    lookedAway(isGone: boolean): void {
      const { opened } = get()
      const value = opened?.conversation.value
      if (!opened || !value || isGone === isAway) return
      const upTo = readUpTo(opened, value)
      isAway = isGone
      set({ opened: { ...opened, line: isGone ? upTo : lineOver(value, opened.line) } })
    }
  }
}
