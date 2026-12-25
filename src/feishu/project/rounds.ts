/**
 * What changes in the iterations that somebody wants to be told of. Feishu Project tells only an address that all the
 * world can reach, and the team server has none: so the computers of whoever is connected ask, every five minutes, or every minute, each
 * with its person's own login, and the server shares the work out: what one has read, no other reads again.
 *
 * A round has three steps. The server says which iterations are watched. This computer lists what was changed in them, as
 * far as its person may see it: only of a defect that is on somebody's own list are they told anything, and where Feishu
 * does not let them in any more, that is said, so that they are told nothing from then on. Then the server
 * says of which defects this computer is to read the records and the comments, and gets what happened. What a defect
 * says, and what is said in a comment, does not go there.
 */
import { wentWrong } from '../../../host/reports/why.mjs'
import type { Given, FeishuProject } from './project'
import type { DefectRef, InFeishu, What } from './protocol'
import { defectsIn, linkOfDefect, named, rawComments } from './read'
import type { Row } from './query'
import { eventsOf, stateName, type Event } from './records'
import { isBack, type Form } from './space'
import { ToolError } from './tool'

const EVERY = 5 * 60_000
/** While one of this person's own sessions waits for what is given to them: whoever tests waits for them. */
const EVERY_FOR_OWN = 60_000
/** Those who are not signed in do so seldom: the tool need not be asked every time. */
const SELDOM = 30 * 60_000
/** Not all of a team at the same second. */
const SPREAD = 40_000
/** So many defects are read at once behind the back of whoever works here: the tool is theirs as well. */
const AT_ONCE = 2

/** What the server wants to know. `since`: from when on; null: all there is. */
type Watched = { space: string; iteration: string; since: number | null }
type ToRead = { space: string; number: string; lease: string; records: number | null; comments: number | null }
/** One thing that happened. `id`: the same whoever read it, so that it counts once. `whom`: whose turn it is by it. */
type Happened = { id: string; what: What; at: number; by: InFeishu | null; from?: string; to?: string; whom?: InFeishu[] }
/** `lease`: as it was given to this computer to read. `isGone`: it was deleted, or is not for this person any more. */
type FoundOut = { number: string; lease: string } & ({ isGone: true } | { upTo: { records?: number; comments?: number }; changes: Happened[] })
/** What is on this person's list of an iteration; or that they may not look into it. */
type List = { space: string; iteration: string } & ({ isRefused: true } | { isWhole: boolean; isDone: boolean; at: number; defects: ReturnType<typeof told>[] })

const isRefusal = (error: unknown) => error instanceof ToolError && ['refused', 'no_defect'].includes(error.code)

export class Rounds {
  readonly #given: Given
  readonly #project: FeishuProject
  readonly #after: () => Promise<boolean>
  #isForOwn = false
  #timer: ReturnType<typeof setTimeout> | null = null
  #isRunning = false
  #askedAt = 0
  /** By which login this round reads. */
  #login = ''

  /** `after`: what else is done with each round. @param after gives whether one of this person's own sessions waits for what the next one finds */
  constructor(given: Given, project: FeishuProject, after: () => Promise<boolean>) {
    this.#given = given
    this.#project = project
    this.#after = after
  }

  start(): void {
    this.#next(Math.random() * SPREAD)
  }

  stop(): void {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
  }

