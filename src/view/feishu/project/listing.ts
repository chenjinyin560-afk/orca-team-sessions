/** Which defects of an iteration a list shows, and in which order. */
import type { AtWork, Defect, Defects } from '../../../feishu/project/protocol'
import type { ListView } from './state'

/** Beside the statuses of the space: those that somebody still has to do something about. No status is called so. */
export const OPEN = ' open'

/** Whom it waits for; once nobody has to do anything about it any more, who repaired it. */
export const handlersOf = ({ isDone, waits, fixers }: Defect): string[] => (isDone ? fixers : waits)

/** All of the words have to be somewhere on the row: its title, its number, whoever it waits for or repairs it. */
function isFound(one: Defect, people: Record<string, string>, words: string[]): boolean {
  const text = [one.title, one.number, ...[...one.waits, ...one.fixers, one.reporter].map((key) => people[key] ?? '')].join('\n').toLowerCase()
  return words.every((word) => text.includes(word))
}

/** Those that are over come after all the others; of each, what was changed last is first. */
export function defectsIn({ defects, people }: Defects, { who, state, find }: Pick<ListView, 'who' | 'state' | 'find'>): Defect[] {
  const words = find.toLowerCase().replace(/^#|^…/, '').split(/\s+/).filter(Boolean)
  const isOfState = (one: Defect) => state === '' || (state === OPEN ? !one.isDone : one.state === state)
  return defects.filter((one) => isOfState(one) && (who === '' || handlersOf(one).includes(who)) && isFound(one, people, words))
    .toSorted((one, other) => Number(one.isDone) - Number(other.isDone) || other.updatedAt - one.updatedAt)
}

/** Of a defect that several were given to, whoever is at it now; one's own first. */
export const atWorkOn = (work: AtWork[], number: string): AtWork | undefined => {
  const here = work.filter((one) => one.number === number)
  return here.find(({ isMine }) => isMine) ?? here.find(({ state }) => state === 'working') ?? here[0]
}
