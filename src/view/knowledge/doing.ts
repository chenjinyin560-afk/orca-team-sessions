/** How anything is done on the page 知识: once at a time under its name, with why it did not work where the name is shown, and with the way back on top. */
import type { Deed, Done } from '../../knowledge/protocol'
import type { Answer, Failure } from '../../protocol'
import type { Needs } from '../shell/page'
import { notSo } from '../still-so'
import type { Reading } from './reading'
import type { Half, KnowledgeState } from './state'
import { doneWords } from './words'

/** Long enough to read it; and what can be taken back, for as long as the server takes it back (`UNDO_FOR` in server/knowledge/entries.mjs). */
const [LAST_FOR, UNDO_FOR] = [12_000, 10 * 60_000]

export function createDoing({ get, set, ask, clock }: Needs<KnowledgeState>, { readPage, readBeside }: Pick<Reading, 'readPage' | 'readBeside'>) {
  const without = (failed: Record<string, Failure>, name: string) => Object.fromEntries(Object.entries(failed).filter(([one]) => one !== name))

  /** Does one thing under one name, once at a time. @returns null when it did not work, which is said where the name is shown */
  async function act<T>(name: string, asked: () => Promise<Answer<T>>): Promise<{ value: T } | null> {
    if (get().doing.includes(name)) return null
    set(({ doing, failed }) => ({ doing: [...doing, name], failed: without(failed, name) }))
    const answer = await asked()
    set(({ doing, failed }) => ({ doing: doing.filter((one) => one !== name), failed: answer.ok ? failed : { ...failed, [name]: answer } }))
    return answer.ok ? { value: answer.value } : null
  }

  function say(half: Half, text: string, undo: string | null): void {
    if (!text) return
    const [lasts, last] = [undo ? UNDO_FOR : LAST_FOR, { half, text, undo, until: clock.now() + (undo ? UNDO_FOR : LAST_FOR) }]
    set({ last })
    clock.later(lasts, () => set(({ last: now }) => (now === last ? { last: null } : {})))
  }

  /** What stands there of it can be of the last time: then it is read first. */
  const notAsSeen = (deed: Deed) => notSo(() => {
    const { value, isLast } = get().page
    const id = 'id' in deed ? deed.id : null
    return { isLast, what: [value?.entries.find((one) => one.id === id), value?.proposals.find((one) => one.id === id)] }
  }, readPage)

  /** @param half where that is said @returns what came of it, or null */
  async function carryOut(half: Half, name: string, deed: Deed, wasOut = false): Promise<Done | null> {
    const done = await act(name, async () => await notAsSeen(deed) ?? ask('knowledge.do', deed))
    if (!done) return null
    say(half, doneWords(deed, done.value, wasOut), done.value.undo ?? null)
    await readPage()
    readBeside()
    return done.value
  }

  return { act, carryOut, without }
}
