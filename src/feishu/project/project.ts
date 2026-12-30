/**
 * Feishu Project for the panel of this person: which spaces they look at, the iterations and defects in there, and each
 * defect with what can be done about it. Everything is read with their own login when it is looked at. What was read a
 * moment ago is given once more, so that going back and forth asks nothing; what was read last is there at once also after
 * Orca was closed (src/seen.ts). What is another question to Feishu, or one to the team server, is asked for by itself: what
 * people are called, the chat of an iteration, who is at work. Nothing waits for those.
 */
import { seenMark } from '../../../host/feishu/seen-mark.mjs'
import { wentWrong } from '../../../host/reports/why.mjs'
import { Seen, type Room } from '../../seen'
import type { Telling } from '../../worker/pages'
import type { Parts } from '../../worker/parts'
import { isPicture, sayFile, type FileHere } from './attach'
import { changeTo, choicesOf } from './change'
import { Forms } from './forms'
import { linkIn } from './links'
import { type Account, type AtWork, type Changeable, type Changed, type Choices, type Comments, type DefectPage, type DefectRef, type Defects, type Filled, type History, type InFeishu, type InIteration, type Iteration, type Iterations, type Move, type Moved, type NoteSaved, type Said, type SeenDefect, type SeenLists, type Space, type Spaces, type Working } from './protocol'
import type { Row } from './query'
import { asDefect, commentsOf, defectPage, defectsIn, forgetNames, groupOf, iterationsOf, named, nameKnown, namesIn, namesKnown, openIn, rememberNames, type Names } from './read'
import { historyOf } from './records'
import { SignIn, type Login } from './sign-in'
import { recentSpaces, spaceCalled } from './space'
import { ToolError } from './tool'
import { moveTo, saveNote, say } from './write'

export type Given = Parts & Telling

const CHOSEN = 'feishu.project.spaces'
/** The logins that are over and that the team server has not heard of yet. */
const LEFT = 'feishu.project.left'
const MINUTE = 60_000
/** What was read is given again for so long; whoever asks for it anew does not get that. */
const FRESH = MINUTE
/** Of an iteration's chat in Feishu nothing changes for weeks. */
const GROUP_FRESH = 60 * MINUTE
/** Among so many of the spaces that somebody was in lately, theirs is looked for. */
const TRIED = 5

/** The defects of the running iterations of one space that nobody is done with; `names`: of those iterations. */
export type OpenRows = { space: Space; names: Map<string, string>; rows: Row[] }
type Listed = { value: Iterations; open: OpenRows[] }
type Kept<T> = { at: number; value: Promise<T> }
type Marked = { number: string; title: string; updatedAt: number }

/** Whoever may not see something any more does not find it here either. */
const isGone = (error: unknown): boolean => error instanceof ToolError && (error.code === 'refused' || error.code === 'no_defect')
const keysOf = (spaces: Space[]) => spaces.map(({ key }) => key).join()
const listName = ({ space, iteration }: InIteration) => `defects ${space}/${iteration}`
const pageName = ({ space, number }: DefectRef) => `page ${space}/${number}`
const commentsName = ({ space, number }: DefectRef) => `comments ${space}/${number}`
/** Of what is too much for Orca, the newest half; the rest is there as soon as it was read. */
const lessDefects = (value: Defects): Defects => ({ ...value, defects: value.defects.slice(0, value.defects.length >> 1) })
const lessComments = (value: Comments): Comments => ({ ...value, comments: value.comments.slice(-(value.comments.length >> 1) || value.comments.length), more: true })

/** What was looked at here, for the next time: see `Seen`. */
export const SEEN: Room = { key: 'feishu.project.seen', about: '飞书项目上次读到的', bytes: 1_500_000, values: 200, quiet: 2_000 }

