/**
 * Tells the team server what waits in this person's own sessions, for as long as somebody looks or something waits that
 * was written in the panel, and does with it what the server asks for: who may ask that is the server's to decide. Orca tells of
 * a change to nobody but its own windows, so the queue is read once a second meanwhile. Passwords are taken out here, by
 * the rules of the session, before anything is told.
 */
import { sourceOf } from '../host/agents.mjs'
import { signatureOf, signed } from '../host/message.mjs'
import { ServerError } from '../host/link.mjs'
import { wentWrong } from '../host/reports/why.mjs'
import { markOfWords } from './orca-changes'
import type { OrcaChats } from './orca-chats'
import { NotDoneError, whyReturned, type OrcaCard, type OrcaQueue, type OrcaQueueNow } from './orca-queue'
import { PICTURE, type Person, type Session } from './protocol'
import { NotJoinedError, type Team } from './team'

/** How often a queue is read that is told of; again after so long, when that did not work, and so many times when it is Orca that does not answer: then whoever looks has to ask anew. */
const [EVERY, AFTER_TROUBLE, TRIES] = [1_000, 5_000, 3]
/** What still has to be taken out of a chat that has another session is tried again and again, after so many times this often. Orca holds a message for two minutes. */
const [OFTEN, SELDOM] = [12, 60_000]
/** Whose a message is, the server is asked for so long at most: it is held meanwhile. */
const ASK_WHOSE = 20_000
/** So many times it is tried to have a message stand first, while what stands there changes. */
const MOVES = 3
/** Who is in the team, and which chat has a session, is asked for again after so long. */
const KEPT = 60_000
/** What an answer says when the session is on none of the computers that this Orca reaches, or in none of its chats when that is what is asked for: another Orca of this person's may be asked. */
export class NotHereError extends Error {
  readonly code: string = 'not_here'
}
/** Its computer is reached, and none of the chats of this Orca has the session. */
export class NoChatError extends NotHereError {
  override readonly code = 'no_chat'
}

/** Which session the server means: on which computer, its name in the files there, and what the server calls it. */
export type Which = { hostId: string; sessionId: string; sharedId: string }
/** `whyStuck`: Orca's own name for why it came back (`notStarted` in host/not-delivered.mjs has the words). */
type Told = { id: string; by: string | null; from: 'person' | 'agent' | 'automation'; text: string | null; at: number | null; stuck?: 'returned' | 'failed'; whyStuck?: string; goesIn?: true; cleaned?: true; fixed?: true }
type Gone = { id: string; fate: 'in' | 'withdrawn' | 'missing'; why?: 'cleared' }
/**
 * A queue as the server is told of it. `gone`: what became of those that were in it when it was told of last. `stopped`: which turn
 * its owner stopped, if none has begun since. `outside`: the session goes on outside this chat, as in a terminal: what waits
 * here stays, and nothing new comes here. `cleared`: the chat has another session now, and this is the last that is told of it.
 */
export type Telling = { cards: Told[]; paused: string | null; gone: Gone[]; stopped?: string; outside?: true; cleared?: true }
export type Following = { kind: 'chat'; queue: Telling } | { kind: 'terminal' | 'none' }
/** A message in a queue of Orca's, and in the chat of which session, by its name in the files on its computer. */
export type LeftHere = { id: string; hostId: string; sessionId: string }
/** `mustClaim`: the server wants to be asked right before it is done; one from before does not know that. */
export type Asked = Which & { mustClaim?: boolean; act: string; id?: string; ids?: string[]; before?: string; after?: string; first?: boolean; text?: string; seen?: string; editId?: string; keepsName?: boolean }
export type Done = { done?: string; refused?: string; seen?: string; text?: string; fates?: Record<string, string>; queue?: Telling }

/**
 * `asked`: when Orca said last that this chat has the session, though it names another one in it, or none.
 * `isUntold`: the server may not have heard of `told`, as it began anew or was away. `left`: the last that there is to tell,
 * once the chat has another session: what was taken out then cannot be taken out twice, so it is told in these words until
 * the server has heard them. `outs`: what became of each so far, from when that began until it is known of all.
 */
