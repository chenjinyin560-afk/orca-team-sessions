/**
 * Words that this person wrote into a session which they cannot see any more: those that did not arrive, and what stood in
 * the box and was not sent. Of any other session they stand in that; these have no place but the notice that says so. To
 * have been shown settles nothing: they stay written down, and are told of again whenever the panel is opened, until this
 * person closes that notice.
 *
 * Should they see the session again, the notice says so: what was not sent is in its box again, and what did not arrive goes
 * in with one press. Mostly it has another id then: its owner had stopped sharing it, which deletes it on the server, and
 * shared it anew. What it is known by, is its `thread`. Where they had written nothing into it, the notice just goes then.
 */
import type { Session } from '../protocol'
import { isUnshared } from '../unshared'
import type { Asker } from './ask'
import { goneWords, stoppedWords } from './logic/not-there'
import { isSaying, isUndelivered, undelivered, unsureIn, type Message } from './logic/outgoing'
import type { Rec } from './logic/records'
import type { Back, Notice, Store } from './store'

type Needs = {
  store: Store
  asker: Asker
  tell(tone: Notice['tone'], text: string, job?: string, prompt?: string, way?: Notice['way'], gone?: Notice['gone']): void
  /** What stands in the box of a session, into the box of the one that it is now. */
  moveDraft(from: string, to: Back): void
  /** What was typed last goes into Orca's storage now, without waiting for the typing to stop. */
  keepNow(): void
  /** This person has stopped sharing it here themselves. */
  isStoppedHere(id: string): boolean
}

