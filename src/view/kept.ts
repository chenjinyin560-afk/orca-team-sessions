/**
 * What has to be there again after the panel was closed: where this person was, and what they had typed. Orca ends the
 * page without a word when the sidebar shows something else, so it is saved as it changes, a moment after the last change.
 */
import type { OrcaFrameApi } from 'orca/frame'
import type { Way } from '../protocol'
import type { Clock } from './clock'
import type { Tab } from './store'

const KEY = 'panel'
const SAVE_AFTER = 500

/** `drafts`: what was typed into sessions and not sent. `opensIn`: what this person has their sessions opened in. */
export type Kept = { tab: Tab; inSettings: boolean; open: string | null; computer: string | null; typed: string; drafts: Record<string, string>; opensIn: Way }

export type Keeper = {
  read(): Promise<Partial<Kept>>
  /**
   * Saves it a moment after it last changed, so that typing does not use up what Orca lets a panel ask. To be called
   * with every change in the panel, whatever changed: what Orca did not take is tried again with the next call.
   */
  save(kept: Kept): void
}

export function createKeeper(orca: OrcaFrameApi, clock: Clock): Keeper {
  let waiting: (() => void) | null = null
  /** What the storage has, as far as it has said so, and what is to be there. */
  let [stored, wanted] = ['', '']
  return {
    async read() {
      const kept = await orca.storage.get(KEY).catch(() => null)
      stored = wanted = JSON.stringify(kept)
      return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept as Partial<Kept> : {}
    },
    save(kept) {
      const text = JSON.stringify(kept)
      // Most calls change nothing here: those do not put off what waits to be saved, and what is saved is not saved again.
      if (text === wanted && (waiting || text === stored)) return
      wanted = text
      waiting?.()
      waiting = clock.later(SAVE_AFTER, () => {
        waiting = null
        if (text === stored) return
        // Stored only once Orca says so. What it refused is still wanted and not stored: the next call tries again.
        void orca.storage.set(KEY, kept).then(() => { stored = text }, () => {})
      })
    }
  }
}
