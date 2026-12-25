/**
 * Feishu Project for the panel of this person: which spaces they look at, the iterations and defects in there, and each
 * defect with what can be done about it. Everything is read with their own login when it is looked at. What was read a
 * moment ago is given once more, so that going back and forth asks nothing; on the disk none of it is kept.
 */
import { seenMark } from '../../../host/feishu/seen-mark.mjs'
import { wentWrong } from '../../../host/reports/why.mjs'
import type { Telling } from '../../worker/pages'
import type { Parts } from '../../worker/parts'
import { isPicture, sayFile, type FileHere } from './attach'
import { changeTo, choicesOf } from './change'
import { linkIn } from './links'
import { type Account, type AtWork, type Changeable, type Changed, type Choices, type Comments, type DefectPage, type DefectRef, type Defects, type Filled, type History, type InFeishu, type InIteration, type Iteration, type Iterations, type Move, type Moved, type NoteSaved, type Said, type Space, type Spaces } from './protocol'
import type { Row } from './query'
import { asDefect, commentsOf, defectPage, defectsIn, groupOf, iterationsOf, namesIn, openIn } from './read'
import { historyOf } from './records'
import { SignIn, type Login } from './sign-in'
import { forgetForms, formOf, recentSpaces, spaceCalled } from './space'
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

export class FeishuProject {
  readonly #given: Given
  readonly signIn: SignIn
  #spaces: Promise<Spaces> | null = null
  #iterations: Kept<Listed> | null = null
  readonly #defects = new Map<string, Kept<Defects>>()
  readonly #groups = new Map<string, Kept<string | null>>()
  /** The text of each defect as it was given to the panel, by its mark: what somebody else changed is told by it. */
  readonly #notes = new Map<string, string>()
  /** The login that all of this was read with; null while nobody has said yet whose it is. */
  #readBy: string | null = null

