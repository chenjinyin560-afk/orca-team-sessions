/** The team's sessions on the left of this person's Orca: whether they stand there, putting them there and taking them away. */
import type { OrcaSide } from '../../orca-side/protocol'
import type { Answer, Change, Failure } from '../../protocol'
import type { Asker } from '../ask'
import type { Store } from '../store'

/** `value` null: not known yet, and nothing is shown for that. `going`: what was pressed and goes on. */
export type LeftState = { value: OrcaSide | null; going: 'show' | 'takeAway' | null; failure: { what: string; why: Failure } | null }
export const initialLeft = (): LeftState => ({ value: null, going: null, failure: null })

const NOT = { show: '没有显示到左边', takeAway: '没有从左边去掉' }

export function createLeftActs({ store, asker }: { store: Store; asker: Asker }) {
  const set = (change: Partial<LeftState>) => store.set(({ left }) => ({ left: { ...left, ...change } }))

  async function readLeft(): Promise<void> {
    const answer = await asker.ask('orca-side.shown')
    if (answer.ok && store.get().left.going === null) set({ value: answer.value })
  }
  async function pressed(what: 'show' | 'takeAway', ask: () => Promise<Answer<OrcaSide>>): Promise<void> {
    if (store.get().left.going !== null) return
    set({ going: what, failure: null })
    const answer = await ask()
    set(answer.ok ? { going: null, value: answer.value } : { going: null, failure: { what: NOT[what], why: answer } })
    if (!answer.ok) void readLeft() // what the worker told meanwhile was not listened to
  }

  /** The line that says what is wrong is closed; what is wrong stays as it is, and so does what this person wants. */
  async function closeLeftWhy(): Promise<void> {
    const { value } = store.get().left
    if (!value?.why) return
    set({ value: { ...value, isRead: true } })
    await asker.ask('orca-side.read', { why: value.why })
  }

  return {
    hear(change: Change): void {
      if (change.what === 'page' && change.page === 'orca-side') void readLeft()
    },
    acts: {
      readLeft, closeLeftWhy,
      showOnLeft: () => pressed('show', () => asker.ask('orca-side.show')),
      takeOffLeft: () => pressed('takeAway', () => asker.ask('orca-side.takeAway'))
    }
  }
}
