/** Brings whoever opens a session to something in it: to where they left it, or to what they were told of. */
import * as conversation from './logic/conversation'
import { START } from './logic/following'
import type { Opened, Place } from './opened'

/** So many pages are read back; farther back, it stays at its end. */
const MOST_BACK = 3

type Needs = {
  opened: () => Opened | null
  change: (now: Partial<Opened>) => void
  /** Counts the times a session was opened or closed. */
  visit: () => number
  readNewest: () => Promise<void>
  readOlder: () => Promise<void>
}

export function createWayBack({ opened: now, change, visit, readNewest, readOlder }: Needs) {
  const goTo = (place: Place) => change({ place, following: { ...now()!.following, atNewest: false } })

  /** Back to where the session was left before the panel was closed, unless its reader has gone somewhere else meanwhile. */
  async function goBack(place: Place): Promise<void> {
    const during = visit()
    for (let pages = 0; during === visit(); pages++) {
      const opened = now()
      const read = opened?.conversation.value
      if (!read || !opened.following.atNewest) return
      if (conversation.turnsOf(read).some((turn) => turn.at <= place.at)) return goTo(place)
      if (pages === MOST_BACK || conversation.olderFrom(read) === null || opened.older.failure) return
      await readOlder()
    }
  }

  /** To what was said then: an answer that this person was told of. Where what is known ends before that, it was said since, and the end is read anew first; what is farther back than pages are read for is not found, and the session is at its end then. */
  async function seek(at: number): Promise<void> {
    const [during, read] = [visit(), now()?.conversation.value]
    if (!read || !conversation.turnsOf(read).some((turn) => turn.at >= at)) await readNewest()
    if (during !== visit() || !now()) return
    change({ following: START })
    await goBack({ at, offset: 0 })
  }

  return { goTo, goBack, seek }
}
