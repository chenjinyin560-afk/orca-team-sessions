/**
 * What takes long: sharing, taking over, connecting a computer, writing into a session. The worker goes on with it while
 * the panel is closed, and keeps what became of it until the panel says that it was read. It is kept in the plugin's
 * storage before the work begins, so that a message has its id and its words there before it is sent.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { logged, wentWrong } from '../../host/reports/why.mjs'
import { newId } from '../new-id'
import type { ConnectStep } from '../own-computers/protocol'
import type { Delivery, Failure, Job, TakenOver, Work, WorkResult } from '../protocol'
import { NO_NEWS } from '../reports/answers'
import { asJson, failureOfChange } from './answers'
import { whyItIsBack, type FateSaid } from './waiting'

/** Each is kept under a key of its own: Orca takes no value over 256 KiB, and any number of messages may wait for their author. */
const KEY = 'job '
/** How the names of those begin that hold a message which waited somewhere and came back. */
const BACK = 'back '
/** Where the plugin of before had all of them, in one value. */
const BEFORE = 'jobs'
/** What ended this long ago is not worth telling any more. */
const TOO_OLD = 24 * 3_600_000
/** How many are kept of those that have ended. */
const MOST_ENDED = 30
const INTERRUPTED = 'Orca 在中途关掉了，不知道这件事做完没有'
/** Of a message that was still waiting then. */
const NEVER_LEFT = '还没等到能送的时候，Orca 就关掉了，这句话没有送出去'
/** Added to why a message came back that Orca did not write down here. */
const NOT_KEPT = '。没能在这台电脑上记下来，关掉 Orca 以前先把它重发，或者复制走'

/** Why a message has not arrived yet, though nobody is through with it: see `Job`. */
const STANDING = ['waits', 'away', 'asks', 'behind'] as const
type Standing = Pick<Job, (typeof STANDING)[number]>
/** `at`: called with each step that is reached, for what has any. For work that may wait: `stands` says why it does so now, and nothing when it does not; `signal` takes it back meanwhile, and says later that nobody wants to hear of it any more. */
export type Waiting = { at: (step: ConnectStep) => void; stands: (how: Standing) => void; signal: AbortSignal }
export type Doers = { [K in Work['kind']]: (work: Extract<Work, { kind: K }>, waiting: Waiting) => Promise<WorkResult[K]> }

/** What a piece of work is done to. */
function aboutOf(work: Work): string {
  if (work.kind === 'share') return `${work.hostId}/${work.sessionId}`
  if (work.kind === 'takeOver') return `${work.id} ${work.workspaceId}`
  return work.kind === 'connect' ? work.place : `${work.id} ${work.messageId}`
}

const isSame = (job: Job, work: Work, about: string) => job.work.kind === work.kind && job.about === about

/** A message that did not surely arrive. Its words are nowhere else: neither time nor number takes it away, only its author does. */
const isUndelivered = ({ work, state }: Job) => work.kind === 'say' && state === 'failed'

export class Jobs {
  readonly #orca: OrcaWorkerApi
  readonly #doers: Doers
  readonly #tell: () => void
  #jobs: Job[] = []
  /** Those that Orca has written down, as they were then. */
  readonly #written = new Map<string, Job>()
  readonly #ends = new Map<string, Promise<Job>>()
  readonly #stops = new Map<string, AbortController>()
  #isClosed = false
  /** Counts the logins that have ended: what came back of a message of one of them is nothing to the next. */
  #ended = 0
  /** The jobs of messages that came back, since this Orca runs, and of those that were here when it began. */
  readonly #back = new Set<string>()
  /** What was kept from before Orca was closed has been read. */
  readonly ready: Promise<void>
  #saved: Promise<unknown> = Promise.resolve()

  /** `tell` is called whenever a job begins, ends or goes. */
  constructor(orca: OrcaWorkerApi, doers: Doers, tell: () => void) {
    this.#orca = orca
    this.#doers = doers
    this.#tell = tell
    this.ready = this.#read().catch((error: Error) => wentWrong(orca.log, '读取没做完的事失败', error))
  }

