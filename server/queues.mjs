/**
 * What waits to get into each session, as one list for all who see it. The queue itself is Orca's, on the disk of the
 * session's owner: their Orca tells of it (told-queues.mjs) and does with it what is asked for (queue-acts.mjs). In front of
 * that stands what has not got there yet (on-the-way.mjs), and what waits until the owner has a stopped agent go on
 * (until-owner.mjs). Who may do what is in queue-rules.mjs.
 */
import { createUntilOwner } from './until-owner.mjs'
import { createOnTheWay, WAY } from './on-the-way.mjs'
import { createQueueActs } from './queue-acts.mjs'
import { createAuthors } from './queue-authors.mjs'
import { createFates } from './queue-fates.mjs'
import { createMarks } from './queue-marks.mjs'
import { createRules } from './queue-rules.mjs'
import { listFrom } from './shares.mjs'
import { createTold, MOST_CARDS, versionOf } from './told-queues.mjs'

/** How long it is said that somebody had a message go first, once that is gone. */
const SAID_FOR = 60_000

/**
 * @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, tell: Function, log: (line: string) => void,
 *   isOn?: () => boolean, saidFor?: number, requireTaken?: (sourceId: string, then: string) => void }} server `isOn`: whether this block of the server is turned on; `requireTaken`: see features.mjs
 */
export function createQueues({ store, live, tell, log, isOn = () => true, saidFor = SAID_FOR, requireTaken = () => {} }) {
  const rules = createRules(store, requireTaken)
  const authors = createAuthors(store)
  const fates = createFates({ tell, onEnded: authors.forget })
  const marks = createMarks({ announce: (sessionId) => told.announce(sessionId), saidFor })
  const told = createTold({
    store, live, tell, log, isOn, rules, fates, authors, onGone: marks.forget, onItsWay: (...card) => onTheWay.oneOf(...card),
    onHeard: (sessionId) => untilOwner.heard(sessionId), onCleared: ({ id }, why) => untilOwner.giveAllBack(id, why)
  })
  const untilOwner = createUntilOwner({ store, isOn, rules, told, fates, authors, log })
  const write = (user, session, text) => store.noteInQueue(session, user.id, text)
  const acts = createQueueActs({ write, rules, told, marks, fates, authors, isStopped: untilOwner.isStopped })
  const onTheWay = createOnTheWay({ write, isOn, rules, told, acts, fates, authors, takeOut: untilOwner.takeOut, inOrder: untilOwner.inOrder })
  const { ownerCame, ownerWent, takeIn, follow } = told
  return { stop: untilOwner.stop, list, act, follow, placeChanged, fatesOf, fateOf: fates.forAuthor, takeIn, recheck, personLeft, leavesBehind: authors.leavesBehind, leftWith: authors.leftWith, goesWithOwner: told.goesWithOwner, ownerCame, ownerWent, enter: onTheWay.enter, isStopped: untilOwner.isStopped, stoppedByColleague: untilOwner.stoppedByColleague, whyHeldBack: untilOwner.whyHeldBack, mayWaitAfter: untilOwner.mayWaitAfter, isTakenForTerminal: untilOwner.isTakenForTerminal, lookAnew: untilOwner.lookAnew, mustWait: untilOwner.mustWait, requireCanWait: untilOwner.requireCanWait, hold: untilOwner.hold, heldAs: untilOwner.heldAs, brought }

  /** The list as this person gets to see it: everybody sees the same messages in the same order, only what they may do with each differs. */
  function list(user, session) {
    const known = told.look(user, session)
    if (!known) return { kind: 'reading' }
    const isHeld = untilOwner.holds(session.id)
    if (known.kind === 'none' && !isHeld) return { kind: 'none' }
    const entries = [
      ...known.cards.map((card) => entryOf(user, session, card, known)),
      ...onTheWay.notIn(session, known.cards).map((way) => ({ id: way.id, place: way.step, by: way.by, text: way.words, at: way.at, may: rules.mayDo(user, session, way), ...(way.by.id === user.id && { sentAs: way.messageId }) }))
    ]
    if (known.kind === 'terminal') return { kind: 'terminal', entries }
    const { isThere, more = 0, outside = false } = known
    const isOwner = rules.isOwner(user, session)
    const paused = known.paused ?? (untilOwner.isAfterStop(session.id) ? 'stopped' : null)
    return {
      kind: 'listed', entries, ...(more > 0 && { more }), ...(outside && { outside }), paused, mayResume: isThere && paused !== null && isOwner, wentFirst: marks.wentFirstIn(session.id), ...(!isThere && { away: true }),
      ...(!isOwner && untilOwner.isStopped(session.id) && { waitsForOwner: true })
    }
  }

  function entryOf(user, session, card, { isThere }) {
    const { id, by, from, text, at, stuck, whyStuck, goesIn, cleaned } = card
    const sentAs = by?.id === user.id ? authors.saidIn(id)?.messageId : undefined
    return {
      id, version: versionOf(card), ...(sentAs && { sentAs }), place: goesIn ? 'way' : 'queue', by, ...(from !== 'person' && { from }), text, at, may: isThere ? rules.mayDo(user, session, card, untilOwner.isStopped(session.id)) : [],
      ...(stuck && { stuck, ...(whyStuck && { whyStuck }) }), ...(cleaned && { cleaned }), ...marks.on(id, user)
    }
  }

  /** Which of these were brought there through the team: their Orca asks that of a chat that has another session by now. */
  function brought(session, ids) {
    return { ids: listFrom(ids).map(String).filter((id) => authors.of(id, session.id)) }
  }

  /** Does something with a message that waits, or is still on its way. */
  async function act(user, session, asked) {
    const way = onTheWay.find(session, asked.id)
    if (way) return onTheWay.act(user, session, way, asked)
    const isResumed = asked.act === 'resume' && rules.isOwner(user, session)
    // Where the session is in no chat any more, there is nothing in Orca to resume, but what waits here can go.
    const done = isResumed && untilOwner.holds(session.id) && told.get(session.id)?.kind !== 'chat' ? { done: 'resumed' } : await acts.act(user, session, asked)
    if (isResumed) untilOwner.goOn(session)
    return done
  }

  /** The session is at something else, was opened or closed, or goes on in a chat by now. */
  function placeChanged(session) {
    untilOwner.stateChanged(session)
    told.placeChanged(session)
  }

  /** Who may write there may have changed, or the session is gone from the server: what waits is looked at again. */
  function recheck(session) {
    untilOwner.recheck(session)
    told.recheck(session)
  }

  function personLeft(userId) {
    untilOwner.personLeft(userId)
    told.personLeft(userId)
  }

  /**
   * What became of messages that this person sent and that waited when they last heard of them.
   * @param {object | null} session null when it is not there any more, or not for them
   */
  async function fatesOf(user, session, ids) {
    const wanted = listFrom(ids).map(String).slice(0, MOST_CARDS)
    // One that is being taken out can be in all the same: its author hears by itself how that went.
    const stillHere = (id) => (fates.whyExpected(fates.nameInOrca(id)) !== undefined || (session && onTheWay.find(session, id)) ? { fate: 'waits', why: '' } : null)
    const known = Object.fromEntries(wanted.map((id) => [id, fates.forAuthor(user.id, id) ?? stillHere(id) ?? fromBefore(user.id, id)]).filter(([, fate]) => fate))
    const open = wanted.filter((id) => !known[id])
    if (open.length === 0) return { fates: known }
    if (!session) return { fates: { ...await ownFates(user, open), ...known } }
    const nameInOrca = (id) => authors.whereIs(id)?.card ?? fates.nameInOrca(id)
    const answer = await told.ask(session, { act: 'fates', ids: open.map(nameInOrca) }).catch(() => null)
    for (const id of open) {
      const fate = answer?.fates?.[nameInOrca(id)]
      if (fate) known[id] = { fate: ['waits', 'in', 'withdrawn'].includes(fate) ? fate : 'unknown', why: fate === 'withdrawn' && !rules.isOwner(user, session) ? `${session.owner} 把它删掉了` : '' }
    }
    if (Object.values(known).some(({ fate }) => fate === 'waits')) void told.follow(session)
    return { fates: known }
  }

  /**
   * The session is gone from here, as its owner stopped sharing it. What they have waiting there themselves goes in all the same: their Orca says how far each is, and while that is away
   * it waits, as far as anybody knows. Of a message of somebody else's it is known once it was taken out.
   */
  async function ownFates(user, ids) {
    const mine = authors.ownLeft(user.id, ids)
    const [first] = mine
    const answer = first && await told.ask({ id: first.sessionId, ownerId: user.id, hostId: first.hostId, sourceId: first.sourceId }, { act: 'fates', ids: mine.map(({ id }) => id) }).catch(() => null)
    const all = Object.fromEntries(ids.map((id) => [id, { fate: 'unknown', why: '这个会话不再共享给你，或者已经从服务器删掉' }]))
    for (const { id } of mine) {
      const fate = answer ? answer.fates?.[id] : 'waits'
      all[id] = { fate: ['waits', 'in', 'withdrawn'].includes(fate) ? fate : 'unknown', why: '' }
      if (!['in', 'withdrawn'].includes(fate)) continue
      authors.isOut(id)
      fates.settle({ id: first.sessionId }, id, user.id, fate) // should this answer get lost, it is asked for once more
    }
    return all
  }

  /** Of one that waited on this server before it was started anew, which knows nothing more of it than where it went. Undefined for all others. */
  function fromBefore(userId, id) {
    if (!id.startsWith(WAY)) return undefined
    if (!authors.mayBeOf(id, userId)) return { fate: 'unknown', why: '' }
    const { state } = authors.whereIs(id) ?? {}
    if (state === 'waits') return undefined // Orca has it, and knows
    if (state === 'in') return { fate: 'in', why: '' }
    return state === 'going' ? { fate: 'unknown', why: '正要送的时候，团队服务器重启了' } : { fate: 'withdrawn', why: '团队服务器重启过' }
  }
}

