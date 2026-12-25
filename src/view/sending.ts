/**
 * What this person writes into sessions: the words in the box, sending them, and what became of each message. A message
 * has its id from the moment it is sent, so that it is one and the same wherever it is heard of: with this panel until
 * the worker has it, with the worker from then on. Orca may end the page at any moment. So words are written down in the
 * place they come to before they are taken away where they were: they may be in both for that moment, and are never in none.
 */
import type { Delivery, Failure, Job, Work } from '../protocol'
import { newId } from '../new-id'
import { isUnshared } from '../unshared'
import type { Asker } from './ask'
import { onceQuiet, type Clock } from './clock'
import { canSend, draftIn, draftUnder, wasPrivate, withDraft, withWordsBack } from './logic/composer'
import { turnsOf } from './logic/conversation'
import { wordsOf } from './logic/jobs'
import { isSaying, isUnsure, messageOf, stillSent, toSay, undelivered, type Message, type Sent } from './logic/outgoing'
import { readAs, type Rec } from './logic/records'
import { seenByMany } from './logic/shared-with'
import { onceMore } from './once-more'
import type { Opened } from './opened'
import type { Reader } from './reader'
import type { Back, Notice, Store } from './store'
import { unsentIn, type Named, type Unsent, type UnsentKeeper } from './unsent'
import type { WordsLeft } from './words-left'

/** What is typed is saved so long after the last key, so that typing does not use up what Orca lets a panel ask. */
const SAVE_AFTER = 500
/** Why nobody knows of a message whether the worker has it. */
const CUT_OFF: Failure = { ok: false, kind: 'unsure', text: '送的时候面板关掉了' }
const NO_ANSWER: Failure = { ok: false, kind: 'unsure', text: '插件的后台程序没有回答' }

type Needs = {
  store: Store
  asker: Asker
  keeper: UnsentKeeper
  clock: Clock
  reader: Reader
  tell(tone: Notice['tone'], text: string, job?: string): void
  /** The same of the session on screen: it goes away with that. */
  tellHere(tone: Notice['tone'], text: string): void
  begin(work: Work): Promise<boolean>
  /** What the worker answered when it was asked to begin something. */
  takeJob(job: Job): void
  readJobs(): Promise<void>
  dismissJob(id: string): void
  left: WordsLeft
}

