/**
 * 有变化时，告诉谁, at this person's Orca. Who is told of an iteration, the team server knows and does: a group and an
 * address it tells by itself. One of this person's sessions only their own Orca can reach, so the server leaves that to
 * it, and does not hear which session it is. It has a name for that (`place`), another one each time that a session is
 * chosen: somebody with two computers may choose anew on the second, and then the first brings nothing into its own.
 */
import { randomUUID } from 'node:crypto'
import { quotable } from '../../../host/quotable.mjs'
import type { Handing, Ready } from '../../hand-to-session'
import { ITERATION, linkTo } from './links'
import { intoPlace, type HandOver } from './hand-over'
import type { FeishuProject, Given } from './project'
import type { Change, HookTried, InIteration, News, OwnPlace, Sub, SubEdit, SubKind, Told, Todo } from './protocol'

/** Which session goes with each of them, on this computer; also of one that is off, as it is the same one when it is turned on again. */
const KEPT = 'feishu.project.places'
type Places = Record<string, OwnPlace & { name: string; place: string }>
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

/** As the server says it: `session` is this computer's to add. */
type FromServer = Omit<Told, 'subs'> & { subs: (Sub & { place?: string })[] }
type Mine = { following: string[]; news: (Omit<News, 'session' | 'isUnsure'> & { place: string })[] } & Pick<Todo, 'asked' | 'closed' | 'failed'>
const NOTHING: Mine = { following: [], news: [], asked: [], closed: [], failed: [] }

const DID: Record<Change['what'], (change: Change) => string> = {
  reopen: () => '退回了', new: () => '指派了', state: ({ to }) => `改成了 ${to}`, comment: () => '评论了', note: () => '改了备注', made: () => '新建了'
}
/** One change in a few words: 小周 退回了 …0001 标题. */
const inWords = (change: Change) => `${change.by?.name ?? '飞书'} ${DID[change.what](change)}：${change.title}`

export class Subs {
  readonly #given: Given
  readonly #project: FeishuProject
  readonly #handOver: HandOver
  /** What was shown already, or went into a session and did not get there: neither is done again by itself. */
  readonly #seen = new Set<string>()
  #isFirst = true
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

  async told({ space, iteration }: InIteration): Promise<Told> {
    return this.#withPlaces(await this.#call('GET', `told?iteration=${iteration}&space=${encodeURIComponent(space)}`))
  }

