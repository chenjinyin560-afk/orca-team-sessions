/** How the two lists are put in order: who waits for a person first, then what runs, then the rest by when it was used. */
import { isRunning } from './states'
import { isRecent, DAYS, dayOf, type Day } from './time'
import { isShared, type Rec } from './records'

/** How many running sessions are listed before the rest is folded away. */
export const RUNNING_SHOWN = 6

export type TeamGroups = { waiting: Rec[]; running: Rec[]; days: [day: Day, group: Rec[]][] }

/** `active` is every session that is open somewhere, however long ago it was used; each session is in one group only. */
export function groupTeam(listed: Rec[], active: Rec[], now: number): TeamGroups {
  const waiting = active.filter(({ state }) => state === 'waiting')
  const running = active.filter(({ state }) => isRunning(state))
  const above = new Set([...waiting, ...running].map(({ key }) => key))
  const rest = listed.filter(({ key }) => !above.has(key))
  const days = DAYS.map((day): [Day, Rec[]] => [day, rest.filter(({ updatedAt }) => dayOf(updatedAt, now) === day)])
  return { waiting, running, days: days.filter(([, group]) => group.length > 0) }
}

/** `byBots` are in none of the others: there can be so many of them that a person's own are not found among them. */
export type OwnGroups = { shared: Rec[]; recent: Rec[]; older: Rec[]; byBots: Rec[] }

export function groupOwn(listed: Rec[], now: number): OwnGroups {
  const [byBots, own] = [listed.filter(({ byBot }) => byBot), listed.filter(({ byBot }) => !byBot)]
  const unshared = own.filter((rec) => !isShared(rec))
  return { byBots, shared: own.filter(isShared), recent: unshared.filter(({ updatedAt }) => isRecent(updatedAt, now)), older: unshared.filter(({ updatedAt }) => !isRecent(updatedAt, now)) }
}
