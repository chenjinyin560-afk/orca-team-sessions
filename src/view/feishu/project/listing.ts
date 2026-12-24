/** Which defects of an iteration a list shows, and in which groups. */
import type { AtWork, Defect, Defects } from '../../../feishu/project/protocol'
import type { By, ListView, Which } from './state'

const DAY = 86_400_000
export const isStuck = ({ isDone, updatedAt }: Defect, now: number): boolean => !isDone && now - updatedAt > DAY
const waitsFor = ({ isDone, waits }: Defect, key: string) => !isDone && waits.includes(key)

export const countsOf = ({ defects, me }: Defects, now: number): Record<Which, number> => ({
  open: defects.filter(({ isDone }) => !isDone).length, mine: defects.filter((one) => waitsFor(one, me.key)).length, stuck: defects.filter((one) => isStuck(one, now)).length, all: defects.length
})

const isShown = (which: Which, one: Defect, me: string, now: number) => (
  which === 'all' || (which === 'open' ? !one.isDone : which === 'mine' ? waitsFor(one, me) : isStuck(one, now))
)

/** All of the words have to be somewhere on the row: its title, its number, whoever it waits for or repairs it. */
function isFound(one: Defect, people: Record<string, string>, words: string[]): boolean {
  const text = [one.title, one.number, ...[...one.waits, ...one.fixers, one.reporter].map((key) => people[key] ?? '')].join('\n').toLowerCase()
  return words.every((word) => text.includes(word))
}

export type Group = { id: string; title: string; defects: Defect[] }

export function groupsOf({ defects, people, states, severities, me }: Defects, { which, by, find }: ListView, now: number): Group[] {
  const words = find.toLowerCase().replace(/^#|^…/, '').split(/\s+/).filter(Boolean)
  const those = defects.filter((one) => isShown(which, one, me.key, now) && isFound(one, people, words)).sort((a, b) => b.updatedAt - a.updatedAt)
  const keyOf = (one: Defect): string => (by === 'state' ? one.state : by === 'severity' ? one.severity : one.isDone ? '' : one.waits[0] ?? '')
  const grouped = Map.groupBy(those, keyOf)
  // What somebody has to do something about comes first, whatever order the space has for its statuses.
  const isOver = (state: string) => (grouped.get(state) ?? []).every(({ isDone }) => isDone)
  const order = by === 'state' ? [...states].sort((a, b) => Number(isOver(a)) - Number(isOver(b)) || Number(isBack(b, defects)) - Number(isBack(a, defects))) : by === 'severity' ? severities : [me.key, ...Object.keys(people).filter((key) => key !== me.key)]
  const keys = [...new Set([...order, ...grouped.keys()].filter((key) => key !== '')), '']
  return keys.flatMap((key) => {
    const here = grouped.get(key)
    return here ? [{ id: `${by} ${key}`, title: titleOf(by, key, people), defects: here }] : []
  })
}
const isBack = (state: string, defects: Defect[]) => defects.some((one) => one.state === state && one.isBack)

function titleOf(by: By, key: string, people: Record<string, string>): string {
  if (by === 'waits') return key ? `等 ${people[key] ?? key}` : '不用谁动手'
  return key || (by === 'severity' ? '没有写严重程度' : '没有状态')
}

/** Of a defect that several were given to, whoever is at it now; one's own first. */
export const atWorkOn = (work: AtWork[], number: string): AtWork | undefined => {
  const here = work.filter((one) => one.number === number)
  return here.find(({ isMine }) => isMine) ?? here.find(({ state }) => state === 'working') ?? here[0]
}
