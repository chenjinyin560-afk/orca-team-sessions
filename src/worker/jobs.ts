/**
 * What takes long: sharing, taking over, connecting a computer, writing into a session. The worker goes on with it while
 * the panel is closed, and keeps what became of it until the panel says that it was read. It is kept in the plugin's
 * storage before the work begins, so that a message has its id and its words there before it is sent.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import type { Delivery, Failure, Job, TakenOver, Work, WorkResult } from '../protocol'
import { asJson, failureOfChange } from './answers'

const KEPT = 'jobs'
/** What ended this long ago is not worth telling any more, but for a message that did not arrive. */
const TOO_OLD = 24 * 3_600_000
/** How many are kept of those that have ended, the same apart. */
const MOST_ENDED = 30
const INTERRUPTED = 'Orca 在中途关掉了，不知道这件事做完没有'

export type Doers = { [K in Work['kind']]: (work: Extract<Work, { kind: K }>) => Promise<WorkResult[K]> }

/** Different for every job and every message of a person, which is all it has to be. */
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

/** What a piece of work is done to. */
function aboutOf(work: Work): string {
  if (work.kind === 'share') return `${work.hostId}/${work.sessionId}`
  if (work.kind === 'takeOver') return `${work.id} ${work.workspaceId}`
  return work.kind === 'connect' ? work.place : `${work.id} ${work.messageId}`
}

const isSame = (job: Job, work: Work, about: string) => job.work.kind === work.kind && job.about === about

/** A message that did not surely arrive: its words are nowhere but here, so neither its age nor how many others there are takes it away, only its author does. */
const isUndecided = ({ work, state, read }: Job) => work.kind === 'say' && state === 'failed' && !read

export class Jobs {
  readonly #orca: OrcaWorkerApi
  readonly #doers: Doers
  readonly #tell: () => void
  #jobs: Job[] = []
  readonly #ends = new Map<string, Promise<Job>>()
  /** What was kept from before Orca was closed has been read. */
  readonly ready: Promise<void>
  #saved: Promise<unknown> = Promise.resolve()

  /** `tell` is called whenever a job begins, ends or goes. */
  constructor(orca: OrcaWorkerApi, doers: Doers, tell: () => void) {
    this.#orca = orca
    this.#doers = doers
    this.#tell = tell
    this.ready = this.#read().catch((error: Error) => orca.log(`读取没做完的事失败：${error.message}`))
  }