export function createSending({ store: { get, set }, asker, keeper, clock, reader: { recOf, change, acts }, tell, tellHere, begin, takeJob, readJobs, dismissJob, left }: Needs) {
  /** For each message that was sent from here, by its id: the newest turn that the conversation showed then. */
  const after = new Map<string, string | null>()
  /** The sessions of which the words in the box are as they were found when the panel was opened. */
  const untouched = new Set<string>()
  /** Those in which something was typed since it was saved last. */
  const typedIn = new Set<string>()
  /** Those that are not to be sent after all, while they waited: the worker says whether that was in time. */
  const calledOff = new Set<string>()
  const saveTyped = () => [...typedIn].forEach(save)
  const saveSoon = onceQuiet(clock, SAVE_AFTER, saveTyped)

  /** Writes down at once what of this session is nowhere but here. @returns whether Orca has it; the panel says so if not */
  async function save(id: string): Promise<boolean> {
    typedIn.delete(id)
    const isKept = await keeper.save(id, unsentIn(get(), id))
    if (isKept === get().notKept.includes(id)) set(({ notKept }) => ({ notKept: isKept ? notKept.filter((one) => one !== id) : [...notKept, id] }))
    return isKept
  }

  /** Reads what was written and not sent. A message that was being given to the worker may be there: the worker's first list tells. */
  async function readUnsent(): Promise<void> {
    const found = await keeper.read().catch((): Record<string, Unsent> => ({}))
    for (const [id, { text, title, thread, was, begun = [] }] of Object.entries(found)) {
      put(id, text, was, title === undefined ? undefined : { title, thread })
      untouched.add(id)
      set(({ begun: others }) => ({ begun: [...others, ...begun.map((one) => ({ ...one, failure: CUT_OFF }))] }))
    }
  }

  /** The login has ended. */
  function forget(): void {
    saveSoon.callOff()
    for (const all of [after, untouched, typedIn, calledOff]) all.clear()
    keeper.forget()
  }

  const jobOf = (messageId: string) => get().jobs.filter(isSaying).find(({ work }) => work.messageId === messageId)
  const begunOf = (messageId: string) => get().begun.find((one) => one.messageId === messageId)
  /** The worker has it, or it is not to be sent: it does not wait here any more. */
  const letGo = (messageId: string) => set(({ begun }) => ({ begun: begun.filter((one) => one.messageId !== messageId) }))

  /** Puts words into the box of a session. `was`: they are those of this message. `known`: what the session is called, where no list has it. */
  function put(id: string, text: string, was?: Message, known: Named | undefined = Object.values(get().records).find((one) => one.id === id) ?? was): void {
    untouched.delete(id)
    const { [id]: _, ...others } = get().takenBack
    set(({ drafts, named }) => ({
      drafts: withDraft(drafts, id, text), takenBack: was && text !== '' ? { ...others, [id]: was } : others,
      named: known ? { ...named, [id]: { title: known.title, ...(known.thread && { thread: known.thread }) } } : named
    }))
  }
  /** Its words are in the box again, under what was typed there meanwhile. */
  const putBack = (message: Message) => put(message.id, withWordsBack(get().drafts[message.id] ?? '', message.text), messageOf(message))

  /** Puts words into the box of a session, whichever is open. @returns whether they are written down: only then are they to go from where they were */
  function writeDraft(id: string, text: string): Promise<boolean> {
    put(id, text, get().takenBack[id])
    return save(id)
  }

  /** Words that were to change a message that waits, or were to go in, and did not: they are in the box of its session. */
  function giveBack(id: string, words: string): Promise<boolean> {
    return writeDraft(id, withWordsBack(get().drafts[id] ?? '', words))
  }

  /** What stands in the box of a session that is there again under another id, stands in the box of that from now on, under what was typed there. */
  function moveDraft(from: string, to: Back): void {
    const { drafts, takenBack } = get()
    put(to.id, withWordsBack(drafts[to.id] ?? '', drafts[from] ?? ''), takenBack[from], to)
    put(from, '')
    void save(to.id).then((isKept) => isKept && save(from))
  }

  function typeDraft(text: string): void {
    const rec = recOf()
    const id = rec && draftUnder(get().drafts, rec)
    if (!id) return
    put(id, text, get().takenBack[id])
    typedIn.add(id)
    saveSoon.ask()
    change({ fromBefore: false, wantsFiles: false, line: null })
  }

  /**
   * Sends what is in the box, which is empty from then on: the words stand under the conversation, and the next ones
   * can be written. They are a message of their own, also when they are the same as those before; only words that were
   * taken back to be changed, and were not, are the message they were. `now`: before all that waits. What was begun while
   * nobody else could see the session does not go into one that colleagues see before its writer has read that.
   */
  async function send(now = false): Promise<void> {
    const [rec, opened] = [recOf(), get().opened]
    const id = rec && readAs(rec)
    if (!id || !opened) return
    const { title, thread } = rec
    const [text, under] = [draftIn(get().drafts, rec), draftUnder(get().drafts, rec) ?? id]
    if (!canSend(text)) return
    if (wasPrivate(get().drafts, rec) && !opened.knowsWhoSees && isSeen(rec)) return change({ knowsWhoSees: true })
    const was = get().takenBack[under]
    const message: Message = { messageId: was?.text === text ? was.messageId : newId(), id, title, text, ...(now && { now }), ...(thread && { thread }) }
    typeDraft('')
    begins(message, opened)
    change({ knowsWhoSees: false })
    await save(id)
    if (under !== id) await save(under)
    await handOver(message)
  }

  /** It stands under the conversation from now on. */
  function begins(message: Message, { conversation: { value: read } }: Opened): void {
    after.set(message.messageId, read ? turnsOf(read).at(-1)?.id ?? null : null)
    set(({ begun }) => ({ begun: [...begun, { ...message, at: clock.now() }] }))
    acts.moved({ kind: 'toNewest' })
  }

  /**
   * Gives a message to the worker, which has its words from then on. Where nobody knows whether it has them, the message
   * stays where it stands and says so: the worker may be sending it. Only when it surely does not begin with it, which
   * it says why, are the words in the box again.
   */
  async function handOver(message: Message): Promise<void> {
    const answer = await asker.ask('jobs.start', toSay(message))
    if (answer.ok) return takeJob(answer.value)
    if (answer.kind === 'unsure') {
      failed(message.messageId, NO_ANSWER)
      return readJobs()
    }
    letGo(message.messageId)
    putBack(message)
    void save(message.id)
    tell('danger', `「${message.title}」：${answer.text}`)
  }

  const failed = (messageId: string, failure?: Failure) => set(({ begun }) => ({ begun: begun.map((one) => (one.messageId === messageId ? { ...one, failure } : one)) }))

  const isSeen = (rec: Rec) => seenByMany(rec, get().people) !== ''

  /** A message that did not surely arrive, once more: the same one, under its id. One that was for nobody else, into a session that colleagues see by now, is in the box first, where that is said. */
  function sendAgain(messageId: string): void {
    const [job, waiting, rec] = [jobOf(messageId), begunOf(messageId), recOf()]
    if (rec?.id && isUnshared((job?.work ?? waiting)?.id ?? '') && isSeen(rec)) {
      void takeBack(messageId, 'to change it')
      return change({ knowsWhoSees: wasPrivate(get().drafts, rec) })
    }
    // Of one that had gone to its session, its computer is told when that was, and looks for it there first: it knows that by the name of the message as well, but only for as long as its program runs.
    if (job) return void begin(isUnsure(job) || job.result?.isLost ? { ...job.work, ago: Math.max(0, clock.now() - job.startedAt) } : job.work)
    if (!waiting) return
    failed(messageId)
    void handOver(waiting)
  }

  /** A message that did not surely arrive goes from under the conversation: its words are in the box again, or not to be sent any more. */
  async function takeBack(messageId: string, how: 'to change it' | 'for good'): Promise<void> {
    const job = jobOf(messageId)
    const message = job?.work ?? begunOf(messageId)
    if (!message) return
    letGo(messageId)
    set(({ jobs }) => ({ jobs: jobs.filter((one) => one !== job) }))
    if (how === 'to change it') putBack(message)
    const isKept = await save(message.id)
    if (!job) return
    // The worker lets go of the words only once they are kept here. Otherwise it keeps them, and they stand where they were.
    if (isKept || how === 'for good') void asker.ask('jobs.dismiss', { id: job.id, takenBack: true })
    else void readJobs()
  }

  /** A message that has not left yet is not sent. Once the worker says so, its words are in the box again. */
  function callOff(messageId: string): void {
    const job = jobOf(messageId)
    if (!job?.waits && !job?.behind) return
    calledOff.add(messageId)
    void asker.ask('jobs.stop', { id: job.id })
  }

  /**
   * What the worker has, does not wait here any more. Words in a box that are on their way or have arrived are no draft:
   * those of a message that was sent again from another panel, or that were found here though they had been sent.
   */
  function heard(jobs: Job[]): void {
    const { begun, drafts, takenBack } = get()
    for (const { state, work: { messageId, id, text } } of jobs.filter(isSaying)) {
      const isWaiting = begun.some((one) => one.messageId === messageId)
      const isDraft = state !== 'failed' && drafts[id] === text && (takenBack[id]?.messageId === messageId || untouched.has(id))
      if (isWaiting) letGo(messageId)
      if (isDraft) put(id, '')
      // It waited in a chat, and has come back.
      if (state === 'failed' && get().sent.some((one) => one.waits && one.id === id && one.text === text)) set(({ sent }) => ({ sent: sent.filter((one) => !(one.waits && one.id === id && one.text === text)) }))
      if (isWaiting || isDraft) void save(id)
    }
  }

  /**
   * A message has ended, once for each. One that arrived stands under the conversation until that shows it. So does one
   * that did not, with why; whoever does not have that before them is told on top as well: they are somewhere else, or
   * further up in the conversation.
   */
  function saidEnded(job: Job): void {
    if (!isSaying(job)) return
    const { messageId, id } = job.work
    const { open, opened, records } = get()
    const isOpen = open !== null && (open === id || (records[open] !== undefined && readAs(records[open]) === id))
    const isInSight = isOpen && (opened?.following.atNewest ?? true)
    const words = wordsOf(job)
    const isCalledOff = calledOff.delete(messageId)
    if (job.state === 'failed') {
      if (left.isToldGone(id)) return void left.tellGone(id)
      if (isCalledOff && !isUnsure(job)) return void takeBack(messageId, 'to change it')
      if (!isInSight && words) {
        tell(words.tone, words.text, job.id)
        return void left.tellIfGone(id) // then that notice has the words, and takes the place of this one
      }
      return dismissJob(job.id) // it is read where it stands, and stays there
    }
    const newestThen = after.get(messageId)
    after.delete(messageId)
    set(({ notices }) => ({ notices: notices.filter((notice) => notice.job !== job.id) })) // that nobody knew, is not so any more
    if (left.isToldGone(id)) void left.tellGone(id)
    const { outcome, why, told } = job.result as Delivery
    if (told) tell('ok', `${told}，「${job.work.title}」在那里接着聊。`)
    if (why && outcome !== 'queued') tell('warn', `「${job.work.title}」：${why}。`)
    else if (outcome === 'repeated' && (isOpen || !words)) tellHere('ok', '这条之前已经送到了，没有再送一遍。')
    else if (outcome === 'repeated') tell('ok', words!.text)
    else if (outcome === 'queued' && why) tell('warn', `${why}。`)
    const waits = outcome === 'queued' && isUnshared(id)
    if ((outcome === 'sent' || outcome === 'repeated' || waits) && newestThen !== undefined) {
      const one: Sent = { ...messageOf(job.work), at: clock.now(), after: newestThen, ...(waits && { waits }) }
      // The conversation can have been read since, and show it already.
      const read = isOpen ? opened?.conversation.value : null
      set(({ sent, status }) => ({ sent: read ? stillSent([...sent, one], id, turnsOf(read), status.value?.me?.id ?? '', clock.now()) : [...sent, one] }))
    }
    if (isCalledOff && outcome === 'sent') tell('warn', '晚了一步：点“不送了”的时候，这句话已经在送了，现在送进去了。')
    dismissJob(job.id)
  }

  /**
   * The session of these is there again, maybe under another id: each goes into it once more, under the name that it had. Of one of which nobody knows whether it had arrived,
   * its computer is told when that was, and looks for it first.
   */
  async function sendBack(words: Message[], { id, title }: Back): Promise<void> {
    for (const { messageId } of words) {
      const [job, waiting] = [jobOf(messageId), begunOf(messageId)]
      const message = job?.work ?? waiting
      if (!message) continue
      const isMaybeThere = isUnsure(job ?? waiting!)
      const isBegun = await begin({ ...messageOf(message), kind: 'say', id, title, ...(isMaybeThere && { ago: Math.max(0, clock.now() - (job?.startedAt ?? waiting!.at)) }) })
      if (!isBegun || message.id === id) continue // `begin` says why; and under the same id, the new try has taken the place of the one before
      letGo(messageId)
      set(({ jobs }) => ({ jobs: jobs.filter((one) => one !== job) }))
      void save(message.id)
      if (job) void asker.ask('jobs.dismiss', { id: job.id, takenBack: true })
    }
  }

  /** This person has closed the notice with these words, whose session is gone: they are kept no longer. One that was sent again since, as the session is there again, goes its way. */
  function giveUp({ id, words, half }: NonNullable<Notice['gone']>): void {
    if (half !== undefined && get().drafts[id] === half) {
      put(id, '')
      void save(id)
    }
    const still = undelivered(get()).map(({ messageId }) => messageId)
    for (const { messageId } of words) if (still.includes(messageId)) void takeBack(messageId, 'for good')
  }

  return {
    /** The panel goes, or is put away: what was typed last is not waited with. */
    keepNow: saveTyped,
    read: readUnsent, forget, heard, saidEnded, giveUp, giveBack, sendBack, moveDraft, writeDraft,
    acts: { typeDraft, send: () => void send(), sendNow: () => void send(true), sayOnceMore: onceMore({ recOf, get, begins, save, handOver }), sendAgain, takeBack, callOff }
  }
}
