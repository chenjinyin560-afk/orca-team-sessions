/** The spaces, their iterations, and the defects of the one that is chosen. */
import type { Defects, Space } from '../../../feishu/project/protocol'
import { unread } from '../../store'
import type { AroundActs } from './around-acts'
import type { Asking, ProjectNeeds } from './asking'
import { FIRST_VIEW, SHOWN, type ListView } from './state'

type Wanted = { space: string; id: string; name: string }

export function createListActs({ get, set, ask, around, panel }: ProjectNeeds, { asking, read, doing, isTheirs }: Asking, { readGroup, readWork }: AroundActs) {
  async function readIterations(anew = false): Promise<void> {
    await read('iterations', () => ask('feishu.project.iterations', { anew }))
    openFirst()
  }
  const readSpaces = () => read('spaces', () => ask('feishu.project.spaces'))
  async function readDefects(anew = false): Promise<void> {
    const { iteration } = get()
    if (!iteration) return
    await read('defects', () => ask('feishu.project.defects', { space: iteration.space, iteration: iteration.iteration, anew }))
    const { value, failure } = get().defects
    if (failure || value?.iteration !== iteration.iteration) return
    await Promise.all([readGroup(iteration), readWork(value.defects.filter(({ isDone }) => !isDone).map(({ number }) => number))])
  }

  /** What was on screen the last time, at once and while Feishu is being asked. What Feishu has said meanwhile is newer. */
  async function showSeen(): Promise<void> {
    if (get().iterations.value) return
    const isNewest = asking('seen')
    const answer = await ask('feishu.project.seenLists')
    if (!isNewest() || !answer.ok || !answer.value) return
    const { login, iterations, spaces, defects } = answer.value
    if (!isTheirs(login)) return
    set((now) => ({
      login, ...(iterations && !now.iterations.value && { iterations: { ...now.iterations, value: iterations } }), ...(spaces && !now.spaces.value && { spaces: { ...now.spaces, value: spaces } })
    }))
    const last = defects && get().iterations.value?.iterations.find(({ id, isDone }) => id === defects.iteration && !isDone)
    if (last && !get().iteration) openIteration(last, defects)
    openFirst()
  }
  async function showSeenDefects({ space, id }: Wanted): Promise<void> {
    const isNewest = asking('seen defects')
    const answer = await ask('feishu.project.seenDefects', { space, iteration: id })
    if (!isNewest() || !answer.ok || !answer.value) return
    const { value } = answer
    set((now) => (now.iteration?.iteration === id && !now.defects.value ? { defects: { ...now.defects, value } } : {}))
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
  /** `before`: what was in it the last time, where that is known already. */
  function openIteration({ space, id, name }: Wanted, before: Defects | null = null): void {
    const isSame = get().iteration?.iteration === id
    asking('defects')
    set((now) => ({ space, iteration: { space, iteration: id, name }, isMaking: false, view: isSame ? now.view : FIRST_VIEW, ...(!isSame && { defects: { ...unread(), value: before } }) }))
    if (!isSame && !before) void showSeenDefects({ space, id, name })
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

  return { showSeen, readIterations, readSpaces, readDefects, chooseSpaces, addSpace, pickIteration, pickSpace, setView, showMore }
}
export type ListActs = ReturnType<typeof createListActs>
