/** What the files here that do something have in common: this part of the panel's state, and how something is asked for. */
import type { Answer } from '../../protocol'
import type { Asker } from '../ask'
import type { Clock } from '../clock'
import type { Rec } from '../logic/records'
import type { Beside } from '../shell/page'
import type { Notice, Store } from '../store'
import type { CircleState } from './state'

/** What the panel has open beside the lists when it shows the box. */
export const BOX = 'box'

export type Needs = {
  store: Store; asker: Asker; clock: Clock
  tell: (tone: Notice['tone'], text: string) => void
  /** The same of what is on screen: it goes away with that. */
  tellHere: (tone: Notice['tone'], text: string) => void
  openBeside: (beside: Beside, deeper?: boolean) => void
  closeBeside: () => void
  openSession: (key: string) => void
}

export type Base = ReturnType<typeof createBase>

export function createBase({ store, tell }: Pick<Needs, 'store' | 'tell'>) {
  const get = () => store.get().circle
  const set = (change: Partial<CircleState> | ((now: CircleState) => Partial<CircleState>)) => store.set(({ circle }) => ({ circle: { ...circle, ...(typeof change === 'function' ? change(circle) : change) } }))
  /** The record of a session, by what the server calls it. */
  const recOf = (sessionId: string): Rec | undefined => Object.values(store.get().records).find(({ id }) => id === sessionId)

  /** What was pressed is asked for once, and what went wrong is said on top. @returns whether it went well */
  async function doing<T>(what: string, ask: () => Promise<Answer<T>>, then?: (value: T) => void): Promise<boolean> {
    if (get().doing.includes(what)) return false
    set(({ doing: now }) => ({ doing: [...now, what] }))
    const answer = await ask()
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }))
    if (!answer.ok) return tell(answer.kind === 'unsure' ? 'warn' : 'danger', answer.text), false
    then?.(answer.value)
    return true
  }

  return { get, set, recOf, doing }
}
