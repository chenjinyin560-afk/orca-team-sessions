/** How anything is done on the page 知识: once at a time under its name, with why it did not work where the name is shown, and with the way back on top. */
import type { Deed, Done } from '../../knowledge/protocol'
import type { Answer, Failure } from '../../protocol'
import type { Needs } from '../shell/page'
import type { Reading } from './reading'
import type { KnowledgeState } from './state'
import { doneWords } from './words'

/** Long enough to read it and to press beside it. */
const LAST_FOR = 12_000

export function createDoing({ get, set, ask, clock }: Needs<KnowledgeState>, { readPage, readBeside }: Pick<Reading, 'readPage' | 'readBeside'>) {
  let nthLast = 0

  const without = (failed: Record<string, Failure>, name: string) => Object.fromEntries(Object.entries(failed).filter(([one]) => one !== name))

  /** Does one thing under one name, once at a time. @returns null when it did not work, which is said where the name is shown */
  async function act<T>(name: string, asked: () => Promise<Answer<T>>): Promise<{ value: T } | null> {
    if (get().doing.includes(name)) return null
    set(({ doing, failed }) => ({ doing: [...doing, name], failed: without(failed, name) }))
    const answer = await asked()
    set(({ doing, failed }) => ({ doing: doing.filter((one) => one !== name), failed: answer.ok ? failed : { ...failed, [name]: answer } }))
    return answer.ok ? { value: answer.value } : null
  }

  function say(text: string, undo: string | null = null): void {
    if (!text) return
    const mine = ++nthLast
    set({ last: { text, undo } })
    clock.later(LAST_FOR, () => {
      if (mine === nthLast) set({ last: null })
    })
  }

  /** @returns what came of it, or null */
  async function carryOut(name: string, deed: Deed, wasOut = false): Promise<Done | null> {
    const done = await act(name, () => ask('knowledge.do', deed))
    if (!done) return null
    say(doneWords(deed, done.value, wasOut), done.value.undo ?? null)
    await readPage()
    readBeside()
    return done.value
  }

  return { act, say, carryOut, without }
}