export function createWordsLeft({ store: { get, set }, asker, tell, moveDraft, keepNow, isStoppedHere }: Needs) {
  const noticeOf = (id: string) => get().notices.find(({ gone }) => gone?.id === id)
  const isToldGone = (id: string) => noticeOf(id) !== undefined && !noticeOf(id)!.gone!.back
  /** Of which it was told that their session's computer is there again: once of each. */
  const toldBack = new Set<string>()
  /** Counts the questions about each session: the last one that was asked, and the newest one of which the answer has been taken. */
  const [asked, taken] = [new Map<string, number>(), new Map<string, number>()]
  /** Whoever asks for a session by its name alone hears that it is gone, also where it was shared anew meanwhile and has another: that is known here by now. */
  const isBackAsAnother = (id: string) => { const back = noticeOf(id)?.gone?.back; return back !== undefined && back.id !== id }
  /** Those that were not sent as that computer was not connected. */
  const metNobody = () => get().jobs.filter(isSaying).filter((job) => isUndelivered(job) && job.result?.isAway && !toldBack.has(job.work.messageId))
  const namesOf = (words: Message[]) => words.map(({ messageId }) => messageId).join()
  const wordsFor = (id: string) => undelivered(get()).filter((one) => one.id === id)
  const halfFor = (id: string) => (get().drafts[id]?.trim() ? get().drafts[id] : undefined)
  const recWith = (id: string) => Object.values(get().records).find((one) => one.id === id)
  const isOpen = (id: string) => {
    const { open, records } = get()
    return open !== null && (open === id || records[open]?.id === id)
  }

  /** The server only says that a session is not there. Whether its owner is, is asked anew: the lists can be from before. */
  async function hasLeft({ mine, ownerId }: Rec): Promise<boolean> {
    if (mine) return false
    const people = await asker.ask('team.people')
    return people.ok && !people.value.some((one) => one.id === ownerId)
  }

  /** Says that the session is not there any more for this person, with what they wrote into it: in one notice, in the place of any that told of one of these words alone. Whoever stopped sharing it here knows that: they are told only of words. `rec`: what is known of it as this is called. `isLate`: something newer is known of it by the time that this could be said. */
  async function tellGone(id: string, rec = recWith(id), isLate = () => isBackAsAnother(id)): Promise<void> {
    const isOwnerGone = rec !== undefined && await hasLeft(rec) // of one of their own, what stood in its box is in that of the one that it is now by then
    if (isLate()) return
    const [there, words, half, isStopped] = [noticeOf(id), wordsFor(id), halfFor(id), isStoppedHere(id)]
    if (isStopped && words.length === 0 && half === undefined) return drop(id)
    const called = rec ?? words[0] ?? get().named[id]
    const known = isStopped && called ? stoppedWords(called) : rec && goneWords(rec, isOwnerGone)
    const before = there?.gone?.back ? undefined : there // it was there again, and is gone once more
    if (before && namesOf(before.gone!.words) === namesOf(words) && before.gone!.half === half && (!known || known === before.text)) return
    const thread = rec?.thread ?? there?.gone?.thread
    put(known ?? before?.text ?? goneWords(words[0] ?? get().named[id]), { id, words, ...(half !== undefined && { half }), ...(thread && { thread }), ...(isStopped && { isStopped: true as const }) })
  }

  const drop = (id: string) => set(({ notices }) => ({ notices: notices.filter(({ gone }) => gone?.id !== id) }))

  /** In the place of whatever told of this session before, and of any that told of one of these words alone. Whoever reads there what they had written takes it for kept, so it is: the page can end the moment after. */
  function put(text: string, gone: NonNullable<Notice['gone']>): void {
    keepNow()
    const ofIt = get().jobs.filter(isSaying).filter(({ work }) => work.id === gone.id).map((job) => job.id)
    drop(gone.id)
    set(({ notices }) => ({ notices: notices.filter(({ job }) => !(job && ofIt.includes(job))) }))
    tell('warn', text, undefined, undefined, undefined, gone)
  }

  /** It is there again. Under the id that it had, and with nothing said of it so far, all of these words stand in it. Where one may only read now, there is no box: half a sentence stays in the notice. */
  function tellBack(id: string, { id: now, title, canEdit, thread }: Back): void {
    const [before, words, half] = [noticeOf(id), wordsFor(id), halfFor(id)]
    if (now === id && !before) return
    const goesIn = half !== undefined && (now !== id || before?.gone?.half !== undefined)
    if (goesIn && canEdit && now !== id) moveDraft(id, { id: now, title, canEdit, thread })
    const isInBox = canEdit && (goesIn || Boolean(before?.gone?.back?.isInBox))
    const stays = canEdit ? undefined : half
    if (words.length === 0 && stays === undefined && (!isInBox || isOpen(now))) return drop(id)
    const isMaybeThere = canEdit && unsureIn(get(), [id]).length > 0
    const text = `「${title}」现在又看得到了${canEdit ? '。' : '，不过只能看，话送不进去。'}${isInBox ? '你写了一半的话在它的框里。' : ''}${isMaybeThere ? '有的不确定送到没有：再发一次的时候会先在里面找，已经有的不会再送。' : ''}`
    if (before?.gone?.back?.id === now && before.text === text && namesOf(before.gone.words) === namesOf(words) && before.gone.half === stays) return
    put(text, { id, words, ...(stays !== undefined && { half: stays }), ...(thread && { thread }), back: { id: now, title, canEdit, isInBox } })
  }

  /** Nothing sends them by itself, so whoever wrote them is told that they can go now. Whoever has the session open reads it there. */
  function tellIfBack(id: string, { mine, owner, title, lastState, disconnected }: Session): void {
    const back = metNobody().filter(({ work }) => work.id === id)
    if (back.length === 0 || lastState || disconnected) return
    for (const { work } of back) toldBack.add(work.messageId)
    if (isOpen(id)) return
    set(({ notices }) => ({ notices: notices.filter(({ job }) => !back.some((one) => one.id === job)) }))
    tell('warn', `${mine ? '那台电脑' : `${owner} 的电脑`}连上了，你发到「${title}」的${back.length > 1 ? ` ${back.length} 句话` : '那句话'}还没送进去。`, back.at(-1)!.id)
    set(({ notices }) => ({ notices: notices.map((one) => (one.job === back.at(-1)!.id ? { ...one, isBack: true as const } : one)) }))
  }

  /** The server is asked, as it alone knows; where it cannot be, nothing is said. */
  async function tellIfGone(id: string): Promise<void> {
    if (isUnshared(id)) return
    const thread = noticeOf(id)?.gone?.thread ?? wordsFor(id).find((one) => one.thread)?.thread ?? get().named[id]?.thread
    const nth = (asked.get(id) ?? 0) + 1
    asked.set(id, nth)
    const isLate = () => (taken.get(id) ?? 0) > nth
    const answer = await asker.ask('session.get', { id, ...(thread && { thread }) })
    if (!answer.ok || isLate()) return
    taken.set(id, nth)
    if (answer.value) return answer.value.id !== id || noticeOf(id) ? tellBack(id, answer.value) : tellIfBack(id, answer.value)
    if (wordsFor(id).length > 0 || halfFor(id) !== undefined) await tellGone(id, undefined, isLate) // it can have been decided about meanwhile
    else if (noticeOf(id)?.gone?.back) drop(id) // it was there again, and is gone once more
  }

  return {
    isToldGone, tellGone, tellIfGone,
    /** The same where it is on screen already that the session is gone: only of what did not arrive in it, which has no other place then. */
    tellOfWords: (id: string) => void (wordsFor(id).length > 0 && tellGone(id)),
    /** Looks after all words that did not arrive or were not sent: those of a session that is there stand in it. */
    look: () => new Set([...undelivered(get()).map(({ id }) => id), ...Object.keys(get().drafts).filter(halfFor)]).forEach((id) => void tellIfGone(id)),
    /** Something is another with the sessions: one that was gone may be there again, or the computer of one. */
    lookForBack: () => new Set([...get().notices.flatMap(({ gone }) => gone?.id ?? []), ...metNobody().map(({ work }) => work.id)]).forEach((id) => void tellIfGone(id)),
    /** The team's list was read anew. One that stood there, with half a sentence in its box, and does not now, may be gone: nothing else would say so while it is not open. */
    lookForUnlisted: (before: string[], now: string[]) => before.filter((key) => !now.includes(key)).forEach((key) => {
      const id = get().records[key]?.id
      if (id && halfFor(id) !== undefined) void tellIfGone(id)
    })
  }
}

export type WordsLeft = ReturnType<typeof createWordsLeft>