  /** What was going on when Orca was closed has no known end: its computer may have gone on with it. */
  async #read(): Promise<void> {
    const { storage } = this.#orca
    const keys = (await storage.keys()).filter((key) => key.startsWith(KEY))
    const kept = (await Promise.all(keys.map((key) => storage.get(key))) as (Job | null)[]).filter((job) => job !== null)
    for (const job of kept) this.#written.set(job.id, job)
    // Its author may send one of these once more before anybody asks again what became of it where it waited.
    for (const { id } of kept) if (id.startsWith(BACK)) this.#back.add(id)
    const before = await storage.get(BEFORE) as Job[] | null
    const now = Date.now()
    const failure: Failure = { ok: false, kind: 'unsure', text: INTERRUPTED }
    const cutOff = ({ waits, behind, away: _, asks: __, ...job }: Job): Job => {
      const ended = { ...job, state: 'failed' as const, endedAt: now }
      if (job.work.kind === 'say' && (waits || behind)) return { ...ended, failure: { ok: false, kind: 'refused', text: NEVER_LEFT }, result: { outcome: 'not_sent', why: NEVER_LEFT } }
      return { ...ended, failure, ...(job.work.kind === 'say' && { result: { outcome: 'unsure', why: INTERRUPTED } }) }
    }
    const jobs = [...before ?? [], ...kept].sort((one, other) => one.startedAt - other.startedAt).map((job) => (job.state === 'running' ? cutOff(job) : job))
    // A new try is written down before the one it replaces goes: where Orca was closed between the two, the new one counts.
    const isReplaced = (job: Job, at: number) => jobs.some((later, nth) => nth > at && isSame(later, job.work, job.about))
    this.#jobs = jobs.filter((job, at) => !isReplaced(job, at) && (isUndelivered(job) || now - (job.endedAt ?? now) < TOO_OLD))
    this.#tell()
    await this.#write(this.#jobs)
    if (before) await storage.delete(BEFORE)
  }

  list(): Job[] {
    return this.#jobs
  }

  /**
   * Begins a piece of work and answers at once. The same work on the same thing that is going on already is not begun
   * again: its job is the answer. So is that of a message that has arrived, of which whoever asks did not hear yet. What
   * became of an earlier try is replaced. Messages are told apart by their ids alone, whatever their words are.
   */
  begin(work: Work): Job {
    const about = aboutOf(work)
    const before = this.#jobs.find((job) => isSame(job, work, about))
    if (before?.state === 'running' || (before?.state === 'done' && work.kind === 'say')) return before
    const ahead = work.kind === 'say' ? this.#jobs.filter((one) => one.state === 'running' && one.work.kind === 'say' && one.work.id === work.id).map(({ id }) => this.#ends.get(id)) : []
    const job: Job = { id: newId(), about, work, startedAt: Date.now(), state: 'running' }
    const now: Job = ahead.length > 0 ? { ...job, behind: true } : job
    this.#jobs = [...this.#jobs.filter((one) => one !== before), now]
    this.#changed()
    const stop = new AbortController()
    this.#stops.set(job.id, stop)
    // Messages into one session go one after the other, as they were written. One that is taken back does not wait for that.
    const isTakenBack = new Promise((resolve) => stop.signal.addEventListener('abort', resolve, { once: true }))
    this.#ends.set(job.id, Promise.race([Promise.all([this.#saved, ...ahead]), isTakenBack]).then(() => this.#run(job, stop.signal)))
    return now
  }

  /**
   * A message that had arrived where it waits did not go in after all: its author has it back, as one that was not sent. It
   * gets a new name with that. Under the old one, its computer would take it for what it has had already. One of which nobody
   * knows keeps its name for that very reason: sent once more, it does not get in twice. So does one that `isLost`, see `Delivery`.
   * @param from what it was called where it waited: it is here once, however often that is told, also by an Orca that starts anew
   * @returns whether it can be forgotten there: it is written down here, or its author is through with it
   */
  async cameBack(work: Extract<Work, { kind: 'say' }>, failure: Failure, from: string, isLost = false): Promise<boolean> {
    const ended = this.#ended
    await this.ready
    if (ended !== this.#ended) return true
    const id = `${BACK}${from}`
    const there = this.#jobs.find((one) => one.id === id)
    if (!there && this.#back.has(id)) return true
    if (there && this.#written.get(id) === there) return true
    this.#back.add(id)
    const now = Date.now()
    const again = there?.work ?? (failure.kind === 'unsure' || isLost ? work : { ...work, messageId: newId() })
    const about = aboutOf(again)
    const put = (why: string) => {
      const job: Job = { id, about, work: again, startedAt: now, state: 'failed', endedAt: now, failure: { ...failure, text: why }, result: { outcome: failure.kind === 'unsure' ? 'unsure' : 'not_sent', why, ...(isLost && { isLost: true as const }) } }
      this.#jobs = [...this.#jobs.filter((one) => one.id !== id && (one.state === 'running' || !isSame(one, again, about))), job]
      this.#changed()
      return this.#saved.then(() => this.#written.has(id) || !this.#jobs.some((one) => one.id === id))
    }
    const isKept = await put(failure.text)
    if (!isKept) void put(`${failure.text}${NOT_KEPT}`)
    return isKept
  }

  /**
   * What became of one that had waited, and of which nobody knew that when it came back. One that was taken out there has another name from then on, as in `cameBack`.
   * @param from what it was called where it waited
   */
  heardOf(from: string, said: FateSaid): void {
    const job = this.#jobs.find(({ id, failure }) => id === `${BACK}${from}` && failure?.kind === 'unsure')
    if (!job || job.work.kind !== 'say') return
    if (said.fate === 'in') return this.hasArrived(job.id)
    if (said.isLost) return this.isLost(job.id, said.why)
    if (said.fate !== 'withdrawn') return
    const [work, failure, { read: _, ...before }] = [{ ...job.work, messageId: newId() }, whyItIsBack(said), job]
    const back: Job = { ...before, work, about: aboutOf(work), failure, result: { outcome: 'not_sent', why: failure.text } }
    this.#jobs = this.#jobs.map((one) => (one === job ? back : one))
    this.#changed()
  }

  /** What one of these waited as, before it came back. */
  static waitedAs({ id }: Job): string | null {
    return id.startsWith(BACK) ? id.slice(BACK.length) : null
  }

  /** A message of which nobody knew whether it arrived, did: its author hears what became of it once more, and has nothing to decide any more. */
  hasArrived(id: string): void {
    this.#jobs = this.#jobs.map((job) => (job.id === id && isUndelivered(job) ? { id, about: job.about, work: job.work, startedAt: job.startedAt, state: 'done' as const, endedAt: Date.now(), result: { outcome: 'sent' as const, why: '' } } : job))
    this.#changed()
  }

  /** It surely did not, and nothing brings it there any more: its author can send it once more without a doubt. */
  isLost(id: string, why: string): void {
    this.#jobs = this.#jobs.map((job) => {
      if (job.id !== id || !isUndelivered(job) || job.failure?.kind !== 'unsure') return job
      const { read: _, ...before } = job
      return { ...before, failure: { ok: false, kind: 'refused', text: why }, result: { outcome: 'not_sent', why, isLost: true } }
    })
    this.#changed()
  }

  /** Not any more once this Orca is being closed, or the login is gone, and with it what it was doing. */
  #isGoingOn({ id }: Job): boolean {
    return !this.#isClosed && this.#jobs.some((one) => one.id === id)
  }

  async #run(job: Job, signal: AbortSignal): Promise<Job> {
    if (!this.#isGoingOn(job)) return job // that came while it waited for the message before it
    const doer = this.#doers[job.work.kind] as (work: Work, waiting: Waiting) => Promise<WorkResult[Work['kind']]>
    const stands = (how: Standing) => {
      const now = this.#jobs.find(({ id }) => id === job.id)
      if (!now || STANDING.every((name) => now[name] === how[name])) return
      this.#jobs = this.#jobs.map((one) => (one === now ? { ...job, ...how } : one))
      this.#changed()
    }
    stands({})
    const outcome = await doer(job.work, { at: (step) => this.#reached(job.id, step), stands, signal }).then((result) => ({ result, failure: cameToNothing(job.work, result) }), (error: unknown) => ({ result: undefined, failure: failureOfChange(error) }))
    // Under its name from then, the session's computer would take it for the one that it has had.
    const isTakenOut = job.work.kind === 'say' && (outcome.result as Delivery | undefined)?.isTakenOut === true
    const work = isTakenOut ? { ...job.work, messageId: newId() } as Work : job.work
    const ended: Job = { ...job, work, about: aboutOf(work), state: outcome.failure ? 'failed' : 'done', endedAt: Date.now(), ...(outcome.result !== undefined && { result: outcome.result }), ...(outcome.failure && { failure: outcome.failure }) }
    if (outcome.failure) this.#tells(work, outcome.failure)
    this.#ends.delete(job.id)
    this.#stops.delete(job.id)
    if (!this.#isGoingOn(job)) return ended
    const isIt = ({ id }: Job) => id === job.id
    const before = this.#jobs.filter((one) => !isIt(one) && one.state !== 'running' && !isUndelivered(one))
    const tooMany = before.slice(0, Math.max(0, before.length + (isUndelivered(ended) ? 0 : 1) - MOST_ENDED))
    this.#jobs = this.#jobs.filter((one) => !tooMany.includes(one)).map((one) => (isIt(one) ? ended : one))
    this.#changed()
    return ended
  }

  /** Into the log: by its author, only the panel is told of it. A message has the same name at the computer that it was for. */
  #tells(work: Work, { kind, text }: Failure): void {
    const line = `kind=${kind}；work=${work.kind}${work.kind === 'say' ? `；message=${work.messageId}` : ''}；why=${text}`
    const code = work.kind !== 'say' ? 'worker.job' : kind === 'unsure' ? 'say.unsure' : 'say.failed'
    logged(this.#orca.log, line, { code, level: NO_NEWS.includes(kind) ? 'warn' : 'error' })
  }

  /** How far it is, for whoever watches it; one step after the other. */
  #reached(id: string, step: ConnectStep): void {
    if (this.#jobs.find((one) => one.id === id)?.step === step) return
    this.#jobs = this.#jobs.map((one) => (one.id === id ? { ...one, step } : one))
    this.#changed()
  }

  /** Does it, and gives what became of it to whoever asked: nobody else is waiting to read that, and whoever asked has the words. */
  async finish(work: Work): Promise<Job> {
    await this.ready
    const job = this.begin(work)
    const ended = await (this.#ends.get(job.id) ?? job)
    this.dismiss(ended.id, true)
    return ended
  }

  /**
   * This person has read what became of it. A message that did not surely arrive stays all the same, as read, until its
   * words are `takenBack`: its author has them again, or does not want to send them.
   */
  dismiss(id: string, takenBack = false): void {
    const job = this.#jobs.find((one) => one.id === id && one.state !== 'running')
    if (!job) return
    const stays = isUndelivered(job) && !takenBack
    if (stays && job.read) return
    this.#jobs = stays ? this.#jobs.map((one) => (one === job ? { ...job, read: true } : one)) : this.#jobs.filter((one) => one !== job)
    this.#changed()
  }

  /** Takes back a message that still waits. What has begun cannot be called off. */
  stop(id: string): void {
    if (this.#jobs.some((one) => one.id === id && (one.waits || one.behind))) this.#stops.get(id)?.abort()
  }

  /** Nothing that still waits is done, as when its author is about to leave the team: what they wrote is not to go in after that. */
  stopWaiting(): void {
    for (const stop of this.#stops.values()) stop.abort()
  }

  /** This Orca is being closed: what still waits is not done, and the next one finds that it waited. */
  close(): void {
    this.#isClosed = true
    this.stopWaiting()
  }

  /** With the login, what it was doing goes, and what still waits is not done. */
  async clear(): Promise<void> {
    this.#ended++
    await this.ready
    this.stopWaiting()
    this.#jobs = []
    this.#changed()
    await this.#saved
  }

  /**
   * What Orca does not write down is done all the same: a message is worth more than the note of it. The next change
   * tries again; only if Orca is closed before that, the note is lost.
   */
  #changed(): void {
    const jobs = this.#jobs
    this.#saved = this.#saved.then(() => this.#write(jobs)).catch((error: Error) => wentWrong(this.#orca.log, '记下正在做的事失败', error))
    this.#tell()
  }

  /** What is not written down as it is by now. What is gone goes last, and only when all the others are there. */
  async #write(jobs: Job[]): Promise<void> {
    const { storage } = this.#orca
    for (const job of jobs.filter((one) => this.#written.get(one.id) !== one)) {
      await storage.set(`${KEY}${job.id}`, asJson(job))
      this.#written.set(job.id, job)
    }
    for (const id of [...this.#written.keys()].filter((one) => !jobs.some((job) => job.id === one))) {
      await storage.delete(`${KEY}${id}`)
      this.#written.delete(id)
    }
  }
}

/** What did not work out though it has a result, which is kept: a message that was not typed in, or of which nobody knows, and an agent that did not start or was gone at once. */
function cameToNothing(work: Work, result: unknown): Failure | null {
  if (work.kind === 'takeOver') {
    const { handedOff } = result as TakenOver
    if (handedOff?.began !== 'no' && handedOff?.began !== 'ended') return null
    const { began, agent: { name } } = handedOff
    const [what, again] = began === 'no' ? [`Orca 没能启动 ${name}`, '再点一次会重新启动'] : [`${name} 一启动就退出了，原因写在刚打开的终端里`, '弄好以后再点一次']
    return { ok: false, kind: 'failed', text: `对话已经带过去，但 ${what}。${again}；也可以自己在那个工作区里打开 ${name}，点“复制提示”，粘进去再回车` }
  }
  if (work.kind !== 'say') return null
  const { outcome, why } = result as Delivery
  if (outcome !== 'unsure' && outcome !== 'not_sent') return null
  return { ok: false, kind: outcome === 'unsure' ? 'unsure' : 'refused', text: why }
}
