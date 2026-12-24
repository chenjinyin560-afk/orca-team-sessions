/**
 * What goes on around the session that is open: its conversation is read and kept up to date, older pages are asked
 * for, and what is written into it is sent. These are the acts for it; `acts.ts` makes them part of all the panel does.
 */
import type { Change, Delivery, Job, Work } from '../protocol'
import type { Asker } from './ask'
import { paced, type Clock } from './clock'
import { canSend, stillSent, toSay, withDraft, withoutSent, type Saying } from './logic/composer'
import * as conversation from './logic/conversation'
import { follow, START, type Moved } from './logic/following'
import { wordsOf } from './logic/jobs'
import { fromServer, withoutServer, withRecords } from './logic/records'
import { justOpened, type Opened } from './opened'
import type { Notice, Store } from './store'

/** A session that runs changes all the time; its conversation and what it is at are each read this often at most. */
const READ_EVERY = 1_000

type Needs = {
  store: Store
  asker: Asker
  clock: Clock
  tell(tone: Notice['tone'], text: string, job?: string): void
  /** @returns the job that goes on from now; null when nothing was begun, which was told */
  begin(work: Work): Promise<Job | null>
  dismissJob(id: string, forget?: boolean): void
}

export function createReader({ store, asker, clock, tell, begin, dismissJob }: Needs) {
  const { get, set } = store
  /** Counts the times a session was opened or closed: what was asked before the last one is for a session that is not on screen any more. */
  let visit = 0
  /** The newest question for the newest page; an answer to an older one comes too late. */
  let newest = 0
  /** For each message that was sent from here, by its job: the newest turn that the conversation showed then. */
  const seen = new Map<string, { after: string | null }>()

  const recOf = () => {
    const { opened, records } = get()
    return opened ? records[opened.key] : undefined
  }
  const change = (now: Partial<Opened>) => set(({ opened }) => (opened ? { opened: { ...opened, ...now } } : {}))
  const me = () => get().status.value?.me?.id ?? ''

  // ----- reading -----

  /** The words the list it was opened from was searched for, if it is among what they found. */
  function soughtFor(key: string): string[] {
    const { tab, inSettings, team } = get()
    const found = tab === 'team' && !inSettings && team.value?.searched && team.value.listed.includes(key)
    return found ? team.value!.searched.split(/\s+/).filter(Boolean) : []
  }

  /**
   * A colleague's session that no list has told of yet, as after the panel was closed, is asked for by its key, which
   * is what the server calls it. One of this person's own is known by the name it has in their files; what the server
   * calls it, only a list tells.
   */
  function openSession(key: string): void {
    visit++
    const id = get().records[key]?.id ?? (key.includes('/') ? null : key)
    set(({ drafts }) => ({ open: key, opened: justOpened(key, soughtFor(key), Boolean(id && drafts[id])) }))
    if (get().records[key]?.id) {
      void readNewest()
      void readRecord()
    } else if (id) void readRecord(id).then(readNewest)
    else void readNewest()
  }

  function closeSession(): void {
    visit++
    set({ open: null, opened: null })
  }

  /** The newest page, in the place of the one that is shown; the older pages stay while they still end where it begins. */
  async function readNewest(): Promise<void> {
    const [id, now] = [recOf()?.id, get().opened]
    if (!now) return
    if (!id) return change({ conversation: { ...now.conversation, reading: false } })
    const mine = ++newest
    change({ conversation: { ...now.conversation, reading: true } })
    const answer = await asker.ask('session.page', { id })
    const opened = get().opened
    if (mine !== newest || !opened || recOf()?.id !== id) return
    if (!answer.ok) return change({ conversation: { ...opened.conversation, reading: false, failure: answer } })
    const value = opened.conversation.value ? conversation.withNewest(opened.conversation.value, answer.value) : conversation.opened(answer.value)
    change({ conversation: { value, reading: false, failure: null }, sent: stillSent(opened.sent, conversation.turnsOf(value), me(), clock.now()) })
  }

  /**
   * What the session is at, who may write into it and the rest of its record. One that the server has no longer for
   * this person is closed, and it is said why. Nothing is offered for it from then on: not the dialog about continuing
   * it, nor its row, which the list holds until it is read anew.
   */
  async function readRecord(id = recOf()?.id): Promise<void> {
    const [key, during] = [get().opened?.key, visit]
    if (!id || !key) return
    const answer = await asker.ask('session.get', { id })
    if (during !== visit || !answer.ok) return // the lists say what could not be read
    if (answer.value) return set(({ records }) => ({ records: withRecords(records, [fromServer(answer.value!)]) }))
    const title = recOf()?.title
    closeSession()
    set(({ records, dialog }) => ({ records: withoutServer(records, key), dialog: dialog?.kind === 'takeOver' && dialog.key === key ? null : dialog }))
    tell('warn', title ? `「${title}」已经停止共享。` : '这个会话已经停止共享。')
  }

  async function showOlder(): Promise<void> {
    const [id, opened, during] = [recOf()?.id, get().opened, visit]
    const read = opened?.conversation.value
    const before = read ? conversation.olderFrom(read) : null
    if (!id || !opened || !read || before === null || opened.older.reading) return
    change({ following: follow(opened.following, { kind: 'older' }).next, older: { reading: true, failure: null }, replaced: false })
    const answer = await asker.ask('session.page', { id, before })
    const now = get().opened
    if (during !== visit || !now?.conversation.value) return
    if (!answer.ok) return change({ older: { reading: false, failure: answer } })
    const value = conversation.withOlder(now.conversation.value, before, answer.value)
    if (value !== 'replaced') return change({ older: { reading: false, failure: null }, conversation: { ...now.conversation, value } })
    change({ older: { reading: false, failure: null }, conversation: { value: null, reading: true, failure: null }, following: START, replaced: true })
    await readNewest()
  }

  const readPageSoon = paced(clock, READ_EVERY, () => {
    const opened = get().opened
    if (!opened) return
    const { next, read } = follow(opened.following, { kind: 'changed' })
    change({ following: next })
    if (read) void readNewest()
  })
  const readRecordSoon = paced(clock, READ_EVERY, () => void readRecord())

  /** Something changed at the worker: more was said in this session, or what sessions are at is not what it was. */
  function hear(heard: Change): void {
    const id = recOf()?.id
    if (!id) return
    if (heard.what === 'sessions') readRecordSoon()
    if (heard.what !== 'items' || heard.sessionId !== id) return
    readPageSoon()
    readRecordSoon() // the step it is at, and how much was said, change with what is said
  }

  /** The reader moved in the conversation, or asked for its end. Whoever comes back to the end reads what came meanwhile. */
  function moved(how: Moved): void {
    const opened = get().opened
    if (!opened) return
    const { next, read } = follow(opened.following, how)
    if (next.atNewest !== opened.following.atNewest || next.news !== opened.following.news) change({ following: next })
    if (read) void readNewest()
  }

  // ----- writing -----

  function typeDraft(text: string): void {
    const id = recOf()?.id
    if (!id) return
    set(({ drafts }) => ({ drafts: withDraft(drafts, id, text) }))
    change({ fromBefore: false })
  }

  /** The words that are being handed to the worker: a second press meanwhile does not send them twice. */
  let handing = ''

  /** Hands what is in the box to the worker, which sends it. From then on it stands in the conversation, and the box is free. */
  async function send(): Promise<void> {
    const rec = recOf()
    if (!rec?.id) return
    const { id, title } = rec
    const draft = get().drafts[id] ?? ''
    if (!canSend(draft) || handing === `${id} ${draft}`) return
    handing = `${id} ${draft}`
    const isBegun = await hand(toSay({ id, title }, draft))
    handing = ''
    if (!isBegun) return // it was told why, and the words are still in the box
    set(({ drafts }) => ({ drafts: withDraft(drafts, id, withoutSent(drafts[id] ?? '', draft)) }))
    change({ fromBefore: false })
  }

  /** @returns whether the worker has the message now */
  async function hand(work: Work): Promise<boolean> {
    const read = get().opened?.conversation.value
    const after = read ? conversation.turnsOf(read).at(-1)?.id ?? null : null
    moved({ kind: 'toNewest' })
    const job = await begin(work)
    if (job) seen.set(job.id, { after })
    return job !== null
  }

  const messageOf = (jobId: string) => get().jobs.find((job): job is Job & Saying => job.id === jobId && job.state === 'failed' && job.work.kind === 'say')

  /** Once more, as it is: the worker knows it by its name, so that it is not typed twice. */
  function resend(jobId: string): void {
    const job = messageOf(jobId)
    if (job) void hand(job.work)
  }

  /** Its words go back into the box, under what is there. */
  function editMessage(jobId: string): void {
    const job = messageOf(jobId)
    if (!job) return
    const { id, text } = job.work
    set(({ drafts }) => ({ drafts: withDraft(drafts, id, [drafts[id]?.trimEnd(), text].filter(Boolean).join('\n')) }))
    dismissJob(jobId)
  }

  /**
   * A message has ended, once for each. One that arrived stands under the conversation until that shows it. One that did
   * not stands there, too, until this person has decided about it; whoever is somewhere else is told on top.
   */
  function saidEnded(job: Job): void {
    if (job.work.kind !== 'say') return
    const { id, text } = job.work
    const { open, records } = get()
    const isOpen = open !== null && (open === id || records[open]?.id === id)
    const words = wordsOf(job)
    if (job.state === 'failed') return !isOpen && words ? tell(words.tone, words.text) : undefined
    const from = seen.get(job.id)
    seen.delete(job.id)
    if ((job.result as Delivery).outcome === 'repeated') tell('ok', isOpen || !words ? '这条之前已经送到了，没有再送一遍。' : words.text)
    else if (isOpen && from) change({ sent: [...get().opened!.sent, { text, at: clock.now(), after: from.after }] })
    dismissJob(job.id)
  }

  return {
    hear, saidEnded,
    acts: {
      openSession, closeSession, readConversation: readNewest, showOlderPage: showOlder, moved,
      stopFinding: () => change({ sought: [] }),
      typeDraft, send, resend, editMessage, dropMessage: (jobId: string) => dismissJob(jobId, true), openLink: asker.openLink
    }
  }
}
