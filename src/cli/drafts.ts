/**
 * What agents want to have sent in this person's name waits here, on this computer alone, until they have read it and
 * press, or do not want it: nothing is ever sent without that. How each kind is sent, the parts of the command say
 * (`drafts` in host/cli/part.mjs).
 *
 * What is shown and what is sent are the same thing, whatever an agent does: see cards.ts. A press names the seal that it
 * saw, and what has that seal is sent, or nothing. Each version of a draft has its own number, words, files and card, and
 * all that is shown of one is from the same version.
 *
 * It is written down before anybody is told of it: a draft before its agent hears that it is there, and that it is being
 * sent, with the very words, before anything leaves. So one of which nobody heard how it ended is `unsure` for good,
 * until this person has looked and says which it is; it never waits again by itself. Of one that goes out in several steps,
 * it is written down before each what would be left if nobody heard of that one: what they say then is about that step
 * alone, and what was not tried yet still waits.
 *
 * All of it belongs to one login. What was begun with a login that has ended comes to nothing, wherever it was.
 */
import { hostname } from 'node:os'
import type { OrcaWorkerApi } from 'orca/worker'
import { DRAFT_KINDS } from '../../host/cli/index.mjs'
import { TeamError, type Left, type NewDraft } from '../../host/cli/part.mjs'
import { sendable } from '../../host/quotable.mjs'
import type { Piece } from '../feishu/project/protocol'
import type { Agent, InOrca } from '../protocol'
import { asJson } from '../worker/answers'
import type { Answered } from './asks'
import { AskedError } from './asks'
import { asking, Cards, kindOf, type Ask, type View } from './cards'
import { aboutFiles, dropAll, dropFiles, filesFrom, pieceOf, putFiles, whileSending, type File } from './draft-files'
import { DraftStore } from './draft-store'
import { NOT_KNOWN, Reworded } from './reworded'
import { orcaName } from './orca-name'
import type { AgentDraft, AgentDraftState } from './protocol'
import { bringWords, forgetThere, wordsApart, type AskHost, type There } from './words-there'

const [KEPT_FOR, MOST_ENDED, MOST_OPEN, MOST_TEXT, MOST_PUTS] = [3 * 24 * 3_600_000, 50, 30, 20_000, 100]
const OPEN: AgentDraftState[] = ['waiting', 'failed', 'unsure']
/** With these it can be sent, or an agent can put something else in its place. */
const READY: AgentDraftState[] = ['waiting', 'failed']
const INTERRUPTED = 'Orca 在中途关掉了，不知道发出去没有。先去看一眼，再在下面点是哪一种'
const LEFT = '他已经退出团队了，没有做'

/**
 * A session that had a part in what a draft says. `sourceId`: as the server calls it; null where nobody knows which it was.
 * `hostId`: the computer it was called on, null for the one that Orca runs on. `isTold`: it knows how the draft ended.
 */
export type Origin = { who: string; agent: Agent | null; sourceId: string | null; hostId: string | null; session: InOrca | null; isTold?: boolean }
export type By = Omit<Origin, 'isTold'>
/** What is written down. `login`: whose it is. `title`, `to`: for the lists, once it is over. `typed`: the words as this person has changed them and not sent them; `typedBefore`: the same of a version that is no longer there. `sentText`: what went out, or was on its way. `there`: the words are still on the computer that it was put on. */
export type Kept = {
  id: number; version: number; login: string; kind: string; text: string; params: unknown; files: File[]; folder: string; origins: Origin[]; at: number; endedAt?: number; state: AgentDraftState; title: string; to: string
  typed?: string; typedBefore?: string; sentText?: string; why?: string; said?: string; isKnown?: true; there?: There
}
/** What another computer hears of a draft that was put from there. `isChanged`: this person had changed the words before they sent it. */
export type FarDraft = { name: string; state: AgentDraftState; title: string; at: number; who: string; endedAt?: number; said?: string; isChanged?: boolean; why?: string }
/** What `team` answers its agent with. `name`: how it calls the draft from now on. `at`: the computer whose Orca has it. */
export type Put = { name: string; title: string; effects: string[]; at: string; replaced?: string }
type Needs = {
  orca: OrcaWorkerApi
  /** Everything that the panel can ask for, too. */
  ask(name: string, input?: object): Promise<Answered>
  askHost: AskHost
  /** Whose login this is now; null while there is none. */
  login(): string | null
  /** Something is different: the panels are told. */
  changed(): void
  /** One has ended, so that its agents are to hear of it. */
  ended(draft: Kept): void
}
type Trouble = Error & { kind?: string; left?: Left }

