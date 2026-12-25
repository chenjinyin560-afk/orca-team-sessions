/**
 * What is open on the right belongs to the page that it was opened on, and to the part of that which its switch chose:
 * from another one it is not seen, and it is there again when one comes back. It is seen here whatever changed the page,
 * so that nobody who goes to one has to think of it.
 */
import type { State, Store } from '../store'
import type { Beside, Started } from './page'
import { halfIn, pageIn } from './pages'

type Right = { open: string | null; beside: Beside[] }
type Needs = { store: Store; pages: Started[]; closeSession(): void; openSession(key: string): void }

export function keepRightSides({ store: { get, set, watch }, pages, closeSession, openSession }: Needs): void {
  /** Those of the pages that are not on screen. */
  const kept = new Map<string, Right>()
  /** The part of each page that is there before another was chosen: a page can be without its switch for a while. */
  const firsts = new Map<string, string>()
  let before: (Right & { side: string }) | null = null

  /** Whose right side it is that is on screen. The two lists of 会话 share one, as a session can be in both. */
  function sideOf(state: State): string {
    const shown = pageIn(state)
    const page = pages.find(({ id }) => id === shown)
    if (!page) return shown
    const [first] = page.halves(state)
    if (first) firsts.set(shown, first.id)
    return `${shown} ${halfIn(page, state) || firsts.get(shown) || ''}`
  }

  watch(() => {
    const state = get()
    // Which pages there are is not known before.
    if (!state.status.value?.me) {
      before = null
      return kept.clear()
    }
    const [last, now] = [before, { side: sideOf(state), open: state.open, beside: state.beside }]
    before = now
    if (!last || last.side === now.side) return
    kept.set(last.side, { open: last.open, beside: last.beside })
    // Whoever went there to open something has opened it by the same step.
    if (now.open !== last.open || now.beside !== last.beside) return
    const { open, beside } = kept.get(now.side) ?? { open: null, beside: [] }
    kept.delete(now.side)
    before = { side: now.side, open, beside }
    if (state.open !== null) closeSession()
    set({ beside })
    if (open !== null) openSession(open)
  })
}
