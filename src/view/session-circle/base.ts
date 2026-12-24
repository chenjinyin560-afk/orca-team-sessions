/** What the files here that do something have in common: this part of the panel's state, and how something is asked for. */
import type { Answer, Work } from '../../protocol'
import type { Asker } from '../ask'
import type { Clock } from '../clock'
import type { Rec } from '../logic/records'
import type { Beside } from '../shell/page'
import type { Notice, Store } from '../store'
import type { CircleDialog, CircleState } from './state'

/** What the panel has open beside the lists when it shows the box; and the sessions of somebody who left. */
export const [BOX, LEFT] = ['box', 'left']

export type Needs = {
  store: Store; asker: Asker; clock: Clock
  /** `way`: a button beside the words, for what can be done about it right there. */
  tell: (tone: Notice['tone'], text: string, way?: Notice['way']) => void
  /** @returns whether it was begun; its job is in the store then */
  begin: (work: Work) => Promise<boolean>
  isInSight: () => boolean
  openBeside: (beside: Beside, deeper?: boolean) => void
  closeBeside: () => void
  openSession: (key: string) => void
  /** Puts words into the box of a session, as the server calls it. @returns whether they are written down */
  writeDraft: (sessionId: string, text: string) => Promise<boolean>
  /** The same under what stands there, for words that came back. */
  giveBack: (sessionId: string, words: string) => Promise<boolean>
  readWorkspaces: (project: string) => Promise<unknown>
  readAgents: (workspaceId: string) => Promise<unknown>
}

export type Base = ReturnType<typeof createBase>

export function createBase({ store, tell }: Pick<Needs, 'store' | 'tell'>) {
  const get = () => store.get().circle
  const set = (change: Partial<CircleState> | ((now: CircleState) => Partial<CircleState>)) => store.set(({ circle }) => ({ circle: { ...circle, ...(typeof change === 'function' ? change(circle) : change) } }))
  const openDialog = (about: CircleDialog) => store.set({ dialog: { kind: 'circle', about } })
  const closeDialog = () => store.set({ dialog: null })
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

  return { get, set, openDialog, closeDialog, recOf, doing }
}