export class FeishuProject {
  readonly #given: Given
  readonly signIn: SignIn
  #spaces: Promise<Spaces> | null = null
  /** The same, once it is there. */
  #found: Spaces | null = null
  /** Those that were theirs the last time, where they were taken for so before Feishu has said anything. */
  #taken: Space[] | null = null
  readonly #forms: Forms
  #iterations: Kept<Listed> | null = null
  readonly #defects = new Map<string, Kept<Defects>>()
  readonly #groups = new Map<string, Kept<string | null>>()
  /** The text of each defect as it was given to the panel, by its mark: what somebody else changed is told by it. */
  readonly #notes = new Map<string, string>()
  readonly #seen: Seen
  /** What people are called was taken from what is kept. */
  #hasNames = false
  /** By number, what tells the team server that somebody has a defect before them. */
  readonly #marked = new Map<string, Marked>()
  /** The login that all of this was read with; null while nobody has said yet whose it is. */
  #readBy: string | null = null

  constructor(given: Given) {
    this.#given = given
    this.signIn = new SignIn(given.orca, () => {
      const { loginId } = this.signIn
      // What was begun before it was known who they are is theirs: it need not be read a second time for that.
      if (this.#readBy !== null && this.#readBy !== loginId) void this.forget()
      this.#readBy = loginId
      given.tell('account')
    }, (login) => {
      void this.forget()
      void this.#left(login).catch((error: Error) => wentWrong(given.orca.log, '没有告诉团队服务器已经退出飞书项目，过几分钟再说一次', error))
    })
    this.#seen = new Seen(given.orca, () => this.signIn.login(), SEEN)
    this.#forms = new Forms(this.#seen, () => this.#changed())
  }

  /** What this person's own sessions are at with these defects: hand-over.ts knows it. */
  workHere: (numbers: string[]) => Promise<AtWork[]> = async () => []

  /** Nothing that was read with one login is there for the next. */
  forget(): Promise<void> {
    this.#spaces = this.#found = this.#taken = null
    this.#iterations = null
    this.#defects.clear()
    this.#groups.clear()
    this.#notes.clear()
    this.#marked.clear()
    this.#forms.forget()
    forgetNames()
    this.#hasNames = false
    this.#given.last.forgetPart('feishu.project.')
    return this.#seen.forget()
  }

  // ----- from the last time -----

  /** What this person looked at last, before Feishu has said anything. */
  async seenLists(): Promise<SeenLists | null> {
    const login = await this.signIn.login()
    if (!login) return null
    const [iterations, spaces, last] = await Promise.all([this.#seen.look<Iterations>('iterations'), this.#seen.look<Spaces & { at: number }>('spaces'), this.#seen.lastOf('defects ')])
    const defects = last === null ? null : await this.#seen.look<Defects>(last)
    return { login: login.id, iterations, spaces, defects }
  }

  seenDefects(where: InIteration): Promise<Defects | null> {
    return this.#seen.look<Defects>(listName(where))
  }

  async seenDefect(ref: DefectRef): Promise<SeenDefect> {
    await this.#rememberNames()
    const [page, comments] = await Promise.all([this.#seen.look<DefectPage>(pageName(ref)), this.#seen.look<Comments>(commentsName(ref))])
    if (page) this.#notes.set(page.noteMark, page.note)
    return { page, comments: comments && { ...comments, comments: comments.comments.map((one) => ({ ...one, by: { key: one.by.key, name: nameKnown(one.by.key) || one.by.name } })) } }
  }

  async #rememberNames(): Promise<void> {
    if (this.#hasNames || !await this.signIn.login()) return
    const kept = await this.#seen.look<{ names: Names; at: number }>('names')
    if (this.#hasNames) return
    this.#hasNames = true
    if (kept) rememberNames(kept.names)
  }

  /** Stores what is stored later otherwise: this Orca is being closed. */
  async stop(): Promise<void> {
    await this.#seen.save()
  }

  /** Reads something with this person's login. When they have signed out by the time that it is there, it is for nobody. */
  async reading<T>(work: () => Promise<T>): Promise<T> {
    const loginId = (await this.signIn.login())?.id ?? null
    const value = await this.writing(work)
    if (loginId !== null && loginId !== this.signIn.loginId) throw new ToolError('tool_signed_out')
    return value
  }

  /** Does something with this person's login. That it has run out may be seen here first. */
  async writing<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch (error) {
      if (error instanceof ToolError && error.code === 'tool_signed_out') this.signIn.isOver()
      throw error
    }
  }

  async signOut(): Promise<Account> {
    const account = await this.signIn.out()
    this.#spaces = this.#found = this.#taken = null
    await this.#given.orca.storage.delete(CHOSEN)
    return account
  }

  async #left({ id }: Login): Promise<void> {
    const { storage } = this.#given.orca
    await storage.set(LEFT, [...await storage.get(LEFT) as string[] | null ?? [], id])
    await this.tellSignedOut()
  }

  /** From then on the team server tells this person nothing of any defect, gives nothing of theirs to a group or an address, and takes nothing that they had read. */
  async tellSignedOut(): Promise<void> {
    const { team, orca } = this.#given
    if (!team.status.me || !team.status.blocks?.includes('feishu')) return
    for (const login of await orca.storage.get(LEFT) as string[] | null ?? []) {
      await team.link.call('POST', '/api/feishu/project/signed-out', { login })
      const left = await orca.storage.get(LEFT) as string[] | null ?? []
      await orca.storage.set(LEFT, left.filter((one) => one !== login))
    }
  }

  /** Reads something while it is asked who is signed in: neither waits for the other. That nobody is says more than what could not be read then. */
  async #withMe<T>(work: () => Promise<T>): Promise<[InFeishu, T]> {
    const read = work()
    read.catch(() => {})
    const { key, name } = await this.signIn.me()
    return [{ key, name }, await read]
  }

  // ----- the spaces -----

  spaces(): Promise<Spaces> {
    if (this.#spaces) return this.#spaces
    const spaces = this.#spaces = this.reading(() => this.#readSpaces())
    spaces.then((found) => {
      if (this.#spaces !== spaces) return
      const taken = this.#taken
      this.#found = found
      this.#taken = null
      if (taken && keysOf(taken) !== keysOf(found.chosen)) this.#changed()
    }, () => { if (this.#spaces === spaces) this.#spaces = null })
    return spaces
  }

  /**
   * Those that this person looks at. Where they never chose one, Feishu has to be asked for it in several steps: those of the last time are taken
   * meanwhile, and if it is another one by now, what was read is read anew.
   */
  async #chosen(): Promise<Space[]> {
    const kept = await this.#given.orca.storage.get(CHOSEN) as Space[] | null
    if (kept?.length) return kept
    const last = this.#taken ?? (await this.#seen.look<Spaces & { at: number }>('spaces'))?.chosen
    if (this.#found) return this.#found.chosen
    if (!last?.length) return (await this.spaces()).chosen
    this.#taken = last
    this.spaces().catch(() => {}) // without Feishu, what is asked of these spaces says so
    return last
  }

  async #spaceOf(wanted: string): Promise<Space> {
    const isIt = ({ key }: Space) => key === wanted
    return (await this.#chosen()).find(isIt) ?? (await this.spaces()).others.find(isIt) ?? await spaceCalled(wanted)
  }

  /** Nobody has to choose one before they see something: it is the one that they were in last, of those with iterations that run. */
  async #readSpaces(): Promise<Spaces> {
    const keep = this.#seen.keeping()
    const [kept, recent] = await Promise.all([this.#given.orca.storage.get(CHOSEN) as Promise<Space[] | null>, recentSpaces()])
    const chosen = kept?.length ? kept : await this.#likeliest(recent)
    const spaces = { chosen, others: recent.filter(({ key }) => !chosen.some((one) => one.key === key)) }
    keep('spaces', { ...spaces, at: Date.now() })
    return spaces
  }

  async #likeliest(recent: Space[]): Promise<Space[]> {
    let withDefects: Space | null = null
    for (const space of recent.slice(0, TRIED)) {
      const form = await this.#forms.last(space).catch((error: ToolError) => {
        if (error.code === 'refused' || error.code === 'no_defect') return null // it has no iterations, or they may not look into it
        throw error
      })
      if (!form) continue
      withDefects ??= space
      if ((await iterationsOf(form)).some(({ isDone }) => !isDone)) return [space]
    }
    return withDefects ? [withDefects] : []
  }

  async findSpace(typed: string): Promise<Space> {
    const space = await this.reading(() => spaceCalled(linkIn(typed)?.space ?? typed.trim()))
    await this.reading(() => this.#forms.sure(space)) // one without defects is of no use here, and says so
    return space
  }

  async chooseSpaces(chosen: Space[]): Promise<Spaces> {
    const { chosen: before, others } = await this.spaces()
    await this.#given.orca.storage.set(CHOSEN, chosen)
    const now = { chosen, others: [...before, ...others].filter(({ key }) => !chosen.some((one) => one.key === key)) }
    this.#spaces = Promise.resolve(now)
    this.#found = now
    this.#taken = null
    this.#iterations = null
    return now
  }

  async #form(space: string) {
    return this.#forms.sure(await this.#spaceOf(space))
  }

  // ----- iterations and their defects -----

  async iterations(anew = false): Promise<Iterations> {
    return (await this.#listed(anew)).value
  }

  /** What somebody has to do in the iterations that run. `within`: it may have been read so long ago. */
  async open(within = FRESH): Promise<OpenRows[]> {
    return (await this.#listed(false, within)).open
  }

  #listed(anew: boolean, within = FRESH): Promise<Listed> {
    const known = this.#iterations
    if (!anew && known && Date.now() - known.at < within) return known.value
    const kept: Kept<Listed> = { at: Date.now(), value: this.reading(() => this.#readIterations()) }
    kept.value.catch(() => { if (this.#iterations === kept) this.#iterations = known })
    this.#iterations = kept
    return kept.value
  }

  async #readIterations(): Promise<Listed> {
    const at = Date.now()
    const keep = this.#seen.keeping()
    const failed: { space: Space; error: ToolError }[] = []
    const [me, { chosen, read }] = await this.#withMe(async () => {
      const chosen = await this.#chosen()
      const read = await Promise.all(chosen.map((space) => this.#readSpace(space).then((one) => [one], (error: ToolError) => {
        // Without Feishu, or without a login, there is none of them. A space that this person may not look into any more does not take the others with it.
        if (!['refused', 'no_defect'].includes(error.code)) throw error
        failed.push({ space, error })
        return []
      })))
      return { chosen, read: read.flat() }
    })
    if (read.length === 0 && failed.length > 0) throw failed[0].error
    const all = read.flatMap(({ open, iterations }) => iterations.map((one): Iteration => {
      const here = open.rows.filter(({ iterations: those }) => those.includes(one.id))
      return { ...one, open: here.length, mine: here.filter(({ waits }) => waits.some(({ key }) => key === me.key)).length }
    }))
    const value = { spaces: chosen, iterations: [...all.filter(({ isDone }) => !isDone), ...all.filter(({ isDone }) => isDone)], me, at, failed: failed.map(({ space, error }) => ({ space, why: error.message })) }
    keep('iterations', value)
    return { value, open: read.map(({ open }) => open) }
  }

  async #readSpace(space: Space): Promise<{ open: OpenRows; iterations: Awaited<ReturnType<typeof iterationsOf>> }> {
    const form = await this.#forms.last(space)
    const iterations = await iterationsOf(form)
    const running = iterations.filter(({ isDone }) => !isDone)
    return { open: { space, names: new Map(running.map(({ id, name }) => [id, name])), rows: await openIn(form, running.map(({ id }) => id)) }, iterations }
  }

  defects({ space, iteration }: InIteration, anew = false): Promise<Defects> {
    const known = this.#defects.get(iteration)
    if (!anew && known && Date.now() - known.at < FRESH) return known.value
    const kept: Kept<Defects> = { at: Date.now(), value: this.reading(() => this.#readDefects({ space, iteration })) }
    kept.value.catch((error: unknown) => {
      if (this.#defects.get(iteration) === kept) this.#defects.delete(iteration)
      if (isGone(error)) void this.#seen.drop([listName({ space, iteration })])
    })
    this.#defects.set(iteration, kept)
    return kept.value
  }

  async #readDefects(where: InIteration): Promise<Defects> {
    const { space, iteration } = where
    const at = Date.now()
    const keep = this.#seen.keeping()
    const [me, { form, rows, count }] = await this.#withMe(async () => {
      const form = await this.#forms.last(await this.#spaceOf(space))
      return { form, ...await defectsIn(form, [iteration]) }
    })
    const value = {
      space, iteration, at, me, more: count > rows.length,
      defects: rows.map((row) => asDefect(form, row)), people: namesIn(rows), states: form.states.map(({ name }) => name), severities: form.severity?.options.map(({ name }) => name) ?? []
    }
    for (const one of value.defects) this.#mark(one)
    keep(listName(where), value, lessDefects)
    return value
  }
  #mark({ number, title, updatedAt }: Marked): void {
    this.#marked.set(number, { number, title, updatedAt })
  }

  /** The chat in Feishu that an iteration has; null where it has none. */
  group({ space, iteration }: InIteration): Promise<string | null> {
    const known = this.#groups.get(iteration)
    if (known && Date.now() - known.at < GROUP_FRESH) return known.value
    const value = this.reading(async () => groupOf(await this.#spaceOf(space), iteration))
    value.catch(() => { this.#groups.delete(iteration) })
    this.#groups.set(iteration, { at: Date.now(), value })
    return value
  }

  /** Of those that were read since Orca was started, as the team server says something only of what this person has before them. */
  working(numbers: string[]): Promise<Working> {
    return this.work(numbers.flatMap((number) => this.#marked.get(number) ?? []))
  }

  /**
   * Who is at work on these: this person's own sessions, as this Orca knows them, and of those of colleagues what the team
   * server says, which it does only to whoever may open them and has the defects before them. A list is as good without that.
   */
  async work(defects: Marked[]): Promise<Working> {
    const { team } = this.#given
    if (defects.length === 0) return { work: [], isCut: false }
    const here = await this.workHere(defects.map(({ number }) => number))
    if (!team.status.me || !team.status.blocks?.includes('feishu')) return { work: here, isCut: false }
    const told: AtWork[] | null = await team.link.call('POST', '/api/feishu/project/work/of', { defects: defects.map((one) => ({ number: one.number, mark: seenMark(one) })) }).catch(() => null)
    return { work: [...here, ...(told ?? []).filter(({ number, isMine }) => !isMine || !here.some((one) => one.number === number))], isCut: told === null }
  }

  // ----- one defect -----

  /** Without who is at work on it and the chat of its iteration. */
  defect(ref: DefectRef): Promise<DefectPage> {
    const at = Date.now()
    const keep = this.#seen.keeping()
    return this.reading(async () => {
      const [me, about] = await this.#withMe(async () => defectPage(await this.#forms.last(await this.#spaceOf(ref.space)), ref))
      const page = { ...about, me, work: [], group: null, at }
      this.#notes.set(page.noteMark, page.note)
      this.#mark(page)
      keep(pageName(ref), page)
      return page
    }).catch((error: unknown) => {
      if (isGone(error)) void this.#seen.drop([pageName(ref), commentsName(ref)])
      throw error
    })
  }

  /** With them, for whoever asks for all of it at once. */
  async wholeDefect(ref: DefectRef): Promise<DefectPage> {
    const page = await this.defect(ref)
    const [{ work }, group] = await Promise.all([this.work([page]), page.iteration && this.group({ space: ref.space, iteration: page.iteration.id }).catch(() => null)])
    return { ...page, work, group }
  }

  /** By whom they are is not known of all of them yet, see `names`. */
  async comments(ref: DefectRef): Promise<Comments> {
    await this.#rememberNames()
    const at = Date.now()
    const keep = this.#seen.keeping()
    const value = { ...await this.reading(() => commentsOf(ref)), at }
    keep(commentsName(ref), value, lessComments)
    return value
  }

  /** What people are called, by their key. */
  names(keys: string[]): Promise<Record<string, string>> {
    const keep = this.#seen.keeping()
    return this.reading(async () => {
      const who = await named(keys)
      keep('names', { names: namesKnown(), at: Date.now() })
      return Object.fromEntries([...who.values()].map(({ key, name }) => [key, name]))
    })
  }

  /** With the names, for whoever asks for all of it at once; also where those cannot be read. */
  async wholeComments(ref: DefectRef): Promise<Comments> {
    const value = await this.comments(ref)
    const names = await this.names(value.comments.map(({ by }) => by.key)).catch((): Record<string, string> => ({}))
    return { ...value, comments: value.comments.map((one) => ({ ...one, by: { key: one.by.key, name: names[one.by.key] ?? (one.by.name || '（名字没读到）') } })) }
  }

  history(ref: DefectRef): Promise<History> {
    return this.reading(async () => historyOf(await this.#form(ref.space), ref))
  }

  async form(ref: Pick<DefectRef, 'space'>) {
    return this.reading(() => this.#form(ref.space))
  }

  // ----- changing one -----

  /** What lists say is not so any more: they are read anew when they are looked at. */
  forgetLists(): void {
    this.#defects.clear()
    if (this.#iterations) this.#iterations.at = 0
  }

  #changed(): void {
    this.forgetLists()
    this.#given.tell('defects')
  }

  async move(ref: DefectRef, change: { from: string; move: Move; filled: Filled[]; asIs?: boolean }): Promise<Moved> {
    try {
      return await this.writing(async () => moveTo(await this.#form(ref.space), ref, change))
    } finally {
      this.#changed()
    }
  }

  choices(ref: DefectRef, what: Changeable): Promise<Choices> {
    return this.reading(async () => choicesOf(await this.#form(ref.space), ref, what))
  }

  async change(ref: DefectRef, change: { what: Changeable; from: string[]; to: string[] }): Promise<Changed> {
    try {
      return await this.writing(async () => changeTo(await this.#form(ref.space), ref, change))
    } finally {
      this.#changed()
    }
  }

  async saveNote(ref: DefectRef, change: { way: 'add' | 'edit'; text: string; mark: string; asIs?: boolean }): Promise<NoteSaved> {
    const { name } = await this.signIn.me()
    const at = new Date()
    const time = [at.getHours(), at.getMinutes(), at.getSeconds()].map((part) => String(part).padStart(2, '0'))
    const signed = (isExact: boolean) => `（${name} ${at.getMonth() + 1} 月 ${at.getDate()} 日 ${time.slice(0, isExact ? 3 : 2).join(':')} 补）`
    const saved = await this.writing(async () => saveNote(await this.#form(ref.space), ref, change, this.#notes.get(change.mark) ?? null, signed))
    this.#notes.set(saved.mark, saved.note)
    if (saved.outcome === 'saved') this.#changed()
    return saved
  }

  say(ref: DefectRef, { text, mentions, asIs = false, pictures = [] }: { text: string; mentions: InFeishu[]; asIs?: boolean; pictures?: FileHere[] }): Promise<Said> {
    return this.writing(() => say(ref, text, mentions, asIs, pictures))
  }

  /** Pictures go with the words into one comment; every other file into one of its own. @returns what is there; what is, when it went wrong in the middle, the error says */
  async attach(ref: DefectRef, files: FileHere[], text: string): Promise<{ placed: string[] }> {
    const [pictures, others] = [files.filter(isPicture), files.filter((file) => !isPicture(file))]
    const placed: string[] = []
    let isSaid = false
    try {
      if (text.trim() || pictures.length > 0) {
        const said = await this.say(ref, { text, mentions: [], pictures })
        if (said.outcome === 'cleaned') throw new ToolError('password')
        isSaid = text.trim() !== ''
        placed.push(...pictures.map(({ name }) => name))
      }
      for (const file of others) {
        await this.writing(() => sayFile(ref, file))
        placed.push(file.name)
      }
      return { placed }
    } catch (error) {
      const there = [...(isSaid ? ['那句话'] : []), ...placed]
      if (!(error instanceof ToolError) || there.length === 0) throw error
      throw new ToolError(error.code, `${there.join('、')} 已经在单子上了；${error.message}`)
    }
  }
}