/**
 * What the block `queue` adds to what programs can ask the server. While it is turned off, none of this is there, and
 * writing into a session goes on as before.
 * @param {{ queues: ReturnType<typeof createQueues>, access: ReturnType<typeof import('./access.mjs').createAccess>, block: object }} server
 */
export function queueRoutes({ queues, access: { allowed }, block }) {
  const how = { ...block, kind: 'app' }
  /** Someone asks what became of their own words also once the session is not theirs to see any more. */
  const ifStillThere = (user, id) => {
    try {
      return allowed(user, id, 'view')
    } catch {
      return null
    }
  }
  return [
    ['GET', '/api/sessions/:id/queue', how, ({ user, params }) => queues.list(user, allowed(user, params.id, 'view'))],
    ['PUT', '/api/sessions/:id/queue', how, ({ user, params, body }) => queues.takeIn(allowed(user, params.id, 'owner'), body)],
    ['POST', '/api/sessions/:id/queue/brought', how, ({ user, params, body }) => queues.brought(allowed(user, params.id, 'owner'), body.ids)],
    ['POST', '/api/sessions/:id/queue/acts', how, ({ user, params, body }) => queues.act(user, allowed(user, params.id, 'edit'), body)],
    ['POST', '/api/sessions/:id/queue/fates', how, ({ user, params, body }) => queues.fatesOf(user, ifStillThere(user, params.id), body.ids)]
  ]
}