  /** Somebody turned something on: they need not wait five minutes for the first look. */
  soon(): void {
    if (this.#timer && !this.#isRunning) this.#next(1_000)
  }

  #next(wait: number): void {
    this.stop()
    this.#timer = setTimeout(() => {
      this.#isRunning = true
      void this.#round().catch((error: Error) => wentWrong(this.#given.orca.log, '没有看成迭代的变化', error)).finally(() => {
        this.#isRunning = false
        if (this.#timer) this.#next(this.#isForOwn ? EVERY_FOR_OWN : EVERY)
      })
    }, wait)
  }

  async #canAsk(): Promise<boolean> {
    const { team } = this.#given
    if (!team.status.online || !team.status.blocks?.includes('feishu')) return false
    if (!this.#project.signIn.isIn && Date.now() - this.#askedAt < SELDOM) return false
    const account = await this.#project.signIn.account()
    if (account.is === 'in') return true
    if (account.is !== 'unreachable') this.#askedAt = Date.now()
    return false
  }

  async #round(): Promise<void> {
    await this.#project.tellSignedOut()
    if (!await this.#canAsk()) return
    this.#login = (await this.#project.signIn.login())?.id ?? ''
    const { key, name } = await this.#project.signIn.me()
    const { watched }: { watched: Watched[] } = await this.#call('POST', 'rounds', { me: { key, name } })
    if (watched.length > 0) {
      const lists = (await Promise.all([...Map.groupBy(watched, ({ space }) => space)].map(([space, those]) => this.#listed(space, those)))).flat()
      if (lists.length > 0) {
        const { toRead }: { toRead: ToRead[] } = await this.#call('POST', 'lists', { lists })
        await this.#read(toRead)
      }
    }
    this.#isForOwn = await this.#after()
  }

  /** What was read by a login that is over by now is told to nobody, and the round ends. */
  async #call(method: string, path: string, body: object) {
    if (this.#project.signIn.loginId !== this.#login) throw new ToolError('tool_signed_out')
    return this.#given.team.link.call(method, `/api/feishu/project/${path}`, { ...body, login: this.#login })
  }

  /** What is on this person's own lists of the watched iterations of one space. */
  async #listed(space: string, watched: Watched[]): Promise<List[]> {
    const orRefused = (those: Watched[], read: () => Promise<List[]>) => read().catch((error: unknown): List[] => {
      if (!isRefusal(error)) throw error
      return those.map(({ iteration }) => ({ space, iteration, isRefused: true }))
    })
    return orRefused(watched, async () => {
      const form = await this.#project.form({ space })
      const at = Date.now()
      const [whole, since] = [watched.filter((one) => one.since === null), watched.filter((one) => one.since !== null)]
      const ended = new Set(whole.length > 0 ? (await this.#project.iterations().catch(() => null))?.iterations.filter(({ isDone }) => isDone).map(({ id }) => id) : [])
      const list = (iteration: string, isWhole: boolean, rows: Row[]): List => ({ space, iteration, isWhole, isDone: isWhole && ended.has(iteration), at, defects: rows.map((row) => told(form, row)) })
      const lists = await Promise.all(whole.map((one) => orRefused([one], async () => [list(one.iteration, true, (await defectsIn(form, [one.iteration])).rows)])))
      if (since.length === 0) return lists.flat()
      const changed = await orRefused(since, async () => {
        const { rows } = await defectsIn(form, since.map(({ iteration }) => iteration), Math.min(...since.map((one) => one.since!)))
        return since.map(({ iteration }) => list(iteration, false, rows.filter((row) => row.iterations.includes(iteration))))
      })
      return [...lists.flat(), ...changed]
    })
  }

  /**
   * Each is told as soon as it is read, so that the rest is somebody else's if Orca is closed in the middle; but none before
   * those that came before it, as what is told first gets into a session first.
   */
  async #read(toRead: ToRead[]): Promise<void> {
    const left = [...toRead]
    let before: Promise<unknown> = Promise.resolve()
    const work = async () => {
      for (let one = left.shift(); one; one = left.shift()) {
        const { number, lease } = one
        const found = this.#findOut(one).catch((error: unknown): FoundOut => {
          if (!isRefusal(error)) throw error
          return { number, lease, isGone: true }
        })
        const told = Promise.all([found, before]).then(([what]) => this.#call('POST', 'changes', { found: [what] }))
        before = told.catch(() => {}) // the others are there all the same
        await told
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, work))
  }

  async #findOut({ space, number, lease, records, comments }: ToRead): Promise<FoundOut> {
    const ref: DefectRef = { space, number }
    const form = await this.#project.form(ref)
    const at = Date.now()
    const [events, said] = await Promise.all([records === null ? [] : eventsOf(ref, records), comments === null ? [] : rawComments(ref, comments || undefined).then((one) => one.comments)])
    const who = await named([...events.flatMap((event) => [...(event.by ? [event.by] : []), ...(event.kind === 'people' ? event.added : [])]), ...said.map(({ by }) => by)])
    const person = (key: string | null) => (key && who.get(key)) || null
    return {
      number, lease,
      upTo: { ...(records !== null && { records: at }), ...(comments !== null && { comments: at }) },
      changes: [
        ...events.flatMap((event) => happened(form, number, event, person)),
        ...said.map((one): Happened => ({ id: `${number} comment ${one.id}`, what: 'comment', at: one.at, by: person(one.by) }))
      ]
    }
  }
}

/** What the server is told of a defect that is on a list. */
const told = (form: Form, { number, title, iterations, state, isDone, isBack, severity, waits, fixers, reporter, updatedAt }: Row) => (
  { number, title, iterations, state, isDone, isBack, severity, waits, fixers, reporter: reporter[0] ?? null, updatedAt, link: linkOfDefect(form, number) }
)

/** What somebody wants to be told of, out of what the records say. */
function happened(form: Form, number: string, event: Event, person: (key: string | null) => InFeishu | null): Happened[] {
  const base = (what: What) => ({ id: `${number} ${what} ${event.at} ${event.by ?? ''}`, what, at: event.at, by: person(event.by) })
  if (event.kind === 'made') return [base('made')]
  if (event.kind === 'state') {
    const [from, to] = [stateName(form, event.from), stateName(form, event.to)]
    return [{ ...base(isBack(to) ? 'reopen' : 'state'), from, to }]
  }
  if (event.kind === 'people') {
    // Only who repairs it: that somebody watches a defect, or reported it, is nobody's turn.
    const isFixer = form.fixer !== undefined && event.role.endsWith(form.fixer.id)
    return isFixer && event.added.length > 0 ? [{ ...base('new'), whom: event.added.flatMap((key) => person(key) ?? []) }] : []
  }
  return event.key === form.note?.key ? [base('note')] : []
}