type Followed = Which & { chatId: string; asked: { has: string | null; at: number } | null; until: number; told: Telling; isUntold: boolean; left: Promise<Telling> | null; outs: Map<string, Gone> | null; failures: number; timer: ReturnType<typeof setTimeout> | null }

/** What this needs to know of the computers that this Orca reaches. */
export type Reach = { reached(): Promise<Set<string>>; ask(hostId: string, method: string, params: object): Promise<{ state: Session['state'] }> }

export class QueueKeeper {
  readonly #team: Pick<Team, 'link' | 'wordsForOthers' | 'status'>
  readonly #reach: Reach
  readonly #chats: Pick<OrcaChats, 'which'>
  readonly #queue: OrcaQueue
  readonly #isOutside: (sessionId: string) => Promise<boolean>
  readonly #log: (line: string) => void
  readonly #followed = new Map<string, Followed>()
  #isAble: boolean | null = null
  #members: { names: Set<string>; at: number } = { names: new Set(), at: 0 }

  /** `isOutside`: whether a session that a chat has is open outside Orca now, as in VS Code. */
  constructor({ team, reach, chats, queue, isOutside, log }: { team: Pick<Team, 'link' | 'wordsForOthers' | 'status'>; reach: Reach; chats: Pick<OrcaChats, 'which'>; queue: OrcaQueue; isOutside: (sessionId: string) => Promise<boolean>; log: (line: string) => void }) {
    this.#team = team
    this.#reach = reach
    this.#chats = chats
    this.#queue = queue
    this.#isOutside = isOutside
    this.#log = log
  }

