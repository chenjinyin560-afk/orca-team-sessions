/** Another copy of the plugin in the same Orca: whether there is one, and what this person wants done about it. */
import type { OtherCopy } from '../../two-copies/protocol'
import type { Failure } from '../../protocol'
import type { Asker } from '../ask'
import type { Store } from '../store'

/** `isMoving`: they want to go on with this one, and read how. `doing`: what was pressed, until it is answered; `failure`: why the last press did nothing. */
export type CopiesState = { other: OtherCopy | null; isMoving: boolean; doing: 'show' | 'this' | 'other' | null; failure: Failure | null }

export const initialCopies = (): CopiesState => ({ other: null, isMoving: false, doing: null, failure: null })

export function createCopyActs({ get, set }: Store, asker: Asker) {
  const change = (part: Partial<CopiesState>) => set(({ copies }) => ({ copies: { ...copies, ...part } }))

  /** Orca is asked each time that the panel comes in sight: either can be turned off in its settings as well. Where it does not say, what it said before stands. */
  async function readCopies(): Promise<void> {
    const answer = await asker.ask('copies.other')
    if (answer.ok) change({ other: answer.value })
  }

  async function doIt(doing: NonNullable<CopiesState['doing']>): Promise<void> {
    if (get().copies.doing) return
    change({ doing, failure: null })
    const answer = await (doing === 'show' ? asker.ask('copies.showOther') : asker.ask('copies.turnOff', { which: doing }))
    // Turned off, this one can say nothing any more: that nobody answered is how it goes then.
    const isGone = doing === 'this' && !answer.ok && answer.kind === 'unsure'
    change({ doing: null, failure: answer.ok || isGone ? null : answer })
    if (doing === 'other') await readCopies()
  }

  return {
    readCopies: () => void readCopies(),
    moveHere: () => change({ isMoving: !get().copies.isMoving }),
    showOtherCopy: () => void doIt('show'),
    turnOffCopy: (which: 'this' | 'other') => void doIt(which)
  }
}
