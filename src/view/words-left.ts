/**
 * Words that this person wrote into a session which they cannot see any more: those that did not arrive, and what stood in
 * the box and was not sent. Of any other session they stand in that; these have no place but the notice that says so. To have been shown settles nothing: they stay written down,
 * and are told of again whenever the panel is opened, until this person closes that notice. Should they see the session
 * again, their words stand in it as before.
 */
import { isUnshared } from '../unshared'
import type { Asker } from './ask'
import { goneWords } from './logic/not-there'
import { isSaying, undelivered, type Message } from './logic/outgoing'
import type { Notice, Store } from './store'

type Needs = { store: Store; asker: Asker; tell(tone: Notice['tone'], text: string, job?: string, prompt?: string, way?: Notice['way'], gone?: Notice['gone']): void }

export function createWordsLeft({ store: { get, set }, asker, tell }: Needs) {
  const noticeOf = (id: string) => get().notices.find(({ gone }) => gone?.id === id)
  const isToldGone = (id: string) => noticeOf(id) !== undefined
  const wordsFor = (id: string) => undelivered(get()).filter((one) => one.id === id)
  const halfFor = (id: string) => (get().drafts[id]?.trim() ? get().drafts[id] : undefined)
  const namesOf = (words: Message[]) => words.map(({ messageId }) => messageId).join()

  /** Says that the session is not there any more for this person, with what they wrote into it: in one notice, in the place of any that told of one of these words alone. */
  function tellGone(id: string): void {
    const { records, titles, jobs, notices } = get()
    const [before, words, half] = [noticeOf(id), wordsFor(id), halfFor(id)]
    if (before && namesOf(before.gone!.words) === namesOf(words) && before.gone!.half === half) return
    const ofIt = jobs.filter(isSaying).filter(({ work }) => work.id === id).map((job) => job.id)
    set({ notices: notices.filter(({ gone, job }) => gone?.id !== id && !(job && ofIt.includes(job))) })
    const rec = Object.values(records).find((one) => one.id === id)
    const known = rec ?? words[0] ?? (titles[id] === undefined ? undefined : { title: titles[id] })
    tell('warn', before?.text ?? goneWords(known), undefined, undefined, undefined, { id, words, ...(half !== undefined && { half }) })
  }

  /** The server is asked, as it alone knows; where it cannot be, nothing is said. */
  async function tellIfGone(id: string): Promise<void> {
    if (isUnshared(id)) return
    const answer = await asker.ask('session.get', { id })
    if (!answer.ok) return
    if (answer.value) return set(({ notices }) => ({ notices: notices.filter(({ gone }) => gone?.id !== id) }))
    if (wordsFor(id).length > 0 || halfFor(id) !== undefined) tellGone(id) // it can have been decided about meanwhile
  }

  return {
    isToldGone, tellGone, tellIfGone,
    /** Looks after all words that did not arrive or were not sent: those of a session that is there stand in it. */
    look: () => new Set([...undelivered(get()).map(({ id }) => id), ...Object.keys(get().drafts).filter(halfFor)]).forEach((id) => void tellIfGone(id))
  }
}

export type WordsLeft = ReturnType<typeof createWordsLeft>
