/**
 * What is new in a session since this person looked at it last, from what the panel knows by itself: it writes down how
 * new what they saw was. Only of sessions they have looked at in this Orca; what else is not read yet, no one knows here.
 */
import type { Rec } from './logic/records'
import { isRunning } from './logic/states'
import type { Sight } from './sight'
import type { State, Store } from './store'

/** That many of the sessions that were looked at last are remembered. */
const REMEMBERED = 300

/** One that runs says something new every second, and its row says that it runs: it has news once it has stopped, as in Orca. */
export const hasNews = ({ key, updatedAt, state }: Rec, seen: State['seen']): boolean => updatedAt > (seen[key] ?? Infinity) && !isRunning(state)

/** While a session is open and its end is on screen, all of it is seen; who has gone back to read has seen what was there when they left the end. With the panel out of sight nothing is. */
export function watchWhatIsSeen({ get, set, watch }: Store, sight: Sight): void {
  watch(() => {
    if (!sight.isInSight()) return
    const { opened, records, seen } = get()
    const rec = opened?.conversation.value && opened.following.atNewest ? records[opened.key] : undefined
    if (!rec || rec.updatedAt <= (seen[rec.key] ?? -Infinity)) return
    const { [rec.key]: _, ...others } = seen
    set({ seen: Object.fromEntries([...Object.entries(others), [rec.key, rec.updatedAt]].slice(-REMEMBERED)) })
  })
}
