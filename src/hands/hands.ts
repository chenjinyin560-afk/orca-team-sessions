/**
 * What is handed to a session waits here until this person has looked at it and sends it, whichever part of the plugin it
 * is from; and it is remembered which session got what. It is kept in Orca's storage, on this computer alone: it can have
 * the words of colleagues in it, and goes with the login.
 */
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { logged, wentWrong } from '../../host/reports/why.mjs'
import { agentOf, isBotRun } from '../agents'
import { seenOf, type Along, type Changed, type Goes, type Handing, type Hands, type Into, type Place, type Prepare, type Ready, type Seen, type Sent, type Start } from '../hand-to-session'
import { asJson, changing, reading } from '../worker/answers'
import type { Parts } from '../worker/parts'
import { LOST } from '../../host/not-delivered.mjs'
import { Delivery, type Delivered } from './deliver'
import { chosenIn, chosenWith, startIn, type Chosen } from './start'
import { textFor } from './text'

const KEPT = 'hands'
/** Of what is not sent, and of the sessions that got something, so many of the newest. */
const [MOST_READY, MOST_PLACES] = [40, 300]
const INTERRUPTED = 'Orca 在中途关掉了，不知道这句话送到没有。到那个会话里看一眼，没有的话再点一次发送'

/** Of one that may be in its session, it is found out by itself whether it is: so often, and for so long. */
const [LOOK_AGAIN, LASTS] = [5_000, 15 * 60_000]

const LOGGED_OUT = '已经退出团队了，这句话没有送出去'
const NOT_KEPT = 'Orca 没能把这句话存下来，可能磁盘满了。它现在只在框里，关掉 Orca 就没了。腾出地方，再试一次'

type Placed = { place: Place; at: number }
type Kept = { ready: Ready[]; places: Record<string, Placed>; chosen?: Chosen }

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

export class HandToSession implements Hands {
  readonly #parts: Pick<Parts, 'orca' | 'computers'> & { sessions: ConstructorParameters<typeof Delivery>[0]['sessions'] }
  readonly #delivery: Delivery
  readonly #tell: () => void
  readonly #prepares = new Map<string, Prepare>()
  readonly #listeners: ((sent: Sent) => void)[] = []
  #kept: Kept = { ready: [], places: {} }
  /** What was kept from before has been read. */
  readonly #read: Promise<void>
  /** The last writing, once it has ended: whether Orca has what is in the box. Never rejects. */
  #saved: Promise<boolean> = Promise.resolve(true)
  /** Counts the logins that ended: what was begun under one has no say in what is kept under the next. */
  #logins = 0

  /** `tell`: something is different in the box, or another session got something. */
  constructor(needs: ConstructorParameters<typeof Delivery>[0], tell: () => void) {
    const { orca, computers, sessions } = needs
    this.#parts = { orca, computers, sessions }
    this.#delivery = new Delivery(needs)
    this.#tell = tell
    this.#read = this.#readKept().catch((error: Error) => wentWrong(orca.log, '读取没发出去的话失败', error))
  }

  async #readKept(): Promise<void> {
    const kept = await this.#parts.orca.storage.get(KEPT) as Kept | null
    if (!kept || !Array.isArray(kept.ready)) return
    // Of what got there while no panel was open, the session itself tells.
    this.#kept = { ...kept, ready: kept.ready.filter(({ state }) => state !== 'sent').map((one) => (one.state === 'sending' ? { ...one, state: 'unsure', why: INTERRUPTED } : one)) }
    for (const { id, state } of this.#kept.ready) if (state === 'unsure') this.#lookLater(id)
  }

  whatBecame({ id, goes, tried }: Ready): Promise<'in' | 'lost' | null> {
    return tried && goes.to === 'place' ? this.#delivery.whatBecame(goes.place, id, tried).catch(() => null) : Promise.resolve(null)
  }

