/** The iterations, the defects of one of them, and what waits for this person. */
import type { Space } from '../../../feishu/project/protocol'
import { unread } from '../../store'
import type { Asking, ProjectNeeds } from './asking'
import { FIRST_VIEW, SHOWN, type ListView } from './state'

export function createListActs({ get, set, ask }: ProjectNeeds, { asking, read, doing }: Asking) {
  const readIterations = (anew = false) => read('iterations', () => ask('feishu.project.iterations', { anew }))
  const readSpaces = () => read('spaces', () => ask('feishu.project.spaces'))
  async function readDefects(anew = false): Promise<void> {
    const { iteration } = get()
    if (iteration) await read('defects', () => ask('feishu.project.defects', { space: iteration.space, iteration: iteration.iteration, anew }))
  }
  const readTodo = () => read('todo', () => ask('feishu.project.todo'))
  async function readNews(): Promise<void> {
    const isNewest = asking('news')
    const answer = await ask('feishu.project.news')
    if (answer.ok && isNewest()) set({ news: answer.value })
  }

  async function chooseSpaces(spaces: Space[]): Promise<void> {
    const chosen = await doing('spaces', () => ask('feishu.project.chooseSpaces', { spaces }))
    if (!chosen) return
    set({ spaces: { value: chosen, reading: false, failure: null } })
    await readIterations(true)
  }
  /** @returns why not; '' when it is among them now */
  async function addSpace(typed: string): Promise<string> {
    let why = ''
    const space = await doing('add space', () => ask('feishu.project.findSpace', { typed }), (text) => { why = text })
    if (space) await chooseSpaces([...(get().spaces.value?.chosen ?? []).filter(({ key }) => key !== space.key), space])
    return why
  }

  function openIteration({ space, id, name }: { space: string; id: string; name: string }, view: Partial<ListView> = {}): void {
    const isSame = get().iteration?.iteration === id
    asking('defects')
    set((now) => ({ iteration: { space, iteration: id, name }, isMaking: false, view: { ...(isSame ? now.view : FIRST_VIEW), ...view }, ...(!isSame && { defects: unread() }) }))
    void readDefects()
  }
  function closeIteration(): void {
    set({ iteration: null, isMaking: false })
    void readIterations()
  }
  const setView = (view: Partial<ListView>) => set((now) => ({ view: { ...now.view, shown: SHOWN, ...view } }))
  const showMore = () => set(({ view }) => ({ view: { ...view, shown: view.shown + SHOWN } }))
  /** `isFolded`: what it is now. */
  const toggle = (group: string, isFolded: boolean) => set(({ folded }) => ({ folded: { ...folded, [group]: !isFolded } }))

  return { readIterations, readSpaces, readDefects, readTodo, readNews, chooseSpaces, addSpace, openIteration, closeIteration, setView, showMore, toggle }
}
export type ListActs = ReturnType<typeof createListActs>
