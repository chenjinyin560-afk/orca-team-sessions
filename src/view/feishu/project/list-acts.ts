/** The spaces, their iterations, and the defects of the one that is chosen. */
import type { Space } from '../../../feishu/project/protocol'
import { unread } from '../../store'
import type { Asking, ProjectNeeds } from './asking'
import { FIRST_VIEW, SHOWN, type ListView } from './state'

type Wanted = { space: string; id: string; name: string }

export function createListActs({ get, set, ask, around, panel }: ProjectNeeds, { asking, read, doing }: Asking) {
  async function readIterations(anew = false): Promise<void> {
    await read('iterations', () => ask('feishu.project.iterations', { anew }))
    openFirst()
  }
  const readSpaces = () => read('spaces', () => ask('feishu.project.spaces'))
  async function readDefects(anew = false): Promise<void> {
    const { iteration } = get()
    if (iteration) await read('defects', () => ask('feishu.project.defects', { space: iteration.space, iteration: iteration.iteration, anew }))
  }

  async function chooseSpaces(spaces: Space[]): Promise<void> {
    const chosen = await doing('spaces', () => ask('feishu.project.chooseSpaces', { spaces }))
    if (!chosen) return
    const isGone = !chosen.chosen.some(({ key }) => key === get().space)
    set({ spaces: { value: chosen, reading: false, failure: null }, ...(isGone && { space: null, iteration: null }) })
    await readIterations(true)
  }
  /** It is on screen then: whoever adds one wants to look into it. @returns why not; '' when it is among them now */
  async function addSpace(typed: string): Promise<string> {
    let why = ''
    const space = await doing('add space', () => ask('feishu.project.findSpace', { typed }), (text) => { why = text })
    if (space) {
      await chooseSpaces([...(get().spaces.value?.chosen ?? []).filter(({ key }) => key !== space.key), space])
      pickSpace(space.key)
    }
    return why
  }

  /** As long as none is chosen: one in which something waits for this person, or else the first that goes on. */
  function openFirst(): void {
    const { iterations: { value }, iteration, space } = get()
    if (iteration || !value) return
    const here = value.iterations.filter((one) => space === null || one.space === space)
    const first = here.find(({ isDone, mine }) => !isDone && mine > 0) ?? here.find(({ isDone }) => !isDone) ?? here[0]
    if (first) openIteration(first)
  }
  function openIteration({ space, id, name }: Wanted): void {
    const isSame = get().iteration?.iteration === id
    asking('defects')
    set((now) => ({ space, iteration: { space, iteration: id, name }, isMaking: false, view: isSame ? now.view : FIRST_VIEW, ...(!isSame && { defects: unread() }) }))
    void readDefects()
  }

  /** What is open beside the list is of the one before: the new one has the place. */
  function closeOpen(): void {
    for (let left = panel().beside.length; left > 0; left--) around.closeBeside()
  }
  function pickIteration(one: Wanted): void {
    closeOpen()
    openIteration(one)
  }
  function pickSpace(space: string): void {
    closeOpen()
    set({ space, iteration: null, isMaking: false })
    openFirst()
  }

  const setView = (view: Partial<ListView>) => set((now) => ({ view: { ...now.view, shown: SHOWN, ...view } }))
  const showMore = () => set(({ view }) => ({ view: { ...view, shown: view.shown + SHOWN } }))

  return { readIterations, readSpaces, readDefects, chooseSpaces, addSpace, pickIteration, pickSpace, setView, showMore }
}
export type ListActs = ReturnType<typeof createListActs>
