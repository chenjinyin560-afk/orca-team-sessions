/** Brings whoever opens a session to where they left it. */
import * as conversation from './logic/conversation'
import type { Opened, Place } from './opened'

/** So many pages are read back; farther back, it stays at its end. */
const MOST_BACK = 3

type Needs = {
  opened: () => Opened | null
  change: (now: Partial<Opened>) => void
  /** Counts the times a session was opened or closed. */
  visit: () => number
  readOlder: () => Promise<void>
}

export function createWayBack({ opened: now, change, visit, readOlder }: Needs) {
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

  return { goTo, goBack }
}