  /** Reads the queue of a session now, and tells the server of every change for as long as `lasts`. */
  async follow({ lasts, ...which }: Which & { lasts: number }): Promise<Following> {
    const left = this.#knownAs(which)?.left
    if (left) return { kind: 'chat', queue: await left } // the server has not heard it yet, whatever became of the chat since
    const chatId = await this.#chatOf(which)
    if (chatId === null) return { kind: await this.#isOpen(which.hostId, which.sessionId) ? 'terminal' : 'none' }
    if (!await this.#isAbleTo()) return { kind: 'none' }
    const before = this.#followed.get(which.sharedId)
    const queue = await this.#look({ ...which, chatId }, before?.told)
    // This answer can get lost: that the chat has another session is told by itself as well (see `#left`), also when that came up only now.
    if (!queue.cleared && !this.#knownAs(which)?.left) this.#begin({ ...which, chatId }, { asked: before?.asked ?? null, until: Date.now() + lasts, told: queue })
    return { kind: 'chat', queue }
  }

  #begin({ hostId, sessionId, sharedId, chatId }: Which & { chatId: string }, how: Pick<Followed, 'asked' | 'until' | 'told'>): Followed {
    const one: Followed = { hostId, sessionId, sharedId, chatId, ...how, isUntold: false, left: null, outs: null, failures: 0, timer: null }
    this.#stopOne(sharedId)
    this.#followed.set(sharedId, one)
    this.#lookSoon(one, EVERY)
    return one
  }

  /**
   * Does one thing with the queue of a session. What Orca does not do is an answer as well: no other Orca is to be asked.
   * `claim` fails if it should not be done any more, as whoever asked for it may not write there now, or the message is not what
   * it was: it is asked last, with the message as it is then.
   */
  async act(asked: Asked, claim: (card?: Told) => Promise<unknown> = async () => {}): Promise<Done> {
    const chatId = await this.#chatOf(asked)
    if (!chatId && asked.act === 'fates') throw new NoChatError('这个 Orca 的聊天里没有这个会话')
    if (!chatId) return { refused: 'elsewhere' }
    try {
      const done = await this.#carryOut(chatId, asked, claim)
      return done.fates ? done : { ...done, queue: await this.#lookNow({ ...asked, chatId }) }
    } catch (error) {
      if (!(error instanceof NotDoneError) || error.why === 'failed') {
        wentWrong(this.#log, `Orca 没有照做（排队的消息，${asked.act}）`, error)
        throw new Error('主人的 Orca 没有照做', { cause: error })
      }
      return { refused: error.why, queue: await this.#lookNow({ ...asked, chatId }).catch(() => undefined) }
    }
  }

  /**
   * What others had waiting with whoever was removed from the team: these were told that it does not go in, so it is taken out of the queues
   * of this Orca. @returns whether none of it waits here any more: when that is not known, it is to be done once more
   */
  async takeOutLeft(left: LeftHere[]): Promise<boolean> {
    const isOut = ({ id, sessionId }: LeftHere) => this.#chats.which(sourceOf(sessionId).id).then(async (chat) => {
      if (chat) await this.#queue.remove(chat.id, id)
      return true
    }).catch((error: unknown) => error instanceof NotDoneError && ['gone', 'removed'].includes(error.why))
    return (await Promise.all(left.map(isOut))).every(Boolean)
  }

  async #carryOut(chatId: string, { hostId, sessionId, act, id = '', ids = [], before, after, first, text = '', seen = '', editId = '', keepsName, mustClaim }: Asked, claim: (card?: Told) => Promise<unknown>): Promise<Done> {
    const queue = this.#queue
    if (act === 'fates') return { fates: Object.fromEntries(await Promise.all(ids.map(async (one) => [one, await queue.fateOf(chatId, one)]))) }
    // Either wakes the agent of the chat, which would write into the session beside the one outside.
    if ((act === 'now' || act === 'resume') && await this.#isOutside(sessionId)) throw new NotDoneError('outside')
    /** What takes a moment is read before: between this and the change there is nothing. */
    const mayBegin = async (now?: Told) => { if (mustClaim) await claim(now) }
    if (act === 'resume') await this.#requireStill(chatId, sessionId, await queue.read(chatId))
    if (['resume', 'delete', 'renew', 'release'].includes(act)) await mayBegin()
    if (act === 'resume') return queue.resume(chatId).then(() => ({ done: 'resumed' }))
    if (act === 'delete') return queue.remove(chatId, id).then(() => ({ done: 'deleted' }))
    if (act === 'renew' && await queue.holdOn(chatId, id, editId)) return { done: 'held' }
    if (act === 'release') return queue.letGo(chatId, id, editId).then(() => ({ done: 'released' }))
    const now = await queue.read(chatId)
    const { cards } = now
    const card = cards.find(({ messageId }) => messageId === id)
    if (!card) throw new NotDoneError(await queue.fateOf(chatId, id) === 'in' ? 'gone' : 'removed')
    if (act !== 'move') await this.#requireStill(chatId, sessionId, now)
    const isInTeam = await this.#whoIsInTeam(cards)
    await mayBegin(this.#told(hostId, sessionId, card, isInTeam))
    if (act === 'now') {
      if (mustClaim) await this.#requireUnchanged(chatId, card, now)
      return this.#haveGoNow(chatId, card)
    }
    if (act === 'move') {
      const [ahead] = cards
      await queue.move(chatId, id, after ? { afterMessageId: after } : { beforeMessageId: first || !before ? ahead!.messageId : before })
      return { done: 'moved' }
    }
    if (act === 'hold' || act === 'renew') {
      // The words leave this computer now, and need not be those that were told of.
      const { text, isLess } = this.#toldOf({ hostId, sessionId }, card, isInTeam)
      if (text === null || isLess) throw new NotDoneError('cleaned')
      return { done: 'held', seen: await queue.hold(chatId, card, editId), text }
    }
    if (act !== 'edit') throw new Error(`这个版本不认识 ${act}，请更新插件`)
    const name = keepsName ? signedBy(wordsOf(card), isInTeam).name : null
    await queue.change(chatId, id, seen, name ? signed(name, text) : text)
    if (editId) await queue.letGo(chatId, id, editId).catch(() => {}) // it ends by itself within two minutes
    return { done: 'edited' }
  }

  /**
   * Orca takes what is to be done with a queue by the name of the chat alone, and in the same chat its owner can have gone on
   * with another session, as after /clear: what waits there would get into that. So this is looked at once more right before
   * anything goes in or is changed. What happens in the moment after that, nobody can know.
   */
  async #requireStill(chatId: string, sessionId: string, { has }: Pick<OrcaQueueNow, 'has'>): Promise<void> {
    const { id } = sourceOf(sessionId) // as its agent calls it, and Orca
    if (has === id) return
    const chat = await this.#chats.which(id).catch(() => null)
    if (chat?.id !== chatId) throw new NotDoneError('elsewhere')
  }

  /**
   * Orca sends a message by its name alone, whatever that says by then: no request of its for one message goes by the words as
   * well, and the fence that comes with each counts which process runs the chat. The server can take seconds to answer, so
   * it is looked at once more here. What is changed in the moment after that goes in as it is then.
   */
  async #requireUnchanged(chatId: string, { messageId, body }: OrcaCard, before: OrcaQueueNow): Promise<void> {
    const { cards, has } = await this.#queue.read(chatId)
    if (has !== before.has) throw new NotDoneError('elsewhere')
    const now = cards.find((one) => one.messageId === messageId)
    if (now && markOfWords(chatId, now.body) !== markOfWords(chatId, body)) throw new NotDoneError('other_words')
  }

  /**
   * An agent that takes nothing at this moment is not stopped for it: the message is to stand first then, and goes in as soon
   * as it can. What stood first can have gone meanwhile, and something else stands there: so it is looked where it stands
   * before anybody is told that. `waits`: it did not get there, and waits where it was.
   */
  async #haveGoNow(chatId: string, { messageId }: OrcaCard): Promise<Done> {
    const done = await this.#queue.sendNow(chatId, messageId)
    if (done !== 'next') return { done }
    for (let tries = 0; ; tries++) {
      const { cards: [ahead, ...others] } = await this.#queue.read(chatId)
      if (ahead?.messageId === messageId) return { done }
      if (!others.some((one) => one.messageId === messageId)) {
        if (await this.#queue.fateOf(chatId, messageId) !== 'in') throw new NotDoneError('removed')
        return { done: 'in' }
      }
      if (tries === MOVES) return { done: 'waits' }
      await this.#queue.move(chatId, messageId, { beforeMessageId: ahead!.messageId }).catch((error: NotDoneError) => {
        if (error.why !== 'stale') throw error
      })
    }
  }

