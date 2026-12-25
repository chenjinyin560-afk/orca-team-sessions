/**
 * What the Orcas of sessions' owners tell of the queues in their chats: each for as long as somebody looks. Nothing of it
 * is written down; a server that starts anew is told all of it again.
 */
import { createHash } from 'node:crypto'
import { cleanTextAgain } from '../host/clean.mjs'
import { now } from './clock.mjs'
import { readable, Refusal } from './http.mjs'
import { goneWith, whyGone } from './leaving.mjs'
import { NOT_DONE } from './queue-rules.mjs'
import { listFrom } from './shares.mjs'
import { unasked } from './unasked.mjs'

/** Who looks at a queue says so again every 30 seconds. */
const WATCHED = 75_000
/** For how long an Orca goes on telling after it was asked, and how long before the end of that it is asked again. */
const [FOLLOWED, ASK_AGAIN] = [75_000, 35_000]
/** An Orca that has not looked for this session before has to find its chat first. */
const ASK_LIMIT = 20_000
export const [MOST_CARDS, MOST_WORDS] = [200, 20_000]
/** What Orca calls a reason, and nothing else: it stands in what everybody sees. */
const IS_NAME = /^[a-zA-Z]{1,60}$/

/**
 * @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, tell: Function, log: (line: string) => void, isOn: () => boolean,
 *   rules: ReturnType<typeof import('./queue-rules.mjs').createRules>, fates: ReturnType<typeof import('./queue-fates.mjs').createFates>,
 *   authors: ReturnType<typeof import('./queue-authors.mjs').createAuthors>, onItsWay: (session: object, card: { id: string, by: string, words: string }) => { by: { id: string, name: string }, words: string, messageId: string } | undefined,
 *   onGone: (id: string) => void, onHeard: (sessionId: string) => void, onCleared: (session: object, why: string) => void }} server `isOn`: whether this block of
 *   the server is turned on; `onItsWay` finds the message that was just put there, if its computer has not said yet under which name; `onGone` hears of each message that waits no longer; `onHeard` each time that an Orca told of a queue; `onCleared` when a chat went on with another session
 */
