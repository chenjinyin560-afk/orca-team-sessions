/**
 * 订阅 of an iteration, at this person's Orca. Who is told of an iteration, the team server knows and does: a group and an
 * address it tells by itself. One of this person's sessions only their own Orca can reach, so the server leaves that to
 * it, and does not hear which session it is. It has a name for that (`place`), another one each time that a session is
 * chosen: somebody with two computers may choose anew on the second, and then the first brings nothing into its own.
 *
 * What happens to the defects that are about this person goes into that session by itself, one defect after the other, and
 * only while its agent rests. By what they chose, the agent only says what it is (`tell`), or begins to repair it (`fix`).
 */
import { randomUUID } from 'node:crypto'
import { logged, wentWrong } from '../../../host/reports/why.mjs'
import type { Ready } from '../../hand-to-session'
import { agentOf, sourceIdOf, sourceOf } from '../../agents'
import { ITERATION, linkTo } from './links'
import type { HandOver } from './hand-over'
import type { FeishuProject, Given } from './project'
import type { Change, Following, HookTried, InIteration, NotIn, OwnPlace, SessionMode, Sub, SubEdit, SubKind, Told } from './protocol'

/** Which session goes with each of them, on this computer; also of one that is off, as it is the same one when it is turned on again. */
const KEPT = 'feishu.project.places'
type Kept = OwnPlace & { name: string; place: string; space?: string; iteration?: string }
type Places = Record<string, Kept>
/** The sessions that are told of an iteration from this computer, by what the team server would call them. */
export const toldHere = async ({ storage }: Pick<Given['orca'], 'storage'>): Promise<string[]> => Object.values((await storage.get(KEPT) ?? {}) as Places).map(({ agent, sessionId }) => sourceIdOf(agentOf(agent), sessionId))
/** By this the panels hear that another session is told of an iteration, see `tell`. */
export const FOLLOWING = { page: 'feishu.project', about: 'following' }
/** One of them goes by another name now, as its chat was rewound: from here on that one is told. @returns whether it was told of any */
export async function tellsAlong({ storage }: Pick<Given['orca'], 'storage'>, before: string, now: string): Promise<boolean> {
  const places = (await storage.get(KEPT) ?? {}) as Places
  const [{ agent, id: was }, { id: sessionId }] = [sourceOf(before), sourceOf(now)]
  const those = Object.entries(places).filter(([, one]) => one.agent === agent.kind && one.sessionId === was)
  if (those.length > 0) await storage.set(KEPT, { ...places, ...Object.fromEntries(those.map(([id, one]) => [id, { ...one, sessionId }])) })
  return those.length > 0
}
/** Until the server has said that it took it, it goes by what the server is to call it: when the answer is lost, it is known by that. */
const asChosen = (place: string) => `chosen ${place}`
/** Which session the server means; null for one of another computer. */
const keptOf = (places: Places, subId: string, place: string | undefined): Kept | null => (!place ? null : places[subId]?.place === place ? places[subId] : places[asChosen(place)] ?? null)
type Which = { subId: string; changeId: string }
/**
 * What went into a session by itself, written down before it goes. `isIn`: it got there, and the team server has not heard
 * that yet. Until then nobody knows, as when Orca was closed in the middle: it is this person's to look, and never goes by
 * itself a second time.
 */
const WENT = 'feishu.project.went'
type Went = Record<string, Which & { at: number; isIn: boolean }>
/** Longer than the team server tells of anything. */
const WENT_KEPT = 4 * 24 * 3_600_000
const nameOf = ({ subId, changeId }: Which) => `${subId} ${changeId}`

/** While something waits for the agent to rest, it is looked at this often; and right after something went in, its computer may not have noticed yet that it is at work. */
const [LOOK_AGAIN, SETTLES] = [10_000, 5_000]
/** For so long it is looked for one that may be in its session. */
const MAYBE_LASTS = 15 * 60_000
/** What surely did not get in is tried again by itself, later each time. */
const MINUTE = 60_000
const AGAIN_AFTER = [2 * MINUTE, 10 * MINUTE, 30 * MINUTE, 120 * MINUTE]

