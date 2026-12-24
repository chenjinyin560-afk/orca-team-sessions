/** How the two lists are put in order: who waits for a person first, then what runs, then the rest by when it was used. */
import { isRunning } from './states'
import { DAYS, dayOf } from './time'
import { isShared, keysOf, type Rec } from './records'

/** How many running sessions are listed before the rest is folded away. */
export const RUNNING_SHOWN = 6

/** A group as it is drawn, by its name: the keys of its rows in their order. */
export type Group = { name: string; keys: string[] }

export const [WAITING, RUNNING] = ['等人确认', '正在运行']
/** What nobody opened themselves: Orca's bots ran it, or another program did. There can be so many of these that a person's own are not found among them. */
export const [BY_BOTS, BY_PROGRAMS] = ['Orca 机器人自动跑的', '程序自动跑的']
export const RUNS = [BY_BOTS, BY_PROGRAMS]
/** Which of these it belongs to; null for one that a person had. */
export const ranAs = ({ byBot, byProgram }: Rec): string | null => (byBot ? BY_BOTS : byProgram ? BY_PROGRAMS : null)
const ORDER: string[] = [WAITING, RUNNING, ...DAYS, ...RUNS]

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

/**
 * The groups of `next` with the rows where they were. While someone is at the list, with the pointer over it or pressing
 * on something in it, no row that is still listed moves, not to another group either, so that nobody presses on one that
 * has just come under the pointer; what is new comes in where it belongs. That is how Orca holds its sidebar
 * (use-order-hold.ts and held-order.ts there). With nobody at it only the running ones hold their order: each says
 * something every few seconds, and the latest of them would come first every time. New ones follow after them.
 */
export function heldGroups(before: Group[], next: Group[], isEngaged: boolean): Group[] {
  const keysIn = (groups: Group[], name: string) => groups.find((group) => group.name === name)?.keys ?? []
  if (!isEngaged) {
    return next.map(({ name, keys }) => (name === RUNNING ? { name, keys: [...new Set([...keysIn(before, name).filter((key) => keys.includes(key)), ...keys])] } : { name, keys }))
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

/** What ran by itself, in a group for each of `RUNS`. `listed`: the newest first. */
export const groupRuns = (listed: Rec[]): Group[] => withRows(RUNS.map((name) => ({ name, keys: keysOf(listed.filter((rec) => ranAs(rec) === name)) })))

/** How 我的 is put into groups: by when each was used, with what is shared before all that; by the computer it is on; by its project, and in that by its workspace, as in Orca's sidebar; or by its agent. */
export type Grouping = 'time' | 'computer' | 'project' | 'agent'
const SHARED = '已经共享'
/** Only a session of a workspace in Orca, or one that the plugin has read, has a project that is known. */
const NO_PROJECT = '不知道是哪个项目'
/** Its folder is in none of Orca's workspaces. */
export const NO_WORKSPACE = '不在工作区'

/** What its project is called. It is the same on every computer, as it goes by the repository. */
const projectIn = ({ project, workspace }: Rec): string => project || workspace?.project || NO_PROJECT
/** The project and the workspace in it that a session is in, in one name. Where nobody says which workspace, it is the project alone. */
export const inWorkspace = (rec: Rec): string => (rec.workspace === undefined ? projectIn(rec) : `${projectIn(rec)} › ${rec.workspace?.name ?? NO_WORKSPACE}`)

/**
 * Of sessions that a person had. The computer, the project or the agent that was used last comes first. The workspaces of
 * a project stand one after the other, on whichever computers they are, and after them what is in none. `listed`: the
 * newest first. `nameOf`: what the computer is called that a session is on.
 */
export function groupOwn(listed: Rec[], by: Grouping, now: number, nameOf: (rec: Rec) => string = () => ''): Group[] {
  if (by === 'time') return withRows([{ name: SHARED, keys: keysOf(listed.filter(isShared)) }, ...byDay(listed.filter((rec) => !isShared(rec)), now)])
  const byName = (recs: Rec[], name: (rec: Rec) => string): Group[] => [...Map.groupBy(recs, name)].map(([of, some]) => ({ name: of, keys: keysOf(some) }))
  if (by !== 'project') return byName(listed, by === 'agent' ? ({ agent }) => agent.name : nameOf)
  return [...Map.groupBy(listed, projectIn).values()].flatMap((recs) => (
    [...byName(recs.filter(({ workspace }) => workspace !== null), inWorkspace), ...byName(recs.filter(({ workspace }) => workspace === null), inWorkspace)]
  ))
}
