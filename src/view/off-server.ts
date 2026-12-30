/**
 * A session of this person's own that is not on the server any more: they do not share it any more, here or on another
 * computer, or an administrator has deleted it. It goes on as it is on its computer, so nothing of it is taken away here:
 * its page stays and is read from there (`reader.ts` goes by the name that it is asked for by), and what stands in its box
 * is in that box. A colleague's is nothing they know of any more, and is not for here.
 */
import { withoutServer } from './logic/records'
import type { Back, Store } from './store'

type Needs = {
  store: Store
  /** What stands in the box of a session, into the box of the one that it is now. */
  moveDraft(from: string, to: Back): void
}

/** So many are known. */
const MOST = 50

export function createOffServer({ store: { get, set }, moveDraft }: Needs) {
  /** This person stops sharing it here, or has: they know why it is not there. It is kept, as they can be told of what did not arrive in it for as long as they have not decided about that. */
  const isStoppedHere = (id: string) => get().stoppedHere.includes(id)

  return {
    isStoppedHere,
    /** `is`: false where that did not work out. */
    stopsHere(id: string, is: boolean): void {
      set(({ stoppedHere }) => ({ stoppedHere: [...stoppedHere.filter((one) => one !== id), ...(is ? [id] : [])].slice(-MOST) }))
    },
    /** @returns whether it goes on so: not one that is on none of their computers, as far as is known */
    goesOn(key: string): boolean {
      const { records: { [key]: rec }, drafts } = get()
      if (!rec?.id || !rec.own || !rec.ownId) return false
      const { id, ownId, title, thread } = rec
      if (drafts[id]) moveDraft(id, { id: ownId, title, canEdit: true, ...(thread && { thread }) })
      // The dialog about continuing it is about the one on the server; and where they stop sharing it, there is nothing more to ask.
      set(({ records, dialog }) => {
        const isOver = dialog && 'key' in dialog && dialog.key === key && (dialog.kind === 'takeOver' || isStoppedHere(id))
        return { records: withoutServer(records, key), dialog: isOver ? null : dialog }
      })
      return true
    }
  }
}

export type OffServer = ReturnType<typeof createOffServer>