/** As the server says it: `session` is this computer's to add. One of before gives those of colleagues as well (`isMine`). */
type FromServer = Omit<Told, 'subs'> & { subs: (Sub & { isMine: boolean; place?: string })[] }
/** Something for one of this person's sessions that did not get there yet. `place`: what the server calls the session; the two are of one moment, and belong together. */
type News = { change: Change; subId: string; space: string; iteration: string; mode: SessionMode; place: string }
type Waiting = News & { session: OwnPlace | null; isUnsure: boolean }
type Mine = { following: string[]; news: News[] }
const NOTHING: Mine = { following: [], news: [] }

export class Subs {
  readonly #given: Given
  readonly #project: FeishuProject
  readonly #handOver: HandOver
  /** What did not get into its session, by subscription and defect: why, how often it was tried, and when it is tried again. */
  readonly #failed = new Map<string, { why: string; tries: number; nextAt: number }>()
  /** What may be in its session, for as long as this Orca runs: it is found out by itself whether it is. */
  readonly #maybe = new Map<string, { ready: Ready; which: Which[]; since: number }>()
  /** When something went in last, by subscription. */
  readonly #wentAt = new Map<string, number>()
  #timer: ReturnType<typeof setTimeout> | null = null
  #noting: Promise<void> = Promise.resolve()
  #doing: Promise<void> = Promise.resolve()
  #isAsked = false

  constructor(given: Given, project: FeishuProject, handOver: HandOver) {
    this.#given = given
    this.#project = project
    this.#handOver = handOver
  }