/** Nothing in it that nobody can see: what is read is all there is, and it is sent as it is read. */
function readable<T>(value: T): T {
  if (typeof value === 'string') return sendable(value) as T
  if (Array.isArray(value)) return value.map(readable) as T
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, readable(one)])) as T
}
const isDraft = ({ id, version, login, kind, text, files, folder, origins, state, title, to }: Kept): boolean => (
  Number.isSafeInteger(id) && Number.isSafeInteger(version) && [login, state, title, to, folder].every((one) => typeof one === 'string') && Object.hasOwn(DRAFT_KINDS, kind) && typeof text === 'string' && text.length <= MOST_TEXT
  && Array.isArray(files) && files.every(({ name, bytes, hash }) => typeof name === 'string' && typeof bytes === 'number' && typeof hash === 'string') && Array.isArray(origins) && origins.every((one) => typeof one?.who === 'string')
)
const isSameOrigin = (one: Pick<Origin, 'sourceId' | 'hostId'>, other: Pick<Origin, 'sourceId' | 'hostId'>) => one.sourceId === other.sourceId && one.hostId === other.hostId

export class AgentDrafts {
  readonly #needs: Needs
  readonly #store: DraftStore<Kept>
  readonly #cards: Cards<Kept>
  readonly #ask: Ask
  readonly #reworded: Reworded
  /** The newest first. */
  #drafts: Kept[] = []
  #last = 0
  /** Tells this Orca from another one of the same person: a number from here means nothing there. */
  #orca = ''
  /** Being changed or sent right now: nothing else is done with these meanwhile. */
  readonly #held = new Set<number>()
  /** What agents write down goes one after the other, so that of one thing there is never more than one. */
  #line: Promise<unknown> = Promise.resolve()
  /** By the name that a call has: asked for a second time, as the answer was lost, it is the same draft. */
  readonly #puts = new Map<string, Promise<Put>>()
  /** Another one with every login that ends. */
  #span = 0
  /** What was kept from before has been read. */
  readonly ready: Promise<void>

  constructor(needs: Needs) {
    this.#needs = needs
    this.#ask = asking(needs.ask)
    this.#store = new DraftStore(needs.orca)
    this.#cards = new Cards(this.#ask)
    this.#reworded = new Reworded(this.#ask)
    this.ready = this.#read().catch((error: Error) => needs.orca.log(`读取 AI 写好的草稿失败：${error.message}`))
  }