  /** The server is there again: it may have begun anew, and is told all of it once more. */
  tellAgain(): void {
    for (const one of this.#followed.values()) one.isUntold = true
  }

  /** The login has ended: nothing is told any more. */
  stop(): void {
    for (const sharedId of [...this.#followed.keys()]) this.#stopOne(sharedId)
  }

  #stopOne(sharedId: string): void {
    clearTimeout(this.#followed.get(sharedId)?.timer ?? undefined)
    this.#followed.delete(sharedId)
  }

  // ----- finding it -----

  /** What is followed of a session, if that is where the server means it: on another computer the same one is in another chat, or in none. */
  #knownAs({ hostId, sessionId, sharedId }: Which): Followed | null {
    const known = this.#followed.get(sharedId)
    return known?.sessionId === sessionId && known.hostId === hostId ? known : null
  }

  /** @returns null when no chat of Orca's has the session @throws when that could not be found out: who waits for the owner is not let in for that */
  async #chatOf(which: Which): Promise<string | null> {
    const known = this.#knownAs(which)
    if (known) return known.chatId
    if (!(await this.#reach.reached()).has(which.hostId)) throw new NotHereError('这个会话不在这个 Orca 连得到的电脑上')
    return (await this.#chats.which(sourceOf(which.sessionId).id))?.id ?? null
  }

  /** Whether this Orca has queues that others can be told of, which does not change while it runs. */
  async #isAbleTo(): Promise<boolean> {
    this.#isAble ??= await this.#queue.isThere().catch(() => null)
    return this.#isAble ?? false
  }

  async #isOpen(hostId: string, sessionId: string): Promise<boolean> {
    return this.#reach.ask(hostId, 'session.state', { sessionId }).then(({ state }) => !['closed', 'unknown'].includes(state), () => false)
  }

  // ----- looking, and telling -----

  #lookSoon(one: Followed, wait: number): void {
    one.timer = setTimeout(() => void this.#lookAgain(one), wait)
  }

  async #lookAgain(one: Followed): Promise<void> {
    let wait = EVERY
    try {
      const queue = await (one.left ?? this.#look(one, one.told))
      one.failures = 0
      if (this.#followed.get(one.sharedId) !== one) return
      if (queue.cleared) { // the last that there is to tell, until the server has heard it
        if (await this.#tell(one, queue)) return this.#stopOne(one.sharedId)
        return this.#followed.get(one.sharedId) === one ? this.#lookSoon(one, AFTER_TROUBLE) : undefined
      }
      if ((one.isUntold || !isSame(queue, one.told)) && !await this.#tell(one, queue)) wait = AFTER_TROUBLE
    } catch (error) {
      wait = AFTER_TROUBLE
      one.failures++
      if (one.outs) wait = one.failures > OFTEN ? SELDOM : AFTER_TROUBLE
      else if (this.#followed.get(one.sharedId) === one && one.failures === TRIES) this.#stopOne(one.sharedId)
      if (one.failures <= TRIES) wentWrong(this.#log, `没能读到会话 ${one.sessionId} 的排队`, error)
    }
    if (this.#followed.get(one.sharedId) !== one) return
    if (one.outs || one.until > Date.now() || one.told.cards.some(({ by }) => by)) this.#lookSoon(one, wait)
    else this.#stopOne(one.sharedId)
  }

  /** What the server did not hear of is told again. One that refuses does not have the session any more, or no queues. @returns whether it was heard */
  async #tell(one: Followed, queue: Telling): Promise<boolean> {
    try {
      await this.#team.link.call('PUT', `/api/sessions/${one.sharedId}/queue`, { ...queue, hostId: one.hostId })
      Object.assign(one, { told: queue, isUntold: false })
      return true
    } catch (error) {
      if (isNo(error) && this.#followed.get(one.sharedId) === one) this.#stopOne(one.sharedId)
      wentWrong(this.#log, `没能报上会话 ${one.sessionId} 的排队`, error)
      return false
    }
  }

  /** What it is right after something was done with it, for the answer. That can get lost, so it is told once more by itself. */
  #lookNow(which: Which & { chatId: string }): Promise<Telling> {
    return this.#look(which, this.#followed.get(which.sharedId)?.told)
  }

  /** @param before what was told of it last; also with nothing told yet it is looked whose queue this is */
  async #look(which: Which & { chatId: string }, before: Telling = NOTHING_YET): Promise<Telling> {
    const { hostId, sessionId, chatId } = which
    const now = await this.#queue.read(chatId)
    const { cards, paused } = now
    if (!await this.#hasStill(which, now, before)) return this.#left(which, cards, before)
    const there = new Set(cards.map(({ messageId }) => messageId))
    const gone = await Promise.all(before.cards.filter(({ id }) => !there.has(id)).map(async ({ id }): Promise<Gone> => {
      const fate = await this.#queue.fateOf(chatId, id).catch(() => 'missing' as const)
      return { id, fate: fate === 'waits' ? 'missing' : fate }
    }))
    const isInTeam = await this.#whoIsInTeam(cards)
    const told = cards.map((card) => this.#told(hostId, sessionId, card, isInTeam))
    // Whoever goes on with it outside Orca, as in a terminal, has not stopped: the chat only does not know of that.
    if (await this.#isOutside(sessionId).catch(() => false)) return { cards: told, paused: null, gone, outside: true }
    return { cards: told, paused, gone, ...(now.stopped && { stopped: now.stopped }) }
  }

  /**
   * Whether the chat has this session still: after /clear it goes on with another one, which nobody shared. Orca names the
   * session with the queue. Where it names none, or a later one of the same conversation, its command is asked, which takes
   * longer: when something new waits, when a pause is gone, and else once a minute.
   */
  async #hasStill({ sessionId, sharedId, chatId }: Which & { chatId: string }, { has, cards, paused }: OrcaQueueNow, before: Telling): Promise<boolean> {
    const { id } = sourceOf(sessionId) // as its agent calls it, and Orca
    if (has === id) return true
    const known = this.#followed.get(sharedId)
    const isNews = (before.paused !== null && paused === null) || cards.some(({ messageId }) => !before.cards.some(({ id }) => id === messageId))
    if (known?.asked && known.asked.has === has && !isNews && Date.now() - known.asked.at < KEPT) return true
    // That it cannot be said is no reason to take out what waits: then nothing is told this time.
    if ((await this.#chats.which(id))?.id !== chatId) return false
    if (known) known.asked = { has, at: Date.now() }
    return true
  }

  /**
   * What waits in a chat that has another session by now, for the last time. What was written in the panel, by colleagues or
   * by the owner themselves, was for the session before: Orca holds it until its owner says something in the new one, and
   * would put it in there. It is taken out once, however many look at that moment, and whoever wrote it has their words back.
   * What the owner typed in the chat stays, as it does in Orca. From then on it is told by itself until the server has heard
   * it, also of a session that nobody followed. Fails while it is not known of all of them; then it is tried again.
   */
  #left(which: Which & { chatId: string }, cards: OrcaCard[], before: Telling): Promise<Telling> {
    const one = this.#knownAs(which) ?? this.#begin(which, { asked: null, until: 0, told: before })
    const outs = one.outs ??= new Map()
    one.left ??= this.#takeOut({ ...one, outs }, cards, before).catch((error) => {
      one.left = null
      throw error
    })
    return one.left
  }

  async #takeOut({ outs, ...one }: Followed & { outs: Map<string, Gone> }, cards: OrcaCard[], before: Telling): Promise<Telling> {
    const isNew = ({ messageId }: OrcaCard) => !before.cards.some(({ id }) => id === messageId) && !outs.has(messageId)
    const takeOut = (id: string, isFromPanel: boolean) => this.#takeOutOne({ ...one, outs }, id, isFromPanel ? cards.find(({ messageId }) => messageId === id) : undefined)
    // What came since it was told of last can be for the new session: the server knows what it has brought there itself.
    const brought = this.#broughtOf(one, cards.filter(isNew)).then((ids) => Promise.all(ids.map((id) => takeOut(id, true))))
    // A name that is told of is one of the team's. None of these waits for another one: each could go into the new session meanwhile.
    const tried = await Promise.allSettled([brought, ...before.cards.map(({ id, by }) => takeOut(id, by !== null))])
    for (const how of tried) if (how.status === 'rejected') throw how.reason
    return { cards: [], paused: null, gone: [...outs.values()], cleared: true }
  }

  /** @param card as it stands there, if it is from the panel. As long as it is not surely out, it is held, and this fails, to be tried again */
  async #takeOutOne({ chatId, outs }: Followed & { outs: Map<string, Gone> }, id: string, card?: OrcaCard): Promise<void> {
    if (outs.has(id)) return
    const isOut = card !== undefined && await this.#queue.remove(chatId, id).then(() => true, () => false)
    if (isOut) return void outs.set(id, { id, fate: 'withdrawn', why: 'cleared' })
    const fate = await this.#queue.fateOf(chatId, id).catch(() => (card ? 'waits' as const : 'missing' as const))
    if (card && fate === 'waits') {
      await this.#keepOut(chatId, card).catch(() => {})
      throw new Error(`排着的 ${id} 还没有撤下来`)
    }
    outs.set(id, { id, fate: fate === 'waits' ? 'missing' : fate, ...(card && fate === 'withdrawn' && { why: 'cleared' as const }) })
  }

  /**
   * A message does not go in for two minutes from now, as when somebody is changing it. In Orca, one name holds one message,
   * and to ask for the same hold again does not make it last longer.
   */
  async #keepOut(chatId: string, card: OrcaCard): Promise<void> {
    await this.#queue.hold(chatId, card, heldAs(card))
    await this.#queue.holdOn(chatId, card.messageId, heldAs(card))
  }

  /**
   * Which of these the team has brought there. They are kept from going into the new session first of all, and as long as the
   * server cannot say it: each try holds them anew. Only what has a name in front can be the team's: whatever else waits
   * there, its owner typed, and nothing holds it up.
   */
  async #broughtOf({ sharedId, chatId }: Pick<Followed, 'sharedId' | 'chatId'>, cards: OrcaCard[]): Promise<string[]> {
    const maybe = cards.filter((card) => signatureOf(wordsOf(card)) !== null)
    if (maybe.length === 0) return []
    await Promise.all(maybe.map((card) => this.#keepOut(chatId, card).catch(() => {})))
    const ids = maybe.map(({ messageId }) => messageId)
    const brought: string[] = await this.#team.link.call('POST', `/api/sessions/${sharedId}/queue/brought`, { ids }, { timeout: ASK_WHOSE }).then((said: { ids: string[] }) => said.ids, (error: unknown) => {
      if (isUnknownThere(error)) return [] // it does not have the session any more, or is one from before
      throw error
    })
    const others = maybe.filter(({ messageId }) => !brought.includes(messageId))
    await Promise.all(others.map((card) => this.#queue.letGo(chatId, card.messageId, heldAs(card)).catch(() => {})))
    return brought
  }

  /** Whether a name in front of a message is somebody's: whatever else stands there like one, its owner typed. */
  async #whoIsInTeam(cards: OrcaCard[]): Promise<(name: string) => boolean> {
    if (cards.length > 0 && Date.now() - this.#members.at > KEPT) {
      const people = await this.#team.link.call('GET', '/api/users') as Person[]
      this.#members = { names: new Set(people.map(({ name }) => name)), at: Date.now() }
    }
    return (name) => this.#members.names.has(name)
  }

  /**
   * What is told of the words of a message: the folders of this computer are taken out of all of it first, and only then it is looked whose name stands in front,
   * as anything can stand there. null where the rules of that computer are not known here: what was brought there through the
   * team, the server knows by itself.
   */
  #toldOf({ hostId, sessionId }: Pick<Which, 'hostId' | 'sessionId'>, card: OrcaCard, isInTeam: (name: string) => boolean): { name: string | null; text: string | null; isLess: boolean } {
    const all = wordsOf(card)
    const forOthers = this.#team.wordsForOthers(hostId, sessionId, all)
    const { name, words } = signedBy(forOthers ?? all, isInTeam)
    return { name, text: forOthers === null ? null : words, isLess: forOthers !== null && forOthers !== all }
  }

  #told(hostId: string, sessionId: string, card: OrcaCard, isInTeam: (name: string) => boolean): Told {
    const { messageId: id, state, paused, steers, body } = card
    const from = body.from ? 'agent' : body.origin === 'automation-run' ? 'automation' : 'person'
    const { name, text, isLess } = this.#toldOf({ hostId, sessionId }, card, isInTeam)
    return {
      id, by: from === 'person' ? name : null, from, text, at: Number(/^\d{13}(?=-)/.exec(id)?.[0]) || null,
      ...((state === 'returned' || paused) && { stuck: state === 'returned' ? 'returned' as const : 'failed' as const }), ...(whyReturned(card) && { whyStuck: whyReturned(card) }), ...(steers && { goesIn: true as const }),
      ...(isLess && { cleaned: true as const }), ...((body.command !== undefined || body.blocks.some(({ type }) => type !== 'text')) && { fixed: true as const })
    }
  }
}

/** The server has heard it, and does not want it: asking again changes nothing. */
const isNo = (error: unknown): boolean => error instanceof NotJoinedError || (error instanceof ServerError && error.status >= 400 && error.status < 500)
/** It knows nothing of the session, or not what it is asked. That it does not answer for another reason, says nothing of that. */
const isUnknownThere = (error: unknown): boolean => error instanceof NotJoinedError || (error instanceof ServerError && ['not_found', 'no_route'].includes(error.code))
/** Under what name this plugin holds a message in Orca's queue. */
const heldAs = ({ messageId }: OrcaCard) => `left-${messageId}`
const NOTHING_YET: Telling = { cards: [], paused: null, gone: [] }
/** Whose name stands in front of a message, if it is somebody's in the team, and what follows; anything else in such brackets is a part of the words. */
function signedBy(all: string, isInTeam: (name: string) => boolean): { name: string | null; words: string } {
  const signature = signatureOf(all)
  return signature && isInTeam(signature.name) ? signature : { name: null, words: all }
}
/** All that a message says, with a word in the place of each picture. */
const wordsOf = ({ body }: OrcaCard): string => body.blocks.map(({ type, text = '' }) => (type === 'text' ? text : PICTURE)).join('\n')
const isSame = (one: Telling, other: Telling) => one.gone.length === 0 && JSON.stringify([one.cards, one.paused, one.stopped, one.outside]) === JSON.stringify([other.cards, other.paused, other.stopped, other.outside])
