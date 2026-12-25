/** How the team's list is put in order: who waits for a person first, then what runs, then the rest by when it was used; and how the rows of either list keep their places while it is read anew. */
import { isRunning } from './states'
import { DAYS, dayOf } from './time'
import { keysOf, type Rec } from './records'

/** How many running sessions are listed before the rest is folded away. */
export const RUNNING_SHOWN = 6

/** A group as it is drawn, by its name: the keys of its rows in their order. */
export type Group = { name: string; keys: string[] }

export const [WAITING, RUNNING] = ['等人确认', '正在运行']
/** Nobody opened it themselves: one of Orca's bots ran it, or another program did. There can be so many of these that a person's own are not found among them. */
export const ranByItself = ({ byBot, byProgram }: Rec): boolean => Boolean(byBot || byProgram)
const ORDER: string[] = [WAITING, RUNNING, ...DAYS]

const withRows = (groups: Group[]) => groups.filter(({ keys }) => keys.length > 0)

const byDay = (recs: Rec[], now: number): Group[] => DAYS.map((day) => ({ name: day, keys: keysOf(recs.filter(({ updatedAt }) => dayOf(updatedAt, now) === day)) }))

/** `active` is every session that is open somewhere, however long ago it was used; each session is in one group only. */
export function groupTeam(listed: Rec[], active: Rec[], now: number): Group[] {
  const waiting = active.filter(({ state }) => state === 'waiting')
  const running = active.filter(({ state }) => isRunning(state))
  const above = new Set(keysOf([...waiting, ...running]))
  const rest = listed.filter(({ key }) => !above.has(key))
  return withRows([{ name: WAITING, keys: keysOf(waiting) }, { name: RUNNING, keys: keysOf(running) }, ...byDay(rest, now)])
}

/** Those that run say something every few seconds, and the latest of them would come first each time: among themselves they stay in the order that they were in, and new ones follow after them. */
function inTheirOrder(before: string[], next: string[], runs: (one: string) => boolean): string[] {
  const running = next.filter(runs)
  const held = [...before.filter((one) => running.includes(one)), ...running.filter((one) => !before.includes(one))]
  return next.map((one) => (runs(one) ? held.shift()! : one))
}

/**
 * The groups of `next` with the rows where they were. While someone is at the list, with the pointer over it or pressing
 * on something in it, no row that is still listed moves, not to another group either, so that nobody presses on one that
 * has just come under the pointer; what is new comes in where it belongs. That is how Orca holds its sidebar
 * (use-order-hold.ts and held-order.ts there). With nobody at it only the running ones hold their order, and the groups
 * in which one runs. `runs`: whether the one of this key does.
 */
export function heldGroups(before: Group[], next: Group[], isEngaged: boolean, runs: (key: string) => boolean): Group[] {
  const keysIn = (groups: Group[], name: string) => groups.find((group) => group.name === name)?.keys ?? []
  if (!isEngaged) {
    const names = inTheirOrder(before.map(({ name }) => name), next.map(({ name }) => name), (name) => keysIn(next, name).some(runs))
    return names.map((name) => ({ name, keys: inTheirOrder(keysIn(before, name), keysIn(next, name), runs) }))
  }
  const [known, listed] = [before, next].map((groups) => new Set(groups.flatMap(({ keys }) => keys)))
  const names = [...new Set([...before, ...next].map(({ name }) => name))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
  return withRows(names.map((name) => {
    const keys = keysIn(before, name).filter((key) => listed.has(key))
    const wanted = keysIn(next, name)
    for (const [nth, key] of wanted.entries()) if (!known.has(key)) keys.splice(nth === 0 ? 0 : keys.indexOf(wanted[nth - 1]) + 1, 0, key)
    return { name, keys }
  }))
}