  constructor(given: Given) {
    this.#given = given
    this.signIn = new SignIn(given.orca, () => {
      const { loginId } = this.signIn
      // What was begun before it was known who they are is theirs: it need not be read a second time for that.
      if (this.#readBy !== null && this.#readBy !== loginId) this.forget()
      this.#readBy = loginId
      given.tell('account')
    }, (login) => {
      void this.#left(login).catch((error: Error) => wentWrong(given.orca.log, '没有告诉团队服务器已经退出飞书项目，过几分钟再说一次', error))
    })
  }

  /** What this person's own sessions are at with these defects: hand-over.ts knows it. */
  workHere: (numbers: string[]) => Promise<AtWork[]> = async () => []

  /** Nothing that was read with one login is there for the next. */
  forget(): void {
    this.#spaces = null
    this.#iterations = null
    this.#defects.clear()
    this.#groups.clear()
    this.#notes.clear()
    forgetForms()
  }

  /** Reads something with this person's login. When they have signed out by the time that it is there, it is for nobody. */
  async reading<T>(work: () => Promise<T>): Promise<T> {
    const { loginId } = this.signIn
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
    this.#spaces = null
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

  // ----- the spaces -----

  spaces(): Promise<Spaces> {
    this.#spaces ??= this.reading(() => this.#readSpaces())
    this.#spaces.catch(() => { this.#spaces = null })
    return this.#spaces
  }

  /** Nobody has to choose one before they see something: it is the one that they were in last, of those with iterations that run. */
  async #readSpaces(): Promise<Spaces> {
    const [kept, recent] = await Promise.all([this.#given.orca.storage.get(CHOSEN) as Promise<Space[] | null>, recentSpaces()])
    const chosen = kept?.length ? kept : await this.#likeliest(recent)
    return { chosen, others: recent.filter(({ key }) => !chosen.some((one) => one.key === key)) }
  }

  async #likeliest(recent: Space[]): Promise<Space[]> {
    let withDefects: Space | null = null
    for (const space of recent.slice(0, TRIED)) {
      const form = await formOf(space).catch((error: ToolError) => {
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
    await this.reading(() => formOf(space)) // one without defects is of no use here, and says so
    return space
  }

  async chooseSpaces(chosen: Space[]): Promise<Spaces> {
    const { chosen: before, others } = await this.spaces()
    await this.#given.orca.storage.set(CHOSEN, chosen)
    const now = { chosen, others: [...before, ...others].filter(({ key }) => !chosen.some((one) => one.key === key)) }
    this.#spaces = Promise.resolve(now)
    this.#iterations = null
    return now
  }

  async #form(space: string) {
    const { chosen, others } = await this.spaces()
    return formOf([...chosen, ...others].find(({ key }) => key === space) ?? await spaceCalled(space))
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
    const [me, { chosen }] = await Promise.all([this.signIn.me(), this.spaces()])
    const failed: { space: Space; error: ToolError }[] = []
    const read = await Promise.all(chosen.map((space) => this.#readSpace(space, me.key).then((one) => [one], (error: ToolError) => {
      // Without Feishu, or without a login, there is none of them. A space that this person may not look into any more does not take the others with it.
      if (!['refused', 'no_defect'].includes(error.code)) throw error
      failed.push({ space, error })
      return []
    }))).then((all) => all.flat())
    if (read.length === 0 && failed.length > 0) throw failed[0].error
    const all = read.flatMap(({ iterations }) => iterations)
    return {
      value: { spaces: chosen, iterations: [...all.filter(({ isDone }) => !isDone), ...all.filter(({ isDone }) => isDone)], me: { key: me.key, name: me.name }, at, failed: failed.map(({ space, error }) => ({ space, why: error.message })) },
      open: read.map(({ open }) => open)
    }
  }

  async #readSpace(space: Space, me: string): Promise<{ open: OpenRows; iterations: Iteration[] }> {
    const form = await formOf(space)
    const iterations = await iterationsOf(form)
    const rows = await openIn(form, iterations.filter(({ isDone }) => !isDone).map(({ id }) => id))
    return {
      open: { space, names: new Map(iterations.filter(({ isDone }) => !isDone).map(({ id, name }) => [id, name])), rows },
      iterations: iterations.map((one) => {
        const here = rows.filter(({ iterations: those }) => those.includes(one.id))
        return { ...one, open: here.length, mine: here.filter(({ waits }) => waits.some(({ key }) => key === me)).length }
      })
    }
  }

  defects({ space, iteration }: InIteration, anew = false): Promise<Defects> {
    const known = this.#defects.get(iteration)
    if (!anew && known && Date.now() - known.at < FRESH) return known.value
    const kept: Kept<Defects> = { at: Date.now(), value: this.reading(() => this.#readDefects({ space, iteration })) }
    kept.value.catch(() => { if (this.#defects.get(iteration) === kept) this.#defects.delete(iteration) })
    this.#defects.set(iteration, kept)
    return kept.value
  }

  async #readDefects({ space, iteration }: InIteration): Promise<Defects> {
    const at = Date.now()
    const [me, form] = await Promise.all([this.signIn.me(), this.#form(space)])
    const [{ rows, count }, group] = await Promise.all([defectsIn(form, [iteration]), this.#group(form.space, iteration)])
    return {
      space, iteration, group, at, me: { key: me.key, name: me.name }, more: count > rows.length,
      defects: rows.map((row) => asDefect(form, row)), people: namesIn(rows), states: form.states.map(({ name }) => name), severities: form.severity?.options.map(({ name }) => name) ?? [],
      work: await this.work(rows.filter(({ isDone }) => !isDone))
    }
  }

  /** That there is a chat is worth knowing, and no reason to show nothing where it cannot be read. */
  #group(space: Space, iteration: string): Promise<string | null> {
    const known = this.#groups.get(iteration)
    if (known && Date.now() - known.at < GROUP_FRESH) return known.value
    const value = groupOf(space, iteration).catch(() => {
      this.#groups.delete(iteration)
      return null
    })
    this.#groups.set(iteration, { at: Date.now(), value })
    return value
  }

  /**
   * Who is at work on these: this person's own sessions, as this Orca knows them, and of those of colleagues what the team
   * server says, which it does only to whoever may open them and has the defects before them. A list is as good without that.
   */
  async work(defects: { number: string; title: string; updatedAt: number }[]): Promise<AtWork[]> {
    const { team } = this.#given
    if (defects.length === 0) return []
    const here = await this.workHere(defects.map(({ number }) => number))
    if (!team.status.me || !team.status.blocks?.includes('feishu')) return here
    const told: AtWork[] = await team.link.call('POST', '/api/feishu/project/work/of', { defects: defects.map((one) => ({ number: one.number, mark: seenMark(one) })) }).catch(() => [])
    return [...here, ...told.filter(({ number, isMine }) => !isMine || !here.some((one) => one.number === number))]
  }

  // ----- one defect -----

  defect(ref: DefectRef): Promise<DefectPage> {
    return this.reading(async () => {
      const [{ key, name }, form] = await Promise.all([this.signIn.me(), this.#form(ref.space)])
      const page = await defectPage(form, ref, { key, name })
      const work = await this.work([page])
      this.#notes.set(page.noteMark, page.note)
      return { ...page, work, group: page.iteration ? await this.#group(form.space, page.iteration.id) : null }
    })
  }

  comments(ref: DefectRef): Promise<Comments> {
    return this.reading(() => commentsOf(ref))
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