  #lookLater(id: string): void {
    const now = () => this.#kept.ready.find((one) => one.id === id)
    setTimeout(async () => {
      const ready = now()
      if (ready?.state !== 'unsure' || !ready.tried || ready.goes.to !== 'place' || 'chat' in ready.goes.place) return
      const how = await this.whatBecame(ready)
      if (now() !== ready) return // something was done about it meanwhile
      if (how === 'in') this.#got(this.#put({ ...ready, state: 'sent', why: undefined, tried: undefined }), ready.goes.place)
      else if (how === 'lost') this.#put({ ...ready, state: 'failed', why: LOST.toOwner })
      else if (Date.now() - ready.tried.at < LASTS) this.#lookLater(id)
    }, LOOK_AGAIN).unref()
  }

  prepares(kind: string, prepare: Prepare): void {
    this.#prepares.set(kind, prepare)
  }

  whenSent(listener: (sent: Sent) => void): void {
    this.#listeners.push(listener)
  }

  placeOf(about: string): Place | null {
    return this.#kept.places[about]?.place ?? null
  }

  list(): Ready[] {
    return this.#kept.ready
  }

  places(): Record<string, Place> {
    return Object.fromEntries(Object.entries(this.#kept.places).map(([about, { place }]) => [about, place]))
  }

  async all(): Promise<{ ready: Ready[]; places: Record<string, Place> }> {
    await this.#read
    return { ready: this.list(), places: this.places() }
  }

  async hand(what: Handing, claim?: () => Promise<void>): Promise<Ready> {
    const ready = await this.#take(what)
    return what.send ? this.#send(ready, true, claim) : ready
  }

  /** The same for the panel, which does not wait for as long as it takes to send it: that it is on its way is told at once, and what becomes of it is in the box. */
  async begin(what: Handing): Promise<Ready> {
    const ready = await this.#take(what)
    if (what.send) void this.#send(ready, true) // says at once that it is
    return this.#kept.ready.find(({ id }) => id === ready.id) ?? ready
  }

  async #take({ into = 'same', send, along = [], ...what }: Handing): Promise<Ready> {
    await this.#read
    const login = this.#logins
    const goes = await this.#goesTo(into, what.about, what.project)
    if (login !== this.#logins) throw new Error(LOGGED_OUT)
    // What takes a moment is behind it: this is as it is now. What is sent by itself leaves alone what this person has in
    // the box, and what is on its way, or there, is that: what is said about the same after it is another one.
    const before = send ? undefined : this.#kept.ready.find((one) => one.about === what.about && !isUnderWay(one))
    const unique = along.filter(({ kind, id }, at) => along.findIndex((one) => one.kind === kind && one.id === id) === at).map((one) => ({ ...one, version: versionOf(one) }))
    const ready: Ready = { ...what, id: before?.id ?? newId(), at: Date.now(), along: unique, goes, state: 'ready', ...(before?.isChanged && { words: before.words, isChanged: true }) }
    this.#put(ready)
    if (!send) await this.#requireKept() // whoever hands it over may forget it now
    return ready
  }

  async change(id: string, changed: Changed): Promise<Ready> {
    const changeIt = await this.#changing(id, changed)
    const ready = this.#at(id)
    const now = isUnderWay(ready) ? ready : this.#put(changeIt(ready)) // what was sent meanwhile stays as it is
    await this.#requireKept()
    return now
  }

  async #requireKept(): Promise<void> {
    if (!await this.#saved) throw new Error(NOT_KEPT)
  }

  /** Does what takes a moment. @returns what changes it: whoever looks at it right before that, and keeps or sends right after it what comes of it, has nobody come between */
  async #changing(id: string, { words, along, into, start }: Changed): Promise<(ready: Ready) => Ready> {
    await this.#read
    const { about, project } = this.#at(id)
    const goes: Goes | null = start ? { to: 'new', start } : into ? await this.#goesTo(into, about, project) : null
    const chosen = start && await chosenIn(this.#parts.orca, this.#kept.chosen)
    return (ready) => {
      if (chosen) this.#kept.chosen = chosenWith(chosen, start)
      const isChanged = ready.isChanged || (words !== undefined && words !== ready.words)
      const now: Ready = { ...ready, words: words ?? ready.words, goes: goes ?? ready.goes, ...(isChanged && { isChanged }), along: along ? ready.along.filter((one) => one.stays || along.includes(keyOf(one))) : ready.along }
      const isSame = now.words === ready.words && now.goes === ready.goes && now.along.length === ready.along.length
      return isSame ? now : { ...now, tried: undefined } // it is another message
    }
  }

  /**
   * This person pressed: it is on its way, which can take a minute, as an agent is started for it. What becomes of it is
   * in the box, also that it is there, until the panel has told them. What goes is what they had before them, with the words
   * as they stand there: where it goes, or what goes along, can have been changed meanwhile by whoever handed over more
   * about the same, or in another panel. Then nothing goes, and they get what there is now (`seen`), with their words; so does whoever presses second.
   */
  async send(id: string, { seen, ...changed }: Changed & { seen?: Seen }): Promise<Ready> {
    const changeIt = await this.#changing(id, changed)
    const ready = this.#at(id)
    if (isUnderWay(ready)) return ready
    // In one step it is compared, has the words that came with this press, and is on its way: in the box, another panel can write over them.
    const isSeen = !seen || isDeepStrictEqual(asJson(seenOf(ready)), seen)
    if (isSeen) void this.#send(changeIt(ready), false) // says at once that it is
    else this.#put(changeIt(ready))
    return this.#at(id)
  }

  async drop(id: string): Promise<void> {
    await this.#read
    this.#kept.ready = this.#kept.ready.filter((one) => one.id !== id)
    this.#changed()
  }

  async show(about: string): Promise<void> {
    await this.#read
    const place = this.placeOf(about)
    if (!place) throw new Error('还没有会话接过这件事')
    await this.#delivery.show(place)
  }

  /** With the login, what was not sent goes: others' words can be in it. */
  async clear(): Promise<void> {
    this.#logins++
    this.#kept = { ready: [], places: {}, chosen: this.#kept.chosen }
    this.#changed()
    await this.#saved
  }

  /** `behind`: nobody pressed anything for it just now. What does not get there stays in the box, with why; it is not thrown. */
  async #send(ready: Ready, behind: boolean, claim = async () => {}): Promise<Ready> {
    const { goes, words, title } = ready
    const login = this.#logins
    // What was thrown away meanwhile, or went with the login, does not come back.
    const isStill = () => login === this.#logins && this.#kept.ready.some((one) => one.id === ready.id)
    let { tried } = ready
    const failed = (why: string, state: 'failed' | 'unsure' = 'failed') => {
      const now: Ready = { ...ready, state, why, tried }
      if (isStill()) this.#put(now)
      if (state === 'unsure') this.#lookLater(ready.id)
      return now
    }
    if (!words.trim()) return failed('还没有写字，写一句再发')
    if (goes.to === 'new' && !goes.start.workspace) return failed('先选一个工作区：不知道这件事是哪个项目的')
    this.#put({ ...ready, state: 'sending', why: undefined })
    try {
      const along = await this.#prepared(ready)
      const text = await textFor(words.trim(), along, await this.#delivery.isHere(goes.to === 'new' ? goes.start : goes.place))
      if (!isStill()) return failed(LOGGED_OUT)
      const isThere = await this.whatBecame(ready) === 'in'
      if (!isStill()) return failed(LOGGED_OUT)
      const now = tried ?? { text, at: Date.now() }
      const into = (place: Place): Promise<Delivered> => {
        this.#put({ ...ready, state: 'sending', why: undefined, tried: now }) // also for an Orca that is closed in the middle
        return this.#delivery.into(place, text, behind, ready.id, claim).catch((error: Error & { isUnsure?: boolean; code?: string }) => {
          if (error.isUnsure || error.code === 'lost') tried = now
          throw error
        })
      }
      const done: Delivered = goes.to === 'new' ? await this.#delivery.begin(goes.start, title, text, behind) : isThere ? { place: goes.place, state: 'sent' } : await into(goes.place)
      if (done.state === 'unsure') return failed(done.why ?? INTERRUPTED, 'unsure')
      const sent: Ready = { ...ready, state: 'sent', why: undefined, tried: undefined }
      const others = this.#kept.ready.filter((one) => one.id !== ready.id)
      if (!isStill()) return sent
      this.#kept.ready = behind ? others : [sent, ...others]
      if (done.place) this.#got(sent, done.place)
      else this.#changed()
      if (goes.to === 'new') await this.#remember(goes.start)
      if (done.named) this.#whenNamed(sent, done, () => login === this.#logins)
      return sent
    } catch (error) {
      const { message, isUnsure } = error as Error & { isUnsure?: boolean }
      return failed(message, isUnsure ? 'unsure' : 'failed')
    }
  }

  /** What was begun with is proposed the next time. */
  async #remember(start: Start): Promise<void> {
    this.#kept.chosen = chosenWith(await chosenIn(this.#parts.orca, this.#kept.chosen), start)
    this.#changed()
  }

  #got(ready: Ready, place: Place): void {
    this.#kept.places = Object.fromEntries([[ready.about, { place, at: Date.now() }], ...Object.entries(this.#kept.places).filter(([about]) => about !== ready.about)].slice(0, MOST_PLACES))
    this.#changed()
    for (const listener of this.#listeners) listener({ ready, place })
  }

  /** What was begun just now has no name among the sessions yet: whoever listens hears of it once more when it has, unless the matter is in another session by then. */
  #whenNamed(ready: Ready, { place, named }: Delivered, isSameLogin: () => boolean): void {
    void named!().then((found) => {
      if (!isSameLogin()) return
      const now = this.#kept.places[ready.about]?.place
      if (found && (!now || now === place || !place)) this.#got(ready, found)
      else if (!found) logged(this.#parts.orca.log, `没能找到「${ready.title}」新开的是哪个会话`, { what: '没能找到新开的是哪个会话' })
    }, (error: Error) => wentWrong(this.#parts.orca.log, '没能找到新开的是哪个会话', error))
  }

  async #prepared({ along, goes }: Ready): Promise<Along[]> {
    return Promise.all(along.map(async (one) => {
      const more = await this.#prepares.get(one.kind)?.(one, goes)
      return { ...one, ...more }
    }))
  }

  async #goesTo(into: Into, about: string, project?: string): Promise<Goes> {
    if (typeof into === 'object' && 'place' in into) return { to: 'place', place: into.place }
    if (typeof into === 'object' && 'newIn' in into) return { to: 'new', start: await this.usual(project, into.newIn) }
    if (typeof into === 'object') {
      const { title, hostId, ...session } = into.session
      return { to: 'place', place: { agent: agentOf(session.agent), title, session, hostId } }
    }
    const place = into === 'same' ? this.placeOf(about) : into === 'last' ? await this.#lastUsed() : null
    if (place) return { to: 'place', place }
    return { to: 'new', start: await this.usual(project) }
  }

  async usual(project?: string, workspaceId?: string): Promise<Start> {
    await this.#read
    const { orca, computers } = this.#parts
    return startIn(orca, computers, await chosenIn(orca, this.#kept.chosen), project, workspaceId)
  }

  /** The one that this person used last, of those that Orca can go on with. */
  async #lastUsed(): Promise<Place | null> {
    const { sessions } = await this.#parts.sessions.list()
    const last = sessions.filter((one) => one.workspaceId && !isBotRun(one)).toSorted((one, other) => other.updatedAt - one.updatedAt)[0]
    return last ? { agent: last.agent, title: last.title, session: { workspaceId: last.workspaceId!, agent: last.agent.kind, sessionId: last.id } } : null
  }

  #at(id: string): Ready {
    const ready = this.#kept.ready.find((one) => one.id === id)
    if (!ready) throw new Error('这句话已经发出去了，或者已经不要了')
    return ready
  }

  #put(ready: Ready): Ready {
    this.#kept.ready = [ready, ...this.#kept.ready.filter((one) => one.id !== ready.id)].slice(0, MOST_READY)
    this.#changed()
    return ready
  }

  #changed(): void {
    const [{ storage }, kept] = [this.#parts.orca, asJson(this.#kept)]
    const isEmpty = kept.ready.length === 0 && Object.keys(kept.places).length === 0 && !kept.chosen
    this.#saved = this.#saved.then(() => (isEmpty ? storage.delete(KEPT) : storage.set(KEPT, kept))).then(() => true, (error: Error) => {
      wentWrong(this.#parts.orca.log, '记下没发出去的话失败', error)
      return false
    })
    this.#tell()
  }
}

/** Of all that stands above the box for it, and that is in it. */
const versionOf = ({ version: _, ...one }: Along): string => createHash('sha256').update(JSON.stringify(one)).digest('base64url').slice(0, 12)

/** Nobody sends it once more. */
const isUnderWay = ({ state }: Ready) => state === 'sending' || state === 'sent'

/** What stands above the box by one name: nothing goes along twice. */
export const keyOf = ({ kind, id }: Pick<Along, 'kind' | 'id'>) => `${kind} ${id}`

export function answerHands({ orca, hands }: Pick<Parts, 'orca'> & { hands: HandToSession }): void {
  orca.panels.handle('hands.hand', changing((what) => hands.begin(what)))
  orca.panels.handle('hands.list', reading(() => hands.all()))
  orca.panels.handle('hands.change', changing(({ id, ...changed }) => hands.change(id, changed)))
  orca.panels.handle('hands.send', changing(({ id, ...changed }) => hands.send(id, changed)))
  orca.panels.handle('hands.drop', changing(async ({ id }) => {
    await hands.drop(id)
    return null
  }))
  orca.panels.handle('hands.show', changing(async ({ about }) => {
    await hands.show(about)
    return null
  }))
}