export function createTold({ store, live, tell, log, isOn, rules, fates, authors, onItsWay, onGone, onHeard, onCleared }) {
  /** Session id -> what its owner's Orca told last, until when it goes on telling, and whether it is there now. */
  const told = new Map()
  /** Session id -> the question to its owner's Orca that is not answered yet. */
  const asking = new Map()
  /** Session id -> person -> until when they look. */
  const watchers = new Map()
  /** Session id -> what is being taken out of its queue, as whoever wrote it may not write there any more. */
  const puttingOut = new Map()
  return { look, get: (sessionId) => told.get(sessionId), follow, isBeingAsked, take, takeIn, cardFrom, ask, announce, placeChanged, recheck, personLeft, goesWithOwner, ownerCame, ownerWent }

  /** What is known for whoever looks now. For a while, they hear when it changes. @returns undefined while nobody has told */
  function look(user, session) {
    const people = watchers.get(session.id) ?? new Map()
    watchers.set(session.id, people.set(user.id, now() + WATCHED))
    const known = told.get(session.id)
    if (!known || known.until - now() < ASK_AGAIN) void follow(session)
    // One that nobody was told of for a while may be long gone.
    return known && (known.until > now() || !known.isThere) ? known : undefined
  }

  /** @returns {string[]} who looks at it now */
  function watching(sessionId) {
    const people = watchers.get(sessionId) ?? new Map()
    for (const [userId, until] of people) if (until < now()) people.delete(userId)
    if (people.size === 0) watchers.delete(sessionId)
    return [...people.keys()]
  }

  /** Whoever may not see the session any more hears nothing of it, though they looked a moment ago. */
  function announce(sessionId) {
    const people = watching(sessionId)
    if (people.length === 0) return
    // It is told of on the way of something else, and at the end of a moment: also when the server is just being ended.
    unasked(log, () => {
      const session = store.getSession(sessionId)
      tell(people.filter((userId) => session && store.roleOf(userId, session)), 'queue', { sessionId })
    })
  }

  /**
   * Has their Orca read the queue now, and tell of it for a while. It is asked once, however many want to know.
   * @param {{ evenOff?: boolean }} [how] `evenOff`: also while this block is turned off, for what does not end with it: a stop
   */
  function follow(session, { evenOff = false } = {}) {
    if (!isOn() && !evenOff) return Promise.resolve(undefined)
    if (!asking.has(session.id)) asking.set(session.id, askFor(session).catch((error) => log(error.stack)).finally(() => asking.delete(session.id)))
    return asking.get(session.id)
  }

  /** Whether the answer is still to come to a question from before. */
  function isBeingAsked(session) {
    return asking.has(session.id)
  }

  async function askFor(session) {
    const { id, hostId, sourceId } = session
    try {
      const { kind, queue } = await live.call(`user:${session.ownerId}`, 'queue.follow', { hostId, sessionId: sourceId, sharedId: id, lasts: FOLLOWED }, { timeout: ASK_LIMIT })
      if (kind === 'chat') take(session, queue)
      else setKnown(session, { kind: kind === 'terminal' ? 'terminal' : 'none', cards: [], paused: null, stopped: null, isThere: true })
    } catch ({ code }) {
      const before = told.get(id)
      const isAway = ['offline', 'not_here'].includes(code)
      // What was seen last stays while their Orca is away; and that they stopped the agent there holds until their Orca says
      // otherwise, also when it cannot say anything just now. One from before there were queues does not know what is asked of it.
      if (before?.kind === 'chat' && (isAway || before.stopped || before.paused === 'stopped')) setKnown(session, { ...before, isThere: !isAway, isElsewhere: code === 'not_here' })
      else setKnown(session, { kind: 'none', cards: [], paused: null, stopped: null, isThere: code !== 'offline' })
    }
    return told.get(id)
  }

  /**
   * Asks their Orca to do one thing with a queue.
   * @param {(said?: { card?: object }) => void} [mayStart] throws if it should not be done any more: that Orca asks right before it does it, unless its plugin is one from before
   * @returns {Promise<{ refused?: string, done?: string, queue?: object, fates?: object }>}
   */
  function ask(session, what, mayStart) {
    const { id, hostId, sourceId } = session
    return live.call(`user:${session.ownerId}`, 'queue.act', { hostId, sessionId: sourceId, sharedId: id, ...what, ...(mayStart && { mustClaim: true }) }, { mayStart, words: { notStarted: NOT_DONE, unsure: '不知道这一步做了没有，看一眼排队的消息再说' } })
  }

  function setKnown(session, known) {
    const before = told.get(session.id)
    told.set(session.id, { ...known, ownerId: session.ownerId, until: now() + FOLLOWED })
    if (JSON.stringify(pictureOf(before)) !== JSON.stringify(pictureOf(known))) announce(session.id)
    onHeard(session.id)
  }

  /** An Orca of theirs tells by itself. One on a computer where the session is not gone on with any more has another queue. */
  function takeIn(session, queue) {
    if (queue?.hostId && queue.hostId !== session.hostId) throw new Refusal(409, 'elsewhere', '这个会话已经换到另一台电脑上接着用了')
    take(session, queue)
  }

  /** What their Orca says that the queue is now, asked or by itself. */
  function take(session, queue) {
    const all = listFrom(queue?.cards)
    const cards = all.slice(0, MOST_CARDS).map((card) => cardFrom(session, card))
    const gone = listFrom(queue.gone ?? [])
    const known = told.get(session.id)?.cards ?? []
    const cleared = '在那个聊天里用 /clear 开了新的会话'
    // Which stop it is makes a difference: after 继续, the same one is told of until a turn has begun.
    const stopped = queue.stopped ? String(queue.stopped).slice(0, 200) : null
    setKnown(session, queue.cleared ? { kind: 'none', cards: [], paused: null, stopped: null, isThere: true } : { kind: 'chat', cards, more: all.length - cards.length, outside: Boolean(queue.outside), paused: ['stopped', 'failed', 'restarted'].includes(queue.paused) ? queue.paused : null, stopped, isThere: true })
    if (queue.cleared) onCleared(session, `${session.owner} ${cleared}`)
    for (const { id, fate, why } of gone) {
      const author = known.find((card) => card.id === id)?.by ?? authors.of(id, session.id)
      onGone(id)
      if (!author || fates.isKnown(id)) continue
      const expected = fates.whyExpected(id)
      const isOwners = author.id === session.ownerId
      const whyOut = expected ?? (why === 'cleared' ? `${isOwners ? '你' : `${session.owner} `}${cleared}` : isOwners ? '' : `${session.owner} 在 Orca 里把它删掉了`)
      fates.settle(session, id, author.id, fate === 'in' ? 'in' : fate === 'withdrawn' ? 'withdrawn' : 'unknown', fate === 'withdrawn' ? whyOut : '')
    }
    for (const card of cards) if (card.by && card.by.id !== session.ownerId && !rules.mayWrite(card.by.id, session)) putOut(session, card)
  }

  /**
   * Whose it is, the server's own record says. `by` is only what stands in front of it as `【name】`: it is left out where it is
   * the name of whoever wrote it, and else it is a part of what the owner typed.
   */
  function cardFrom(session, { id, by, from, text, at, stuck, whyStuck, goesIn, cleaned, fixed }) {
    const person = from === 'person'
    const cleanedOf = (words) => cleanTextAgain(readable(words)).slice(0, MOST_WORDS)
    const words = typeof text === 'string' ? cleanedOf(text) : null
    const author = person ? authorOf(session, String(id), by ? String(by) : null, words) : null
    const isTheirs = author !== null && (author.name === by || !by) // or the owner changed it in Orca since, and it is theirs
    // Their Orca may not know the rules of that computer. What was brought there through the team, the server had before.
    const shown = isTheirs ? words ?? authors.saidIn(String(id))?.words ?? null : words !== null && person && by ? cleanedOf(`【${by}】${text}`) : words
    return {
      id: String(id), from: person ? 'person' : from === 'automation' ? 'automation' : 'agent', at: Number(at) || null,
      by: isTheirs ? { id: author.id, name: author.name } : person ? { id: session.ownerId, name: session.owner } : null, text: shown,
      ...(stuck && { stuck: stuck === 'returned' ? 'returned' : 'failed', ...(IS_NAME.test(whyStuck ?? '') && { whyStuck }) }), ...(goesIn && { goesIn: true }), ...(fixed && { fixed: true }), ...((cleaned || (words !== null && words !== readable(text))) && { cleaned: true })
    }
  }

  function authorOf(session, id, by, words) {
    const known = authors.of(id, session.id)
    if (known) return known
    const way = by && onItsWay(session, { id, by, words })
    if (!way) return null
    authors.note(id, session.id, way.by.id, way)
    return way.by
  }

  /**
   * Somebody may not write there any more: what they have waiting does not go in, and they read why. Once that is done with
   * all of them, the owner hears how it went, as the agent can have been faster.
   */
  function putOut(session, card) {
    if (fates.isKnown(card.id) || fates.whyExpected(card.id) !== undefined) return
    const all = puttingOut.get(session.id) ?? { going: 0, out: [], in: [], not: [] }
    puttingOut.set(session.id, all)
    all.going++
    void takeOut(session, card).catch(() => 'not').then((how) => {
      all[how].push(card.by.name)
      if (--all.going > 0) return
      puttingOut.delete(session.id)
      tell([session.ownerId], 'notice', { text: putOutWords(`「${session.title}」`, all) })
    })
  }

  /** @returns {Promise<'out' | 'in' | 'not'>} `not`: that could not be done now, and is tried again when their Orca tells of this message */
  async function takeOut(session, { id, by }) {
    const why = rules.whyNot(by.id, session)
    fates.expect(id, why)
    const answer = await ask(session, { act: 'delete', id }).catch(() => null)
    const how = howItWent(answer)
    if (how !== 'not') authors.isOut(id)
    if (how === 'not') fates.expectNoMore(id)
    else if (!fates.isKnown(id)) fates.settle(session, id, by.id, how === 'in' ? 'in' : 'withdrawn', how === 'in' ? '' : why)
    if (answer?.queue) take(session, answer.queue)
    return how
  }

  /** The session was opened or closed, or goes on in a chat by now: whoever looks at it was told that nothing can wait there, and that can be another one now. */
  function placeChanged(session) {
    const known = told.get(session.id)
    if (known && known.kind !== 'chat' && watching(session.id).length > 0) void follow(session)
  }

  /** Who may write there may have changed, or the session is gone from the server: what waits is looked at again. */
  function recheck(session) {
    if (!isOn()) return
    const today = store.getSession(session.id) ?? session
    // What is known to wait goes at once: until it is out, the agent can still take it.
    const outs = (told.get(session.id)?.cards ?? []).filter(({ by }) => by && by.id !== session.ownerId && !rules.mayWrite(by.id, today))
    for (const card of outs) putOut(today, card)
    // Since this server began, nobody may have told of what else waits there. Who wrote it was noted as the session went.
    if (!store.getSession(session.id)) void takeOutLeft(authors.leftBehind({ sessionId: session.id }).filter(({ id }) => !outs.some((card) => card.id === id)))
    if (outs.length === 0 && !store.visitsOf(session.id).some(({ kind }) => kind === 'message')) return // nobody wrote into it but its owner
    // Not the answer to a question from before the change: `take` goes by who may write there when it comes, but it may be there already.
    void Promise.resolve(asking.get(session.id)).then(() => follow(session)).then(() => {
      if (!store.getSession(session.id)) told.delete(session.id)
    }).catch((error) => log(error.stack))
  }

  /**
   * A session went from the server as its owner was removed from the team. Whoever has something waiting there has it back at once, and reads why:
   * their Orca is told to take it out, but it is let go in the next moment, and nobody will hear how that went. So it asks once more
   * itself as soon as it hears that they were removed, also when it was not open now: see `leftWith` in queue-authors.mjs.
   */
  function goesWithOwner(session) {
    const { cards = [] } = told.get(session.id) ?? {}
    for (const { id, by } of cards) {
      if (!by || by.id === session.ownerId || fates.isKnown(id)) continue
      void ask(session, { act: 'delete', id }).catch(() => {})
      fates.settle(session, id, by.id, 'withdrawn', goneWith(session.owner))
    }
    told.delete(session.id)
    watchers.delete(session.id)
  }

  /** Somebody is no longer in the team: what they have waiting anywhere does not go in. */
  function personLeft(userId) {
    for (const [sessionId, { cards }] of told) {
      const session = store.getSession(sessionId)
      if (session && cards.some(({ by }) => by?.id === userId)) recheck(session)
    }
  }

  /**
   * What others had waiting in sessions that are gone from here does not go in: it is taken out as soon as the Orca that has it is there, and whoever wrote
   * it reads that. One of their other Orcas does not have it: then it is asked for again the next time that one comes.
   * @param {ReturnType<typeof authors.leftBehind>} all of one owner
   */
  async function takeOutLeft(all) {
    const went = { out: [], in: [], not: [] }
    await Promise.all(all.map(async ({ id, sessionId, userId, ...where }) => {
      const session = { id: sessionId ?? id, owner: store.findUser(where.ownerId)?.name ?? '', ...where }
      const how = howItWent(await ask(session, { act: 'delete', id }).catch(() => null))
      if (how === 'not') return
      authors.isOut(id)
      if (!userId || fates.isKnown(id)) return
      went[how].push(store.findUser(userId)?.name ?? '同事')
      if (how === 'in') tell([userId], 'notice', { text: `你给 ${session.owner} 排着的话，有一条没来得及撤，已经送进他的会话了。` })
      fates.settle(session, id, userId, how === 'in' ? 'in' : 'withdrawn', how === 'in' ? '' : whyGone(store, session))
    }))
    if (went.out.length + went.in.length > 0) tell([all[0].ownerId], 'notice', { text: putOutWords('已经不共享的会话', went) })
  }

  /** An Orca of theirs is there again. What waited while it was away is told anew to whoever looks. */
  function ownerCame(userId) {
    unasked(log, () => {
      void takeOutLeft(authors.leftBehind({ ownerId: userId }))
      for (const [sessionId, known] of told) {
        if (known.ownerId !== userId) continue
        const session = store.getSession(sessionId)
        if (session && (watching(sessionId).length > 0 || known.cards.length > 0)) void follow(session)
        else told.delete(sessionId)
      }
      // Whoever may not write there any more can have something waiting that this server was not told of since it began.
      for (const { sessionId, userId: authorId } of authors.waitingWith(userId)) {
        const session = store.getSession(sessionId)
        if (session && !rules.mayWrite(authorId, session)) void follow(session)
      }
    })
  }

  function ownerWent(userId) {
    if (live.isOpen(`user:${userId}`)) return
    for (const [sessionId, known] of told) {
      if (known.ownerId !== userId || !known.isThere) continue
      told.set(sessionId, { ...known, isThere: false })
      announce(sessionId)
    }
  }
}

/** Another one as soon as a message says something else, or somebody else says it. Orca's own mark of its words, only their Orca can make. */
export const versionOf = ({ by, text }) => createHash('sha256').update(JSON.stringify([by?.id, text])).digest('base64url').slice(0, 12)

/** What is to be seen of a queue: whoever looks hears when it is another one. */
const pictureOf = (known) => known && [known.kind, known.cards, known.more, known.outside, known.paused, known.stopped, known.isThere]

/** For the owner who has somebody write there no longer. */
/** What Orca said to taking a message out of its queue. */
const howItWent = (answer) => (!answer ? 'not' : !answer.refused || answer.refused === 'removed' ? 'out' : answer.refused === 'gone' ? 'in' : 'not')

/** @param {string} where */
function putOutWords(where, { out, in: went, not }) {
  const names = [...new Set([...out, ...went, ...not])].join('、')
  const parts = [out.length > 0 && `撤掉了 ${out.length} 条`, went.length > 0 && `有 ${went.length} 条在撤之前已经送进去了`, not.length > 0 && `有 ${not.length} 条还没撤成，会接着撤`]
  return `${names} 在${where}里排着的话：${parts.filter(Boolean).join('，')}。`
}
