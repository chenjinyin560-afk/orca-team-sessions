/** The pages between 会话 and 待办, in the order of their tabs: one line each. What a page is, page.ts says. */
import { feishu } from '../feishu'
import { knowledge } from '../knowledge'
import { skills } from '../skills'
import type { State } from '../store'
import type { Page, Shown, Started } from './page'

export const PAGES: Page[] = [feishu, knowledge, skills]

/** Those that this server has the block for. */
export const pagesIn = <P extends Pick<Started, 'block'>>(pages: P[], { status }: Pick<State, 'status'>): P[] => pages.filter(({ block }) => status.value?.blocks?.includes(block))

/** The page that is on screen; 会话 while the server does not have the one that was chosen, which comes back with its block. */
export const pageIn = (state: Pick<State, 'page' | 'status'>): Shown => (state.page === 'todo' || pagesIn(PAGES, state).some(({ id }) => id === state.page) ? state.page : 'sessions')

/** Which part of a page is on screen, by its switch; where something else has the place of that, the one that was chosen before. '': there is none to choose. */
export function halfIn(page: Started, state: State): string {
  const [halves, chosen = ''] = [page.halves(state), state.halves[page.id]]
  return halves.length === 0 ? chosen : (halves.find(({ id }) => id === chosen) ?? halves[0]).id
}

/** What the pages want to find again after Orca was started anew. */
export const keptOf = (pageStates: State['pageStates']): State['pageStates'] => Object.fromEntries(PAGES.flatMap(({ id, kept }) => {
  const state = pageStates[id] as Record<string, unknown> | undefined
  return state && kept.length > 0 ? [[id, Object.fromEntries(kept.filter((name) => state[name] !== undefined).map((name) => [name, state[name]]))]] : []
}))