  async #read(): Promise<void> {
    const { drafts, last } = await this.#store.read()
    this.#last = last
    this.#orca = await orcaName(this.#needs.orca)
    // Somebody may have written there meanwhile: it is taken as anything else that comes from outside.
    this.#drafts = drafts.map(readable).filter(isDraft)
      .toSorted((one, other) => other.at - one.at).map((one) => (one.state === 'sending' ? { ...one, state: 'unsure', why: INTERRUPTED, text: one.sentText ?? one.text } : one))
    this.#needs.changed()
  }

  // ----- whose it is -----

  /** Those of whoever is signed in now. */
  get #mine(): Kept[] {
    const login = this.#needs.login()
    return login === null ? [] : this.#drafts.filter((one) => one.login === login)
  }

  /** @returns throws once the login has ended with which this was begun: to be asked after everything that took a while */
  #forLogin(): { login: string; still: () => void; isStill: () => boolean } {
    const [login, span] = [this.#needs.login(), this.#span]
    if (login === null) throw new TeamError('person', '他还没有加入团队。', ['team setup'])
    const isStill = () => this.#span === span && this.#needs.login() === login
    return { login, isStill, still: () => { if (!isStill()) throw new TeamError('person', `${LEFT}。`) } }
  }

  #now(id: number): Kept | undefined {
    return this.#mine.find((one) => one.id === id)
  }

  /** As it stands: whoever read it earlier and has waited since goes by this. */
  #isNow = ({ id, version, state }: Kept): boolean => {
    const now = this.#now(id)
    return now?.version === version && now.state === state
  }

  // ----- to be looked at -----

  /** As the panel and `team draft` on this computer have them. */
  async shown(): Promise<(AgentDraft & { name: string })[]> {
    await this.ready
    const { isStill } = this.#forLogin()
    await this.#ensureCards()
    return (isStill() ? this.#mine : []).map((draft) => ({ ...this.#shown(draft), name: this.#nameOf(draft.id, null) }))
  }

  /**
   * For an agent on another computer, whose answer goes by the team server: those that were put from there, and of these how
   * they are and what came of it. No words: what this person has made of them, sent or not, stays here, and what they
   * were before that the agent knows. One that was joined with one from here is told as well: of its words nothing is said,
   * and of who had a part in it only those from there.
   */
  async far(computer: string): Promise<FarDraft[]> {
    await this.ready
    this.#forLogin()
    return this.#mine.filter(({ origins }) => origins.some((one) => one.hostId === computer)).map(({ id, state, title, at, endedAt, said, why, text, sentText, origins }) => ({
      name: this.#nameOf(id, computer), state, title, at, who: [...new Set(origins.filter(({ hostId }) => hostId === computer).map(({ who }) => who))].join('、'), ...(endedAt !== undefined && { endedAt }), ...(state === 'sent' && { said, isChanged: sentText !== undefined && sentText !== text }),
      // Why they did not want it, they said to the agents that wrote it: the news tells it to them (newsOf), and this list to nobody.
      ...(why !== undefined && state !== 'dropped' && { why })
    }))
  }

  async #ensureCards(): Promise<void> {
    await Promise.all(this.#mine.filter(({ state }) => OPEN.includes(state)).map((draft) => this.#cards.ensure(draft, () => this.#now(draft.id)?.version === draft.version)))
  }

  #nameOf(id: number, computer: string | null): string {
    return computer === null ? String(id) : `${id}-${this.#orca}`
  }

  /** All of it from one version: its words and files, its card and its seal. What became of it is as it is now. */
  #shown({ params: _, login: __, origins, files, version: ___, folder: _____, there, ...draft }: Kept): AgentDraft {
    const kept = this.#now(draft.id)!
    const view = this.#cards.at(kept)
    const [{ sends: ____, ...seen }, comes] = [view?.card ?? { about: '', facts: [], effects: [], press: '', less: '', isUrgent: false, title: draft.title, to: draft.to, sends: null }, this.#comesOf(kept)]
    const unread = this.#cards.whyNot(kept)
    const here = origins.findLast(({ hostId, session }) => hostId === null && session)
    const asks = draft.state === 'unsure' ? kindOf(draft.kind).asks?.({ text: draft.sentText ?? draft.text, params: kept.params, files }) : null
    return {
      ...draft, ...seen, text: (draft.state === 'unsure' ? draft.sentText : undefined) ?? view?.of.text ?? draft.text, files: (view?.of.files ?? files).map(({ name, bytes }) => ({ name, bytes })), seal: this.#cards.sealOf(kept),
      who: [...new Set(origins.map(({ who }) => who))].join('、'), agent: origins.at(-1)?.agent ?? null, sourceIds: origins.flatMap(({ sourceId }) => sourceId ?? []), session: here?.session ?? null,
      ...(unread !== undefined && OPEN.includes(draft.state) && { unread }), ...(there && OPEN.includes(draft.state) && { isAway: true as const }), ...(asks && { asks }), ...(comes && { effects: comes })
    }
  }

  /** What comes of it with the words that this person has written, where that is not what the card says. What nobody knows yet is looked at, and told then. */
  #comesOf({ id, typed, state }: Kept): string[] | null {
    const now = () => {
      const draft = this.#now(id)
      const view = draft && this.#cards.at(draft)
      return view && draft.typed !== undefined && OPEN.includes(draft.state) ? { view, words: draft.typed } : null
    }
    const one = OPEN.includes(state) && typed !== undefined ? now() : null
    if (!one) return null
    const known = this.#reworded.at(one.view, one.words)
    if (known) return known === one.view.card ? null : known.effects
    void this.#reworded.keepLooking(id, now).then(() => this.#needs.changed(), (error: Error) => this.#needs.orca.log(`改过的评论会通知谁，没有核对成：${error.message}`))
    return NOT_KNOWN
  }

  /** What is in a file that would go along, for this person to look at. */
  async piece(id: number, { seal, nth, from }: { seal: string; nth: number; from: number }): Promise<Piece> {
    const { of } = this.#seen(id, seal)
    if (!of.files[nth]) throw new Error('没有这个附件')
    return pieceOf(of, nth, from)
  }

  // ----- from an agent -----

  /** `once`: the name of this call. */
  put(asked: NewDraft & { once?: string }, by: By): Promise<Put> {
    const { once } = asked
    const known = once ? this.#puts.get(once) : undefined
    if (known) return known
    const put = this.#line.then(() => this.#putNow(asked, by))
    this.#line = put.catch(() => {})
    if (once) {
      this.#puts.set(once, put)
      if (this.#puts.size > MOST_PUTS) this.#puts.delete(this.#puts.keys().next().value!)
      put.catch(() => this.#puts.delete(once)) // nothing came of it: it may be tried again
    }
    return put
  }

  async #putNow(asked: NewDraft, by: By): Promise<Put> {
    await this.ready
    const { login, still } = this.#forLogin()
    await this.#ensureCards() // what waited before Orca was started anew is known by its card, too
    const { kind, text, params: said } = readable({ kind: asked.kind, text: (asked.text ?? '').trim(), params: asJson(asked.params ?? {}) as unknown })
    const { params, there } = wordsApart(kind, said, by.hostId)
    if (text.length > MOST_TEXT) throw new Error(`太长了，最多 ${MOST_TEXT} 个字`)
    const given = filesFrom(asked.files)
    const wanted = { kind, text, params, files: aboutFiles(given), computer: by.hostId }
    const first = await this.#cards.make(wanted)
    still()
    const before = this.#mine.find((one) => one.kind === kind && [...OPEN, 'sending'].includes(one.state) && this.#cards.at(one)?.card.about === first.about)
    if (before && (before.state === 'sending' || this.#held.has(before.id))) throw new TeamError('failed', '他刚点了上一份，正在发，没有再放。等一会儿用 team draft 看结果。', ['team draft'])
    if (before?.state === 'unsure') throw new TeamError('person', '上一份不确定发出去没有，没有再放。请他先在“待办”里那一行点是哪一种。', ['team draft'])
    if (!before && this.#mine.filter(({ state }) => OPEN.includes(state)).length >= MOST_OPEN) throw new Error(`已经有 ${MOST_OPEN} 份在等他点了，先请他处理几份`)
    const joined = before && kindOf(kind).join?.({ ...before, files: [] }, { ...wanted, files: [] })
    const card = joined ? await this.#cards.make({ ...wanted, ...joined }) : first
    if (before && (!this.#isNow(before) || this.#held.has(before.id))) throw new TeamError('failed', '他刚点了上一份，没有再放。用 team draft 看结果，还要的话再放一次。', ['team draft'])
    const [id, version] = [before?.id ?? ++this.#last, (before?.version ?? 0) + 1]
    const { computer: _, ...own } = wanted
    const draft: Kept = {
      ...own, ...joined, login, id, version, folder: `${id}-${version}`, at: Date.now(), state: 'waiting', title: card.title, to: card.to, ...(there && { there }),
      // Whoever had a part in the words hears what becomes of them.
      origins: [...(joined ? before!.origins.filter((one) => !isSameOrigin(one, by)) : []), by]
    }
    await this.#swap(before, draft, given, card, still)
    if (!before) this.#tell(`${by.who} 写好了，等你点：${card.title}`)
    // Of one that was joined with what came from another computer, an agent hears its own part.
    return { name: this.#nameOf(draft.id, by.hostId), title: first.title, effects: first.effects, at: hostname(), ...(before && { replaced: joined ? '和之前放的合成一份了，他点一次就行。' : '之前放的那一份换掉了。' }) }
  }

  /** They open one whose words are still on the computer that it was put on: from here on it is like any other, and what they have then before them has another seal. */
  async bring(id: number, { seal }: { seal: string }): Promise<void> {
    await this.ready
    const { still } = this.#forLogin()
    await this.#ensureCards()
    const { of } = this.#seen(id, seal)
    if (!of.there) return
    const { there, ...was } = of
    const { text, params } = await bringWords(this.#needs.askHost, of.kind, there)
    if (!text) throw new Error('那台电脑上没有写的字。让 AI 再放一次')
    const own = { kind: of.kind, text, params: { ...(of.params as object), ...params }, files: of.files }
    const card = await this.#cards.make({ ...own, computer: there.hostId })
    still()
    if (!this.#isNow(of) || this.#held.has(id)) throw new Error('AI 刚换了一版，再看一眼')
    await this.#swap(this.#now(id), { ...was, ...own, version: of.version + 1, folder: `${id}-${of.version + 1}`, title: card.title, to: card.to }, [], card, still)
    forgetThere(this.#needs.askHost, there)
  }

  /** The new version is on the disk with its files before it counts, and the one before it cannot be sent meanwhile. */
  async #swap(before: Kept | undefined, draft: Kept, given: Parameters<typeof putFiles>[1], card: View<Kept>['card'], still: () => void): Promise<void> {
    this.#held.add(draft.id)
    try {
      const typedBefore = before?.typed ?? before?.typedBefore
      const whole = { ...draft, ...(typedBefore !== undefined && typedBefore !== draft.text && { typedBefore }) }
      await putFiles(draft, given)
      await this.#store.write(whole)
      still()
      this.#cards.put(whole, card)
      this.#drafts = [whole, ...this.#drafts.filter(({ id }) => id !== draft.id)]
      if (before) void dropFiles(before)
      this.#needs.changed()
    } catch (error) {
      void dropFiles(draft)
      // What is there now is what is to be on the disk: the one before, or nothing.
      const now = this.#drafts.find(({ id }) => id === draft.id)
      await (now ? this.#store.write(now) : this.#store.delete(draft.id)).catch(() => {})
      if (error instanceof TeamError) throw error
      this.#needs.orca.log(`草稿没有存下来：${(error as Error).message}`)
      throw new TeamError('failed', '没有放上：这台电脑上没能存下来，看看磁盘是不是满了。再放一次。')
    } finally {
      this.#held.delete(draft.id)
    }
  }

  #tell(body: string): void {
    void this.#needs.orca.host.call('notifications.show', { title: '团队会话', body }).catch(() => {})
  }

  /** What an agent does not want to have sent any more. `name`: as it was told. */
  async takeBack(name: string, by: By): Promise<{ title: string }> {
    await this.ready
    const draft = this.#mine.find(({ id }) => this.#nameOf(id, by.hostId) === name)
    if (!draft || !draft.origins.every((one) => isSameOrigin(one, by))) throw new TeamError('nothing', '没有这一份，或者不全是这个会话放的：那样只有他自己能不要它。', ['team draft'])
    await this.#end({ ...this.#ready(draft.id), state: 'taken' }, by)
    return { title: draft.title }
  }

  /** What a session has not heard of yet. It counts as heard only once `heard` says so. */
  async newsFor({ sourceId, hostId }: By): Promise<{ id: number; text: string }[]> {
    await this.ready
    if (sourceId === null) return []
    return this.untold().filter(({ origins }) => origins.some((one) => !one.isTold && isSameOrigin(one, { sourceId, hostId })))
      .map((draft) => ({ id: draft.id, text: newsOf(draft, this.#nameOf(draft.id, hostId), { isHere: hostId === null, isItsOwn: draft.origins.every((one) => one.hostId === hostId) }) }))
  }

  /** Those of which some agent still has to hear. */
  untold(): Kept[] {
    return this.#mine.filter(({ endedAt, origins }) => endedAt !== undefined && origins.some(({ isTold }) => !isTold))
  }

  heard(ids: number[], by: Pick<By, 'sourceId' | 'hostId'>): void {
    this.#note(ids, ({ origins }) => ({ origins: origins.map((one) => (isSameOrigin(one, by) ? { ...one, isTold: true } : one)) }))
  }

  #note(ids: number[], change: (draft: Kept) => Partial<Kept>): void {
    for (const draft of this.#mine.filter(({ id }) => ids.includes(id))) this.#replace({ ...draft, ...change(draft) })
  }

  // ----- from this person -----

  /** The version that they had before them, if it is still the one that counts and nothing is done with it. */
  #seen(id: number, seal: string): View<Kept> {
    const draft = this.#ready(id)
    const view = this.#cards.at(draft)
    if (!view) throw new Error(`现在核对不了，没有发：${this.#cards.whyNot(draft) ?? '再试一次'}`)
    if (view.seal !== seal) throw new Error('AI 刚换了一版，再看一眼再点')
    return view
  }

  #ready(id: number, states = READY): Kept {
    const draft = this.#now(id)
    if (draft && states.includes(draft.state) && !this.#held.has(id)) return draft
    if (draft?.state === 'sending' || this.#held.has(id)) throw new Error('正在发，或者 AI 正在换一版，等一会儿')
    if (draft?.state === 'unsure') throw new Error('不确定发出去没有，先点是哪一种')
    throw new Error(draft?.state === 'taken' ? 'AI 把它收回了' : '这一份已经发出去了，或者已经不要了')
  }

  /** What they have changed and not sent: it is there again after the panel, or Orca, was closed. `isChosen`: of their words from before and those that the agent has written since, they want these. Done once it is on the disk. */
  async type(id: number, { seal, text: typed, isChosen = false }: { seal: string; text: string; isChosen?: boolean }): Promise<void> {
    await this.ready
    const text = sendable(typed)
    const draft = this.#now(id)
    if (!draft || !OPEN.includes(draft.state)) return
    if (this.#held.has(id)) throw new Error('AI 正在换一版') // the panel has the words, and brings them once more
    const { typed: _, typedBefore, ...rest } = draft
    // Of a version that is no longer there, it is kept beside the new one.
    if (this.#cards.sealOf(draft) !== seal) return this.#keep({ ...draft, typedBefore: text })
    await this.#keep({ ...rest, ...(text !== draft.text && { typed: text }), ...(typedBefore !== undefined && !isChosen && { typedBefore }) })
  }

  /**
   * Sends what has this seal, with the words as this person left them. That it was they who pressed, `KnownPanels` has seen
   * to. `effects`: what they read that comes of it; where other words have changed that, it stands before them first.
   */
  async send(id: number, { seal, text: typed, less = false, effects }: { seal: string; text: string; less?: boolean; effects?: string[] }): Promise<Kept> {
    await this.ready
    const { still, isStill } = this.#forLogin()
    await this.#ensureCards() // the worker may have been started anew under an open panel
    const view = this.#seen(id, seal)
    const { of, card } = view
    if (of.there) throw new Error('先看写了什么，再发')
    if (this.#now(id)!.typedBefore !== undefined) throw new Error('AI 换了一版，你之前也改过字。先选用哪一版，再发')
    // The panel takes out what nobody sees while they write. What it did not, they have not seen go.
    if (sendable(typed) !== typed) throw new Error('里面有看不见的字，没有发。把那一段重新写一遍再发')
    const [kind, text] = [kindOf(of.kind), typed.trim()]
    if (of.text.trim() && !text) throw new Error('还没有写字，写一句再发')
    if (text.length > MOST_TEXT) throw new Error(`太长了，最多 ${MOST_TEXT} 个字`)
    const comes = await this.#reworded.look(view, text)
    still()
    this.#seen(id, seal)
    if (JSON.stringify(comes.effects) !== JSON.stringify(effects ?? card.effects)) {
      await this.type(id, { seal, text })
      throw new Error(`你改过字，发出去以后会怎样也变了：${comes.effects.join('；') || '不会通知谁'}。看一眼，没问题就再点一次`)
    }
    const sends = less && kind.lessen ? kind.lessen(comes.sends) : comes.sends
    const was = this.#now(id)!
    const { typed: _, why: __, ...rest } = was
    let sending: Kept = { ...rest, state: 'sending', sentText: text }
    let hasLeft = false
    /** Before a step: what would be left if nobody heard how it ended. Where that cannot be kept, the step is not taken, as nobody could tell afterwards whether it was. */
    const note = async ({ text: left = sending.sentText, params = sending.params }: Left) => {
      still()
      const next = { ...sending, sentText: left, params }
      await this.#store.write(next).catch((error: Error) => {
        this.#needs.orca.log(`没有记下发到哪一步了：${error.message}`)
        throw new TeamError('failed', '没能在这台电脑上记下发到哪一步，看看磁盘是不是满了')
      })
      sending = next
    }
    /** Every step is taken in the name of whoever pressed: once they have left the team, no other is. */
    const ask: Ask = async (name, input) => {
      still()
      return this.#ask(name, input)
    }
    this.#held.add(id)
    try {
      return await whileSending(of, async (files) => {
        this.#replace(sending, false)
        await this.#store.write(sending).catch((error: Error) => {
          this.#needs.orca.log(`没有记下正在发的草稿：${error.message}`)
          throw new Error('没有发：要先在这台电脑上记一笔，没能记下来。看看磁盘是不是满了，再点一次')
        })
        still()
        hasLeft = true
        const ended = await this.#sendNow(() => sending, () => kind.send({ text, sends, files }, { ask, log: (line: string) => this.#needs.orca.log(line), note }))
        if (!isStill()) return ended // it went out, and there is nobody here any more whom that is to be told
        if (ended.state === 'sent') await this.#end(ended)
        else this.#replace(ended)
        return ended
      })
    } catch (error) {
      if (!hasLeft && isStill()) this.#replace(was)
      throw error
    } finally {
      this.#held.delete(id)
    }
  }

  /** @returns what became of it. Whatever is not surely one or the other is `unsure`. `now`: as far as it was written down by then. */
  async #sendNow(now: () => Kept, work: () => Promise<string>): Promise<Kept> {
    const begun = now()
    try {
      return { ...begun, state: 'sent', said: await work() }
    } catch (error) {
      const sending = now()
      const { message: why, left, kind } = error as Trouble
      const isSure = (error instanceof TeamError || error instanceof AskedError) && kind !== 'unsure'
      // What is still to be sent can be something else than what was shown, and so is another version.
      const { sentText = '', ...rest } = isSure ? begun : sending
      const ended = { ...rest, version: sending.version + 1, text: left?.text ?? sentText, params: left?.params ?? rest.params, why }
      return isSure ? { ...ended, state: 'failed' } : { ...ended, state: 'unsure', sentText: ended.text }
    }
  }

  /** They have looked whether it went out, which nobody else can know. Where it went out in steps, that is about the one that nobody heard of: what comes after it still waits, unless they say that nothing more is to go (`isAll`). `where`: what `asks` wanted to know. */
  async settle(id: number, { seal, isSent, where = '', isAll = false }: { seal: string; isSent: boolean; where?: string; isAll?: boolean }): Promise<void> {
    await this.ready
    const draft = this.#ready(id, ['unsure'])
    if (this.#cards.sealOf(draft) !== seal) throw new Error('刚变过，再看一眼再点')
    const { still } = this.#forLogin()
    const kind = kindOf(draft.kind)
    const { sentText, why: _, ...rest } = draft
    const was = { text: sentText ?? rest.text, params: rest.params, files: rest.files.map(({ name, bytes }) => ({ name, bytes })) }
    const asks = isSent && !isAll ? kind.asks?.(was) : null
    if (asks && !where.trim()) throw new Error(asks)
    const left = isSent && isAll ? null : await kind.settled?.(was, isSent, { ask: this.#ask, where: where.trim() }) ?? (isSent ? null : was)
    still()
    if (!this.#isNow(draft) || this.#held.has(id)) throw new Error('刚变过，再看一眼再点')
    if (left === null) return void await this.#end({ ...draft, state: 'sent', said: '他看过了，已经发出去了' })
    const now = { ...rest, version: draft.version + 1, text: left.text ?? '', params: left.params }
    await this.#keep(isSent ? { ...now, state: 'waiting' } : { ...now, state: 'failed', why: '你看过了，没有发出去。还要发就再点一次' })
  }

  async drop(id: number, { seal, why = '' }: { seal: string; why?: string }): Promise<void> {
    await this.ready
    const draft = this.#ready(id)
    if (this.#cards.sealOf(draft) !== seal) throw new Error('AI 刚换了一版，再看一眼再点')
    await this.#end({ ...draft, state: 'dropped', why: sendable(why).trim() || undefined })
  }

  async known(ids: number[]): Promise<void> {
    await this.ready
    this.#note(ids, () => ({ isKnown: true }))
  }

  /** The login has ended: nothing of it stays, and what is still going on finds that it is over (`#forLogin`). */
  async clear(): Promise<void> {
    this.#span++
    const ids = this.#drafts.map(({ id }) => id)
    this.#drafts = []
    this.#puts.clear()
    this.#cards.clear()
    this.#reworded.clear()
    this.#needs.changed()
    await this.ready
    await Promise.all(ids.map((id) => this.#store.delete(id)))
    await dropAll()
  }

  // ----- keeping them -----

  /** In memory at once, and on the disk soon after, for what may be lost. `writes`: false where whoever calls writes it, and waits for that. */
  #replace(draft: Kept, writes = true): void {
    this.#drafts = [draft, ...this.#drafts.filter(({ id }) => id !== draft.id)].toSorted((one, other) => other.at - one.at)
    if (writes) void this.#store.write(draft).catch((error: Error) => this.#needs.orca.log(`记下 AI 写好的草稿失败：${error.message}`))
    this.#needs.changed()
  }

  /** The same for what they are told is kept: it is on the disk once this is done, or they hear that it is not. */
  async #keep(draft: Kept): Promise<void> {
    this.#replace(draft, false)
    await this.#store.write(draft).catch((error: Error) => {
      this.#needs.orca.log(`记下 AI 写好的草稿失败：${error.message}`)
      throw new Error('没有存下来，关掉 Orca 就没了。看看这台电脑的磁盘是不是满了')
    })
  }

  /** `by`: whose agent ended it, and needs not be told. */
  async #end(draft: Kept, by?: By): Promise<void> {
    const { typed: _, typedBefore: __, ...rest } = draft
    const ended = { ...rest, endedAt: Date.now(), origins: draft.origins.map((one) => (by && isSameOrigin(one, by) ? { ...one, isTold: true } : one)) }
    this.#replace(ended)
    this.#cards.forget(draft.id)
    this.#reworded.forget(draft.id)
    void dropFiles(draft)
    this.#tidy()
    this.#needs.ended(ended)
  }

  #tidy(): void {
    const ended = this.#drafts.filter(({ endedAt }) => endedAt !== undefined)
    for (const { id } of ended.filter(({ endedAt }, nth) => nth >= MOST_ENDED || Date.now() - endedAt! > KEPT_FOR)) {
      this.#drafts = this.#drafts.filter((one) => one.id !== id)
      void this.#store.delete(id).catch(() => {})
    }
  }
}

const time = (at: number) => new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })

/**
 * What an agent hears of what it wrote down. `isHere`: it is on this computer; to another one it goes by the team server, and
 * what this person has made of the words is not told there. `isItsOwn`: all of it came from the computer of that agent:
 * of one that was joined with one from elsewhere, why they did not want it can be about the other one.
 */
export function newsOf({ title, state, endedAt, said, text, sentText, why }: Kept, name: string, { isHere, isItsOwn }: { isHere: boolean; isItsOwn: boolean }): string {
  const about = `你放的第 ${name} 号（${title}）`
  if (state === 'dropped') return `${about}，他 ${time(endedAt!)} 说不要了，没有发。${!why ? '没有说原因，不要再放一样的，先问他。' : isHere || isItsOwn ? `他说：“${why}”` : '原因写在他的 Orca 里，没有发到这台电脑上：要接着做就先问他。'}`
  const words = sentText === undefined || sentText === text ? '一个字没改。' : !isHere ? '他改过几个字。' : `他改过，发出去的是：“${sentText.length > 1_500 ? `${sentText.slice(0, 1_500)}…` : sentText}”`
  return `${about}，他 ${time(endedAt!)} 发了：${said}。${words}`
}
