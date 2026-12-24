/**
 * Where each screen on the lists' side is scrolled to: one comes back to that place, from another screen and after the
 * panel was closed. It is told with every step of the wheel and written down once that has stopped, as every change of
 * the store draws the whole panel.
 */
import { onceQuiet, type Clock } from './clock'
import { listedOf } from './logic/own-computers'
import { pageIn } from './shell/pages'
import type { State, Store } from './store'

/** `team` and `mine` for 会话, `todo`, `settings`, and for any other page its name with the part that its switch chose. */
export type Screen = string
/** How many pixels of each are above what is seen. */
export type Places = Record<Screen, number>

export const screenIn = (state: State, half: string): Screen => {
  const page = pageIn(state)
  return state.inSettings ? 'settings' : page === 'sessions' ? state.tab : page === 'todo' ? page : `${page} ${half}`
}

const WRITTEN_AFTER = 200

export function createPlaces({ get, set }: Store, clock: Clock) {
  const now: Places = {}
  const written = onceQuiet(clock, WRITTEN_AFTER, () => set(({ scrolled }) => ({ scrolled: { ...scrolled, ...now } })))
  return {
    scrolledTo(screen: Screen, top: number): void {
      now[screen] = top
      written.ask()
    },
    placeOf: (screen: Screen): number => now[screen] ?? get().scrolled[screen] ?? 0
  }
}

/**
 * What the screen shows, as far as a place in it means anything: other words, another filter or another computer is
 * another list, which begins at its top. null: it is not read yet, and there is nothing to scroll.
 */
export function contentsOf(state: State, screen: Screen): string | null {
  const { team, ownView, computers, settings, status } = state
  if (screen === 'team') return team.value && JSON.stringify([team.value.searched, team.value.narrowed])
  if (screen === 'mine') return listedOf(state).length > 0 ? JSON.stringify(ownView) : null
  if (screen !== 'settings') return screen
  const read = [computers, settings.rules, ...(status.value?.me?.isAdmin ? [settings.members, settings.log] : [])]
  return read.every(({ value }) => value !== null) ? 'settings' : null
}
