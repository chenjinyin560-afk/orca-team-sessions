/**
 * What changes in the iterations that somebody wants to be told of. Feishu Project tells only an address that all the
 * world can reach, and the team server has none: so the computers of whoever is connected ask, every five minutes, each
 * with its person's own login, and the server shares the work out: what one has read, no other reads again.
 *
 * A round has three steps. The server says which iterations are watched. This computer lists what was changed in them, as
 * far as its person may see it: only of a defect that is on somebody's own list are they told anything, and where Feishu
 * does not let them in any more, that is said, so that they are told nothing from then on. Then the server
 * says of which defects this computer is to read the records and the comments, and gets what happened. What a defect
 * says, and what is said in a comment, does not go there; but where a bot answers for an iteration in a group, it gets
 * the last comment of each defect that is open, as people ask the bot for that.
 */
import type { Given, FeishuProject } from './project'
import type { DefectRef, InFeishu, What } from './protocol'
import { defectsIn, linkOfDefect, named, peopleCalled, rawComments } from './read'
import type { Row } from './query'
import { eventsOf, stateName, type Event } from './records'
import { inOneLine, mentionedIn } from './rich-text'
import { isBack, type Form } from './space'
import { ToolError } from './tool'

const EVERY = 5 * 60_000
/** Those who are not signed in do so seldom: the tool need not be asked every time. */
const SELDOM = 30 * 60_000
/** Not all of a team at the same second. */
const SPREAD = 40_000
/** So many defects are read at once behind the back of whoever works here: the tool is theirs as well. */
const AT_ONCE = 2
/** Of a last comment, for a bot to say. */
const LAST_WORDS = 300

/** What the server wants to know. `since`: from when on; null: all there is. */
type Watched = { space: string; iteration: string; since: number | null }
type ToRead = { space: string; number: string; lease: string; records: number | null; comments: number | null; wantsWords: boolean }
/** One thing that happened. `id`: the same whoever read it, so that it counts once. `whom`: whose turn it is by it. `asked`: whom a comment speaks to, by what Feishu calls them there. */
type Happened = { id: string; what: What; at: number; by: InFeishu | null; from?: string; to?: string; whom?: InFeishu[]; asked?: string[] }
type LastWords = { by: InFeishu; at: number; text: string }
/** `lease`: as it was given to this computer to read. `isGone`: it was deleted, or is not for this person any more. */
type FoundOut = { number: string; lease: string } & ({ isGone: true } | { upTo: { records?: number; comments?: number }; changes: Happened[]; last?: LastWords })
/** What is on this person's list of an iteration; or that they may not look into it. */
type List = { space: string; iteration: string } & ({ isRefused: true } | { isWhole: boolean; isDone: boolean; at: number; defects: ReturnType<typeof told>[] })

const isRefusal = (error: unknown) => error instanceof ToolError && ['refused', 'no_defect'].includes(error.code)

export class Rounds {
  readonly #given: Given
  readonly #project: FeishuProject
  readonly #after: () => Promise<void>
  #timer: ReturnType<typeof setTimeout> | null = null
  #isRunning = false
  #askedAt = 0
  /** By which login this round reads. */
  #login = ''
  /** What Feishu calls this person in a comment. */
  #lark: { key: string; lark: string } | null = null