  async #withPlaces(told: FromServer): Promise<Told> {
    const places = await this.#places()
    return { ...told, subs: told.subs.map(({ place, ...sub }): Sub => (place && places[sub.id]?.place === place ? { ...sub, session: places[sub.id] } : sub)) }
  }

  async setSub({ space, iteration, name, id, kind, edit: { session, ...edit } }: InIteration & { name: string; id: string | null; kind: SubKind; edit: SubEdit }): Promise<Told> {
    const { chosen, others } = await this.#project.spaces()
    const simple = [...chosen, ...others].find(({ key }) => key === space)?.simple ?? space
    const place = session && randomUUID()
    const { subId, told }: { subId: string; told: FromServer } = await this.#call('POST', 'subs', { space, iteration, name, link: linkTo(simple, ITERATION, iteration), id, kind, edit: { ...edit, ...(place && { place }) } })
    const places = await this.#places()
    if (session && place) await this.#given.orca.storage.set(KEPT, { ...places, [subId]: { ...session, name, place } })
    return this.#withPlaces(told)
  }

  async addHook(asked: InIteration & { name: string; address: string; key?: string; allow?: boolean }): Promise<HookTried> {
    const { chosen, others } = await this.#project.spaces()
    const simple = [...chosen, ...others].find(({ key }) => key === asked.space)?.simple ?? asked.space
    return this.#call('POST', 'hooks', { ...asked, link: linkTo(simple, ITERATION, asked.iteration) })
  }

  trySub = (id: string): Promise<unknown> => this.#call('POST', `subs/${id}/try`)
  sendAgain = (id: string): Promise<unknown> => this.#call('POST', `subs/${id}/again`)
  lastSent = (id: string): Promise<{ at: number; text: string } | null> => this.#call('GET', `subs/${id}/last`).then(({ last }: { last: { at: number; text: string } | null }) => last)

  /** The sessions that could be told of this iteration. One is told of one iteration at a time: two would get mixed up in it. */
  async sessions({ space, iteration }: InIteration): Promise<(OwnPlace & { follows?: string })[]> {
    const { defects } = await this.#project.defects({ space, iteration })
    const [places, all, { following }] = await Promise.all([this.#places(), this.#handOver.places(defects.map(({ number }) => number)), this.mine().catch(() => NOTHING)])
    // One that was told of an iteration which is over is free, as is one that is told of nothing now.
    const taken = Object.entries(places).flatMap(([id, one]) => (following.includes(id) ? [one] : []))
    return all.map((place) => {
      const held = taken.find(({ sessionId, agent }) => sessionId === place.sessionId && agent === place.agent)
      return { ...place, ...(held && { follows: held.name }) }
    })
  }

  /** What the server has for this person; nothing where it is not reached: what was read before stays on screen. */
  async mine(): Promise<Mine> {
    const { status } = this.#given.team
    return status.me && status.blocks?.includes('feishu') ? this.#call('GET', 'mine') : NOTHING
  }

  /** Takes one away that is off. */
  async removeSub(id: string): Promise<Told> {
    const told: FromServer = await this.#call('POST', `subs/${id}/remove`)
    const { [id]: _, ...places } = await this.#places()
    await this.#given.orca.storage.set(KEPT, places)
    return this.#withPlaces(told)
  }

  /** `place`: what the server calls the session; the two are of one moment, and belong together. */
  async #news(): Promise<(News & { place: string })[]> {
    const [{ news }, places, went] = await Promise.all([this.mine(), this.#places(), this.#went()])
    return news.flatMap((one) => {
      const before = went[nameOf({ subId: one.subId, changeId: one.change.id })]
      if (before?.isIn) return []
      return [{ ...one, session: one.place && places[one.subId]?.place === one.place ? places[one.subId] : null, isUnsure: before !== undefined }]
    })
  }
  news = async (): Promise<News[]> => (await this.#news()).map(({ place: _, ...one }) => one)

  /** @returns what is in the box for its session now; null when this person has only read it */
  async takeNews({ doIt, ...which }: Which & { doIt: boolean }): Promise<Handing | null> {
    const one = doIt ? (await this.news()).find((news) => news.subId === which.subId && news.change.id === which.changeId) : undefined
    const handing = one ? await this.#handOver.handing({ space: one.space, number: one.change.number }, one.session ? intoPlace(one.session) : undefined, one.change) : null
    // It is dealt with once it is in the box, which is kept: before, it would be gone if Orca were closed now.
    if (handing) await this.#given.hands.hand(handing)
    await this.#call('POST', 'taken', which)
    await this.#note(which, null)
    this.#given.tell('news')
    return handing
  }

  async #went(): Promise<Went> {
    return (await this.#given.orca.storage.get(WENT) ?? {}) as Went
  }

  /** `isIn`: null when there is nothing to know about it any more. One after the other, as all of them are kept together. */
  #note(which: Which, isIn: boolean | null): Promise<void> {
    const noted = this.#noting.then(async () => {
      const { [nameOf(which)]: _, ...others } = await this.#went()
      const left = Object.fromEntries(Object.entries(others).filter(([, { at }]) => Date.now() - at < WENT_KEPT))
      await this.#given.orca.storage.set(WENT, isIn === null ? left : { ...left, [nameOf(which)]: { subId: which.subId, changeId: which.changeId, at: Date.now(), isIn } })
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
      await this.#note({ subId, changeId }, null)
    }
  }

  /** Something new may be there: it is shown, or goes into its session, as this person chose. One after the other. */
  heard(): Promise<void> {
    if (this.#isAsked) return this.#doing
    this.#isAsked = true
    this.#doing = this.#doing.then(() => {
      this.#isAsked = false
      return this.#look()
    }).catch((error: Error) => this.#given.orca.log(`没有处理迭代的变化：${error.message}`))
    return this.#doing
  }

  async #look(): Promise<void> {
    await this.#sayDone()
    const news = (await this.#news()).filter(({ subId, change }) => !this.#seen.has(nameOf({ subId, changeId: change.id })))
    for (const { subId, change } of news) this.#seen.add(nameOf({ subId, changeId: change.id }))
    const shown: News[] = []
    for (const one of news) if (!await this.#goesIn(one)) shown.push(one)
    // What was there when Orca was opened stands in 要做的; a notice is for what happens now.
    if (shown.length > 0 && !this.#isFirst) {
      const [{ change }] = shown
      void this.#given.orca.host.call('notifications.show', { title: '缺陷有变化', body: shown.length === 1 ? inWords(change) : `${inWords(change)}，还有 ${shown.length - 1} 件` })
    }
    this.#isFirst = false
    this.#given.tell('news')
  }

  /**
   * `queue` puts it in line, `fix` has it repaired, but only what is this person's turn. The server gives each to one Orca
   * alone, so that it is not there twice, and for a while: when this one is closed in the middle, it is with what this
   * person is told again, as is what did not get in, or may not have.
   * @returns whether there is nothing left for this person to see to
   */
  async #goesIn({ subId, change, mode, space, session, place, isUnsure }: News & { place: string }): Promise<boolean> {
    const { hands } = this.#given
    if (!session || isUnsure || mode === 'tell' || change.isDone || (mode === 'fix' && !['new', 'reopen'].includes(change.what))) return false
    // Something about it is written and not sent yet: that is this person's to send, and would be gone.
    if (this.#project.handed(change.number)?.boxId) return false
    // It may be with somebody else by now, as whoever tests it, or a colleague that it was sent back to.
    const page = await this.#project.defect({ space, number: change.number }).catch(() => null)
    if (!page || page.isDone || !page.waits.some(({ key }) => key === page.me.key)) return false
    const which: Which = { subId, changeId: change.id }
    // The session, its name at the server and what it is to do there are of one moment: what was chosen since counts from the next time on.
    const asked = { ...which, place, mode }
    const { isFirst }: { isFirst: boolean } = await this.#call('POST', 'taken', { ...asked, how: 'begins' })
    if (!isFirst) return await this.#isChosenAnew(subId, place, mode) ? this.#again(which) : true
    await this.#note(which, false)
    const { ready, isStill } = await this.#bring({ change, mode, space, session }, asked)
    if (ready?.state === 'sent') {
      await this.#note(which, true)
      // That the server does not hear of it now takes nothing out of the session again.
      await this.#sayDone().catch((error: Error) => this.#given.orca.log(`没有告诉团队服务器 ${change.number} 送进会话了，下一次再说：${error.message}`))
      return true
    }
    // Where nobody knows whether it is in there, that stays written down.
    if (ready?.state !== 'unsure') await this.#note(which, null)
    this.#given.orca.log(`${change.number} 没有送进会话：${ready?.why ?? ''}`)
    await this.#call('POST', 'taken', { ...which, how: 'back' })
    if (isStill) return false
    if (ready) await hands.drop(ready.id)
    return this.#again(which)
  }

  /** Puts it in. Right before, once all that takes time is over, the team server is asked whether that is still wanted (`isStill`). */
  async #bring({ change, mode, space, session }: Pick<News, 'change' | 'mode' | 'space'> & { session: OwnPlace }, asked: object): Promise<{ ready: Ready | null; isStill: boolean }> {
    let isStill = true
    try {
      const handing = await this.#handOver.handing({ space, number: change.number }, intoPlace(session), change)
      const words = mode === 'fix' ? handing.words : `${quotable(inWords(change))}。看一下，先说说要不要改、怎么改，不要动代码。`
      const ready = await this.#given.hands.hand({ ...handing, words, send: true }, async () => {
        const answer: { isStill: boolean } = await this.#call('POST', 'taken', { ...asked, how: 'still' })
        isStill = answer.isStill
        if (!isStill) throw new Error('刚换了会话，或者关掉了，这一条没有送进去')
      })
      return { ready, isStill }
    } catch (error) {
      this.#given.orca.log(`${change.number} 没有备好：${(error as Error).message}`)
      return { ready: null, isStill }
    }
  }

  async #isChosenAnew(subId: string, place: string, mode: News['mode']): Promise<boolean> {
    const now = (await this.mine()).news.find((one) => one.subId === subId)
    return now !== undefined && (now.place !== place || now.mode !== mode)
  }

  /** This person has chosen something else while it was on its way: it goes by that now. */
  #again(which: Which): boolean {
    this.#seen.delete(nameOf(which))
    void this.heard()
    return true
  }
}