  #call(method: string, path: string, body?: object) {
    return this.#given.team.link.call(method, `/api/feishu/project/${path}`, body)
  }

  async #places(): Promise<Places> {
    return (await this.#given.orca.storage.get(KEPT) ?? {}) as Places
  }

  // ----- who is told -----

  async told({ space, iteration }: InIteration): Promise<Told> {
    return this.#withPlaces(await this.#call('GET', `told?iteration=${iteration}&space=${encodeURIComponent(space)}`))
  }

  async #withPlaces(told: FromServer): Promise<Told> {
    const own = told.subs.filter(({ isMine }) => isMine)
    const [places, news] = await Promise.all([this.#places(), own.some(({ kind }) => kind === 'session') ? this.#news().catch(() => []) : []])
    return {
      ...told, subs: own.map(({ place, isMine: _, ...sub }): Sub => {
        if (sub.kind !== 'session') return sub
        const notIn = this.#notIn(news.filter(({ subId }) => subId === sub.id))
        // A server of before has other words for it; none of them lets an agent begin.
        const session = keptOf(places, sub.id, place)
        return { ...sub, mode: sub.mode === 'fix' ? 'fix' : 'tell', ...(session && { session }), ...(notIn.length > 0 && { notIn }) }
      })
    }
  }

  /** What this person may have to look at: what may be in there, and what did not get in. What only waits for its turn is not said. */
  #notIn(news: Waiting[]): NotIn[] {
    return [...Map.groupBy(news, ({ change }) => change.number)].flatMap(([number, those]) => {
      const failed = this.#failed.get(`${those[0].subId} ${number}`)
      const isUnsure = those.some((one) => one.isUnsure)
      return isUnsure || failed ? [{ number, title: those[0].change.title, isUnsure, why: isUnsure ? '' : failed!.why }] : []
    })
  }

  async setSub({ space, iteration, name, id, kind, edit: { session, ...edit } }: InIteration & { name: string; id: string | null; kind: SubKind; edit: SubEdit }): Promise<Told> {
    const { chosen, others } = await this.#project.spaces()
    const simple = [...chosen, ...others].find(({ key }) => key === space)?.simple ?? space
    const place = session && randomUUID()
    const kept = session && place ? { as: asChosen(place), one: { ...session, name, place, space, iteration } } : null
    if (kept) await this.#given.orca.storage.set(KEPT, { ...await this.#places(), [kept.as]: kept.one })
    const { subId, told }: { subId: string; told: FromServer } = await this.#call('POST', 'subs', { space, iteration, name, link: linkTo(simple, ITERATION, iteration), id, kind, edit: { ...edit, ...(place && { place }) } })
    if (kept) {
      const { [kept.as]: _, ...places } = await this.#places()
      await this.#given.orca.storage.set(KEPT, { ...places, [subId]: kept.one })
    }
    // What did not get into the one before may well get into this one.
    for (const key of [...this.#failed.keys()]) if (key.startsWith(`${subId} `)) this.#failed.delete(key)
    if (session || edit.on !== undefined) this.#given.tell('following')
    void this.heard()
    return this.#withPlaces(told)
  }

  async addHook(asked: InIteration & { name: string; address: string; key?: string; allow?: boolean }): Promise<HookTried> {
    const { chosen, others } = await this.#project.spaces()
    const simple = [...chosen, ...others].find(({ key }) => key === asked.space)?.simple ?? asked.space
    return this.#call('POST', 'hooks', { ...asked, link: linkTo(simple, ITERATION, asked.iteration) })
  }

  trySub = (id: string): Promise<unknown> => this.#call('POST', `subs/${id}/try`)
  sendAgain = (id: string): Promise<unknown> => this.#call('POST', `subs/${id}/again`)
  /** By which whoever gets what is sent to an address can tell that it is from us; null of a group of Feishu's. */
  signKey = (id: string): Promise<string | null> => this.#call('GET', `subs/${id}/key`).then(({ key }: { key: string | null }) => key)
  lastSent = (id: string): Promise<{ at: number; text: string } | null> => this.#call('GET', `subs/${id}/last`).then(({ last }: { last: { at: number; text: string } | null }) => last)

  /** The sessions that could be told of an iteration, the last used first. `follows`: the iteration that one is told of already. */
  async sessions(): Promise<(OwnPlace & { follows?: string })[]> {
    const [places, all, { following }] = await Promise.all([this.#places(), this.#handOver.places(), this.mine().catch(() => NOTHING)])
    // Of one that was told of an iteration which is over, or is told of nothing now, there is nothing to say.
    const followed = Object.entries(places).flatMap(([id, one]) => (following.includes(id) ? [one] : []))
    return all.map((place) => {
      const held = followed.find(({ sessionId, agent }) => sessionId === place.sessionId && agent === place.agent)
      return { ...place, ...(held && { follows: held.name }) }
    })
  }

  /** Which of this person's sessions follows which iteration, for wherever those sessions are listed. */
  async following(): Promise<Following[]> {
    const [places, { following }] = await Promise.all([this.#places(), this.mine()])
    return following.flatMap((id) => (places[id] ? [{ sourceId: sourceIdOf(agentOf(places[id].agent), places[id].sessionId), hostId: places[id].hostId, space: places[id].space ?? '', iteration: places[id].iteration ?? '', name: places[id].name }] : []))
  }

  /** Takes one away that is off. */
  async removeSub(id: string): Promise<Told> {
    const told: FromServer = await this.#call('POST', `subs/${id}/remove`)
    const { [id]: _, ...places } = await this.#places()
    await this.#given.orca.storage.set(KEPT, places)
    this.#given.tell('following')
    return this.#withPlaces(told)
  }

  // ----- into the session -----

  /** What the server has for this person's sessions; nothing where it is not reached. */
  async mine(): Promise<Mine> {
    const { status } = this.#given.team
    return status.me && status.blocks?.includes('feishu') ? this.#call('GET', 'mine') : NOTHING
  }

  async #news(): Promise<Waiting[]> {
    const [{ news }, places, went] = await Promise.all([this.mine(), this.#places(), this.#went()])
    return news.flatMap((one) => {
      const before = went[nameOf({ subId: one.subId, changeId: one.change.id })]
      if (before?.isIn) return []
      return [{ ...one, session: keptOf(places, one.subId, one.place), isUnsure: before !== undefined }]
    })
  }

  async #went(): Promise<Went> {
    return (await this.#given.orca.storage.get(WENT) ?? {}) as Went
  }

  /** `isIn`: null when there is nothing to know about it any more. One after the other, as all of them are kept together. */
  #note(which: Which[], isIn: boolean | null): Promise<void> {
    const noted = this.#noting.then(async () => {
      const names = which.map(nameOf)
      const left = Object.fromEntries(Object.entries(await this.#went()).filter(([name, { at }]) => !names.includes(name) && Date.now() - at < WENT_KEPT))
      await this.#given.orca.storage.set(WENT, isIn === null ? left : { ...left, ...Object.fromEntries(which.map((one) => [nameOf(one), { subId: one.subId, changeId: one.changeId, at: Date.now(), isIn }])) })
    })
    this.#noting = noted.catch(() => {})
    return noted
  }

  /** Tells the team server what is in its session: until it has heard that, it tells of it again. */
  async #sayDone(): Promise<void> {
    for (const { subId, changeId, isIn } of Object.values(await this.#went())) {
      if (!isIn) continue
      // What is not there any more, or was somebody else's, need not be told.
      await this.#call('POST', 'taken', { subId, changeId }).catch((error: Error & { status?: number }) => { if (error.status !== 403 && error.status !== 404) throw error })
      await this.#note([{ subId, changeId }], null)
    }
  }

  /** Something new may be there, or the agent of a session may rest by now. One look after the other. */
  heard(): Promise<void> {
    if (this.#isAsked) return this.#doing
    this.#isAsked = true
    this.#doing = this.#doing.then(() => {
      this.#isAsked = false
      return this.#look()
    }).catch((error: Error) => wentWrong(this.#given.orca.log, '没有处理迭代的变化', error))
    return this.#doing
  }

  stop(): void {
    if (this.#timer) clearTimeout(this.#timer)
  }

  #lookLater(): void {
    this.stop()
    this.#timer = setTimeout(() => void this.heard(), LOOK_AGAIN)
    this.#timer.unref()
  }

  /** One of which nobody knew whether it got in: it is there after all, or surely is not, and goes in like any other then. */
  async #settle(key: string): Promise<void> {
    const one = this.#maybe.get(key)
    if (!one) return
    const { ready, which, since } = one
    const how = await this.#given.hands.whatBecame(ready)
    if (how) await this.#note(which, how === 'in' ? true : null)
    if (how || Date.now() - since > MAYBE_LASTS) this.#maybe.delete(key)
  }

  async #look(): Promise<void> {
    for (const key of [...this.#maybe.keys()]) await this.#settle(key)
    await this.#sayDone()
    const news = await this.#news()
    let isLeft = this.#maybe.size > 0
    for (const those of Map.groupBy(news, ({ subId }) => subId).values()) {
      // One that was chosen on another computer, the Orca there brings it into; and what may be in there already is this person's to look at.
      const own = those.filter(({ session, isUnsure }) => session !== null && !isUnsure)
      for (const [number, ofOne] of Map.groupBy(own, ({ change }) => change.number)) {
        const [{ subId, session }] = ofOne
        const failed = this.#failed.get(`${subId} ${number}`)
        if (failed && Date.now() < failed.nextAt) {
          isLeft = true
          continue
        }
        if (await this.#isBusy(subId, session!)) {
          isLeft = true
          break
        }
        if (!await this.#bring(ofOne as (Waiting & { session: OwnPlace })[])) isLeft = true
      }
    }
    if (news.length > 0) this.#given.tell('news')
    if (isLeft) this.#lookLater()
  }

  /** Its agent is at work, or waits for its owner: what comes now would get into the middle of that. One that is closed is opened for it. */
  async #isBusy(subId: string, { agent, sessionId, hostId }: OwnPlace): Promise<boolean> {
    if (Date.now() - (this.#wentAt.get(subId) ?? 0) < SETTLES) return true
    const { team } = this.#given
    const isHere = !hostId || hostId === team.hostId
    const { state } = await team.askOwn({ hostId: isHere ? null : hostId, sourceId: sourceIdOf(agentOf(agent), sessionId) }, 'session.state').catch(() => ({ state: 'unknown' })) as { state: string }
    return ['working', 'waiting', 'starting'].includes(state)
  }

  /**
   * All that happened to one defect goes in together. The server gives each change to one Orca alone, so that it is not
   * there twice, and for a while: when this one is closed in the middle, this person hears that it may be in there.
   * @returns whether there is nothing left to do about it
   */
  async #bring(those: (Waiting & { session: OwnPlace })[]): Promise<boolean> {
    const [{ subId, space, session, place, mode, change: { number } }] = those
    const which = (some: { change: Change }[]) => some.map(({ change }): Which => ({ subId, changeId: change.id }))
    const take = (changeId: string, how: string) => this.#call('POST', 'taken', { subId, changeId, place, mode, how })
    const begun: typeof those = []
    let ready: Ready | null = null
    let isStill = true
    try {
      for (const one of those) if ((await take(one.change.id, 'begins') as { isFirst: boolean }).isFirst) begun.push(one)
      if (begun.length === 0) return false // another session was chosen just now, or another Orca of theirs has it: the next look goes by that
      // Only now, and of these alone: what another Orca of theirs has brought in meanwhile is said there.
      const handing = await this.#handOver.handing({ space, number }, { happened: begun.map(({ change }) => change), into: session, mode })
      await this.#note(which(begun), false)
      ready = await this.#given.hands.hand({ ...handing, send: true }, async () => {
        isStill = (await take(begun[0].change.id, 'still') as { isStill: boolean }).isStill
        if (!isStill) throw new Error('刚换了会话，或者关掉了，这一条没有送进去')
      })
      if (ready.state === 'sent') {
        this.#wentAt.set(subId, Date.now())
        this.#failed.delete(`${subId} ${number}`)
        // That it cannot be written down, or the server does not hear of it now, takes nothing out of the session again.
        await this.#note(which(begun), true).then(() => this.#sayDone()).catch((error: Error) => logged(this.#given.orca.log, `没有记下 ${number} 送进会话了：${error.message}`, { what: '没有记下一张单子送进会话了', error }))
        return true
      }
    } catch (error) {
      ready = { state: 'failed', why: (error as Error).message } as Ready
    }
    if (ready.id) await this.#given.hands.drop(ready.id)
    logged(this.#given.orca.log, `${number} 没有送进会话：${ready.why ?? ''}`, { what: `一张单子的变化没有送进会话：${ready.why ?? ''}`, code: ready.state === 'unsure' ? 'say.unsure' : 'say.failed', level: 'error' })
    // Where nobody knows whether it is in there, that stays written down.
    if (ready.state === 'unsure') this.#maybe.set(`${subId} ${number}`, { ready, which: which(begun), since: Date.now() })
    else {
      await this.#note(which(begun), null)
      const { tries } = this.#failed.get(`${subId} ${number}`) ?? { tries: 0 }
      if (isStill) this.#failed.set(`${subId} ${number}`, { why: ready.why ?? '', tries: tries + 1, nextAt: Date.now() + AGAIN_AFTER[Math.min(tries, AGAIN_AFTER.length - 1)] })
    }
    for (const { change } of begun) await take(change.id, 'back')
    return false // it is tried again, or looked for there
  }

  /** This person has looked: what may be in there, or did not get in, goes there now; or it is let go. */
  async settle({ subId, number, again }: { subId: string; number: string; again: boolean }): Promise<void> {
    const key = `${subId} ${number}`
    if (again && this.#maybe.has(key)) await this.#settle(key)
    this.#maybe.delete(key)
    const those = (await this.#news()).filter((one) => one.subId === subId && one.change.number === number)
    if (!again) for (const { change } of those) await this.#call('POST', 'taken', { subId, changeId: change.id })
    await this.#note(those.map(({ change }) => ({ subId, changeId: change.id })), null)
    this.#failed.delete(`${subId} ${number}`)
    this.#given.tell('news')
    if (again) void this.heard()
  }
}