  /** What was going on when Orca was closed has no known end: its computer may have gone on with it. */
  async #read(): Promise<void> {
    const kept = await this.#orca.storage.get(KEPT) as Job[] | null
    if (!Array.isArray(kept)) return
    const now = Date.now()
    const failure: Failure = { ok: false, kind: 'unsure', text: INTERRUPTED }
    const jobs = kept.map((job): Job => (job.state === 'running' ? { ...job, state: 'failed', endedAt: now, failure, ...(job.work.kind === 'say' && { result: { outcome: 'unsure', why: INTERRUPTED } }) } : job))
    this.#jobs = [...jobs.filter((job) => isUndecided(job) || now - (job.endedAt ?? now) < TOO_OLD), ...this.#jobs]
    this.#changed()
  }

  list(): Job[] {
    return this.#jobs
  }

  /**
   * Begins a piece of work and answers at once. The same work on the same thing that is going on already is not begun
   * again: its job is the answer. What became of an earlier try at it is replaced.
   */
  begin(asked: Work): Job {
    const work = asked.kind === 'say' ? this.#sameMessage(asked) : asked
    const about = aboutOf(work)
    const going = this.#jobs.find((job) => job.state === 'running' && isSame(job, work, about))
    if (going) return going
    const before = work.kind === 'say' ? this.#jobs.filter((job) => job.state === 'running' && job.work.kind === 'say' && job.work.id === work.id).map(({ id }) => this.#ends.get(id)) : []
    const job: Job = { id: newId(), about, work, startedAt: Date.now(), state: 'running' }
    // One that did not arrive stays beside it until its author has decided about that.
    const isSettled = (one: Job) => one.state === 'done' || Boolean(one.read)
    const replaced = (one: Job) => isSame(one, work, about) || (work.kind === 'say' && one.work.kind === 'say' && one.work.id === work.id && isSettled(one))
    this.#jobs = [...this.#jobs.filter((one) => !replaced(one)), job]
    this.#changed()
    // Messages into one session go one after the other, as they were written.
    this.#ends.set(job.id, Promise.all([this.#saved, ...before]).then(() => this.#run(job)))
    return job
  }

  /** The same words to the same session as before, when those did not surely arrive, are the same message: it keeps its id. */
  #sameMessage(work: Extract<Work, { kind: 'say' }>): Work {
    if (work.messageId) return work
    const same = this.#jobs.findLast(({ state, work: one }) => state === 'failed' && one.kind === 'say' && one.id === work.id && one.text === work.text)?.work
    return { ...work, messageId: same?.kind === 'say' ? same.messageId : newId() }
  }

  async #run(job: Job): Promise<Job> {
    const doer = this.#doers[job.work.kind] as (work: Work) => Promise<WorkResult[Work['kind']]>
    const outcome = await doer(job.work).then((result) => ({ result, failure: cameToNothing(job.work, result) }), (error: unknown) => ({ result: undefined, failure: failureOfChange(error) }))
    const ended: Job = { ...job, state: outcome.failure ? 'failed' : 'done', endedAt: Date.now(), ...(outcome.result !== undefined && { result: outcome.result }), ...(outcome.failure && { failure: outcome.failure }) }
    this.#ends.delete(job.id)
    if (!this.#jobs.includes(job)) return ended // the login is gone, and with it what it was doing
    const before = this.#jobs.filter((one) => one !== job && one.state !== 'running' && !isUndecided(one))
    const tooMany = before.slice(0, Math.max(0, before.length + 1 - MOST_ENDED))
    this.#jobs = [...this.#jobs.filter((one) => one !== job && !tooMany.includes(one)), ended]
    this.#changed()
    return ended
  }

  /** Does it, and gives what became of it to whoever asked: nobody else is waiting to read that. */
  async finish(work: Work): Promise<Job> {
    await this.ready
    const { id } = this.begin(work)
    const ended = await this.#ends.get(id)!
    this.dismiss(ended.id)
    return ended
  }

  /**
   * This person has read what became of it. A message that did not surely arrive stays all the same, as read: from it
   * the same words get the same id when they are sent again, until another message to that session takes its place.
   * `forget`: not even that, as its author has done with it; the same words are another message then.
   */
  dismiss(id: string, forget = false): void {
    const job = this.#jobs.find((one) => one.id === id && one.state !== 'running')
    if (!job || (job.read && !forget)) return
    const isKept = job.work.kind === 'say' && job.state === 'failed' && !forget
    this.#jobs = isKept ? this.#jobs.map((one) => (one === job ? { ...job, read: true } : one)) : this.#jobs.filter((one) => one !== job)
    this.#changed()
  }

  /** With the login, what it was doing goes. */
  async clear(): Promise<void> {
    this.#jobs = []
    this.#changed()
    await this.#saved
  }

  /**
   * What Orca does not write down is done all the same: a message is worth more than the note of it. This worker still
   * knows its id, and the next change writes all of them again; only if Orca is closed before that, the id is lost.
   */
  #changed(): void {
    const jobs = this.#jobs
    this.#saved = this.#saved
      .then(() => (jobs.length > 0 ? this.#orca.storage.set(KEPT, asJson(jobs)) : this.#orca.storage.delete(KEPT)))
      .catch((error: Error) => this.#orca.log(`记下正在做的事失败：${error.message}`))
    this.#tell()
  }
}

/** What did not work out though it has a result, which is kept: a message that was not typed in, or of which nobody knows, and an agent that did not start or was gone at once. */
function cameToNothing(work: Work, result: unknown): Failure | null {
  if (work.kind === 'takeOver') {
    const { handedOff } = result as TakenOver
    if (handedOff?.began !== 'no' && handedOff?.began !== 'ended') return null
    const { began, agent: { name } } = handedOff
    const [what, again] = began === 'no' ? [`Orca 没能启动 ${name}`, '再点一次会重新启动'] : [`${name} 一启动就退出了，原因写在刚打开的终端里`, '弄好以后再点一次']
    return { ok: false, kind: 'failed', text: `对话已经复制过去，但 ${what}。${again}；也可以自己在那个工作区里打开 ${name}，点“复制提示”，粘进去再回车` }
  }
  if (work.kind !== 'say') return null
  const { outcome, why } = result as Delivery
  if (outcome === 'sent' || outcome === 'repeated') return null
  return { ok: false, kind: outcome === 'unsure' ? 'unsure' : 'refused', text: why }
}
