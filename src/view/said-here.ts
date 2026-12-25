/**
 * Some of what is said on top is about what is on screen just then: 这是你自己的会话, 这条还在排着. On another page it is not true any
 * more, or nobody knows what it speaks of. So it goes away with what it was about; what stands for itself stays until its time is up,
 * or it was read.
 */
import type { Notice, State, Store } from './store'
import { keyOfBeside } from './shell/page'
import { screenIn } from './places'

/** What is on screen: the page with its half, and what is open beside it or in its place. `half`: which half of that page is chosen. */
export const whereIn = (state: State, half: string): string => {
  const beside = state.beside.at(-1)
  return JSON.stringify([screenIn(state, half), state.open ?? (beside && keyOfBeside(beside)) ?? null])
}

/** @param where what is on screen now, by `whereIn` @returns says something of just that; `tell` gives the id of what it said */
export function createSaidHere({ get, set, watch }: Store, where: () => string, tell: (tone: Notice['tone'], text: string) => number) {
  watch(() => {
    if (!get().notices.some(({ about }) => about !== undefined)) return
    const now = where()
    const isOver = ({ about }: Notice) => about !== undefined && about !== now
    if (get().notices.some(isOver)) set(({ notices }) => ({ notices: notices.filter((one) => !isOver(one)) }))
  })
  return (tone: Notice['tone'], text: string): void => {
    const [id, about] = [tell(tone, text), where()]
    set(({ notices }) => ({ notices: notices.map((one) => (one.id === id ? { ...one, about } : one)) }))
  }
}