  /** `after`: what else is done with each round. */
  constructor(given: Given, project: FeishuProject, after: () => Promise<void>) {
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
      void this.#round().catch((error: Error) => this.#given.orca.log(`没有看成迭代的变化：${error.message}`)).finally(() => {
        this.#isRunning = false
        if (this.#timer) this.#next(EVERY)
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
    const me = await this.#me()
    const { watched }: { watched: Watched[] } = await this.#call('POST', 'rounds', { me })
    if (watched.length > 0) {
      const lists = (await Promise.all([...Map.groupBy(watched, ({ space }) => space)].map(([space, those]) => this.#listed(space, those)))).flat()
      if (lists.length > 0) {
        const { toRead }: { toRead: ToRead[] } = await this.#call('POST', 'lists', { lists })
        await this.#read(toRead)
      }
    }
    await this.#after()
  }

  /** What was read by a login that is over by now is told to nobody, and the round ends. */
  async #call(method: string, path: string, body: object) {
    if (this.#project.signIn.loginId !== this.#login) throw new ToolError('tool_signed_out')
    return this.#given.team.link.call(method, `/api/feishu/project/${path}`, { ...body, login: this.#login })
  }

  async #me(): Promise<InFeishu & { lark: string }> {
    const { key, name } = await this.#project.signIn.me()
    if (this.#lark?.key !== key) {
      const [space] = (await this.#project.spaces()).chosen
      const found = space ? await peopleCalled(space.key, [key]).catch(() => []) : []
      const lark = found.find((one) => one.key === key)?.lark
      // What could not be found out now is asked for with the next round: without it, nobody hears that a comment speaks to them.
      this.#lark = lark ? { key, lark } : null
    }
    return { key, name, lark: this.#lark?.lark ?? '' }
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
   * How one defect is now, for a bot that somebody asked about it: as with the lists, and with the last comment. The team
   * server asks for it only while a bot answers for its iteration, or whoever asks has to do with it.
   */
  async look(ref: DefectRef) {
    const form = await this.#project.form(ref)
    const [page, { comments }] = await Promise.all([this.#project.defect(ref), this.#project.comments(ref)])
    const having = (name: RegExp | string | undefined) => (name ? page.roles.filter((role) => (typeof name === 'string' ? role.name === name : name.test(role.name))).flatMap(({ people }) => people) : [])
    const last = comments.at(-1)
    return {
      number: page.number, title: page.title, state: page.state.name, isDone: page.isDone, isBack: page.isBack, severity: page.severity, waits: page.waits, fixers: having(form.fixer?.name),
      reporter: having(/创建者|报告人|提出人/)[0] ?? null, updatedAt: page.updatedAt, link: page.link, ...(last && { last: { by: last.by, at: last.at, text: inOneLine(last.text).slice(0, LAST_WORDS) } })
    }
  }

  /** Each is told as soon as it is read: if Orca is closed in the middle, the rest is somebody else's. */
  async #read(toRead: ToRead[]): Promise<void> {
    const left = [...toRead]
    const work = async () => {
      for (let one = left.shift(); one; one = left.shift()) {
        const { number, lease } = one
        const found = await this.#findOut(one).catch((error: unknown): FoundOut => {
          if (!isRefusal(error)) throw error
          return { number, lease, isGone: true }
        })
        await this.#call('POST', 'changes', { found: [found] })
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, work))
  }

  async #findOut({ space, number, lease, records, comments, wantsWords }: ToRead): Promise<FoundOut> {
    const ref: DefectRef = { space, number }
    const form = await this.#project.form(ref)
    const at = Date.now()
    const [events, said] = await Promise.all([records === null ? [] : eventsOf(ref, records), comments === null ? [] : rawComments(ref, comments || undefined).then((one) => one.comments)])
    const who = await named([...events.flatMap((event) => [...(event.by ? [event.by] : []), ...(event.kind === 'people' ? event.added : [])]), ...said.map(({ by }) => by)])
    const person = (key: string | null) => (key && who.get(key)) || null
    const last = said.at(-1)
    return {
      number, lease,
      upTo: { ...(records !== null && { records: at }), ...(comments !== null && { comments: at }) },
      changes: [
        ...events.flatMap((event) => happened(form, number, event, person)),
        ...said.map((one): Happened => ({ id: `${number} comment ${one.id}`, what: 'comment', at: one.at, by: person(one.by), asked: mentionedIn(one.text) }))
      ],
      ...(wantsWords && last && { last: { by: person(last.by)!, at: last.at, text: inOneLine(last.text).slice(0, LAST_WORDS) } })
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
