/** Takes in what computers bring of the sessions that their owner shares, and of no other. */
import { createAccess } from './access.mjs'
import { heldElsewhere } from './holders.mjs'
import { oneOf, Refusal, text } from './http.mjs'
import { aboutFrom, behindOf, claimFrom, commitFrom, listFrom, STATES } from './shares.mjs'
import { isOpen } from './store.mjs'

/** Why an agent gave no answer, where that is not in what its computer brings. Whatever comes of the session after it says something newer. */
const failureFrom = ({ text: said, resetsAt, retry }) => ({ from: 'agent', text: text(said, 'failed'), failed: true, ...(Number.isFinite(resetsAt) && { resetsAt }), ...retryFrom(retry) })
const retryFrom = ({ nth, most, until } = {}) => ([nth, most, until].every(Number.isFinite) ? { retry: { nth, most, until } } : {})
/** A file of a person, as their computers call it. */
const fileOf = (ownerId, sourceId) => `${ownerId} ${sourceId}`
/**
 * @param {{ store: import('./store.mjs').Store, holders: ReturnType<typeof import('./holders.mjs').createHolders>, tell: Function, tellOf: Function, giveAccess: Function, sharingSaidBy: Function, heardFrom: (hostId: string) => void,
 *   isBeingShared: (session: { ownerId: string, sourceId: string }) => boolean, limits: ReturnType<typeof import('./limits.mjs').createLimits>, requireTaken: (sourceId: string) => void,
 *   placeChanged: (session: object) => void }} server `placeChanged` hears when a session was opened or closed, or goes on in a chat of Orca's by now
 */
export function createContents({ store, holders, tell, tellOf, giveAccess, sharingSaidBy, isBeingShared, heardFrom, limits, requireTaken, placeChanged }) {
  const { existing } = createAccess(store)
  /** The sessions whose owner was told that no more of them is kept, so that they hear it once and not with every try of their computer. */
  const toldOf = new Set()
  /**
   * The files that the chat of a session goes on in since it was rewound, while the session is not that file: owner
   * and file -> the session, and the computers that have the file. Not kept when the server ends: a computer that can
   * tell says it again.
   */
  const goingOn = new Map()
  /**
   * Computer -> the sessions that it was told to bring while another one counted for them, by what they are called here: its
   * file can be another one, that a chat goes on in since it was rewound. A program from before
   * asks what was left out of them ahead of bringing anything.
   */
  const awaited = new Map()
  return { register, replace, change, earlier, held, report, awaitedFrom: (hostId) => [...awaited.get(hostId) ?? []] }

  /**
   * A computer has this session. @returns its id here, null if it is not shared: then the computer lets go of it; and whether
   * another computer counts for it, so that nobody uploads all of it to hear that
   */
  function register(user, body) {
    const about = aboutFrom(body)
    requireTaken(about.sourceId)
    const { shared, access } = sharingSaidBy(user, body)
    const id = continuedElsewhere(user, about, body.continues)?.id ?? store.saveSession(user.id, about, { shared })
    if (access) giveAccess(store.getSession(id), access, user)
    const isHolder = Boolean(id) && holders.mayHold(store.getSession(id), about.hostId, claimFrom(body))
    if (isHolder) store.setVersion(id, about)
    if (isHolder && store.getSession(id).hostId !== about.hostId) awaited.set(about.hostId, (awaited.get(about.hostId) ?? new Set()).add(id))
    return { id, isElsewhere: Boolean(id && body.claim) && !isHolder }
  }

  /**
   * A chat that was rewound goes on in a new file, and it stays the same session. Only a computer that has the chat
   * open in Orca can tell (`said`), now or earlier, of this file. Which file the session is, is for the computer that
   * counts for it: from this one, it is the new file at once. From another one it is not: that one may have an older
   * copy of the chat, and messages go to the one that counts, which has to know the file.
   * @returns the session, if another computer counts for it: it becomes the new file when that one has it, too,
   *   or when this one comes to count (`replace`)
   */
  function continuedElsewhere(user, { sourceId, hostId, project, remote }, said) {
    const key = fileOf(user.id, sourceId)
    const noted = goingOn.get(key)
    const sharedId = said ?? noted?.sharedId
    const session = sharedId && store.getSession(sharedId)
    goingOn.delete(key)
    if (session?.ownerId !== user.id || !store.isShared(session) || store.findSession(user.id, sourceId)) return undefined
    if (session.hostId === hostId) return void store.continueAs(session.id, sourceId, { project, remote })
    // On one computer a chat goes on in one file: the last one that it said so of.
    for (const { hostIds } of [...goingOn.values()].filter((other) => other.sharedId === sharedId)) hostIds.delete(hostId)
    goingOn.set(key, { sharedId, sourceId, hostIds: (noted?.hostIds ?? new Set()).add(hostId) })
    return session
  }

  /**
   * One of which more is taken in: it is shared, or its owner waits for that right now, as programs from before bring it first and say with
   * whom it is shared then. Of any other nothing is written down. A computer that hears that it is not here lets go of it.
   */
  function shared(id) {
    const session = existing(id)
    if (!store.isShared(session) && !isBeingShared(session)) throw new Refusal(404, 'not_found', '这个会话没有共享，团队服务器不收它的内容')
    return session
  }

  /** The file that a session goes on in on a computer that has it, and does not count for the session yet. */
  function goingOnAt({ id }, hostId) {
    return [...goingOn.values()].find(({ sharedId, hostIds }) => sharedId === id && hostIds.has(hostId))?.sourceId
  }

  /**
   * All of the conversation; with `earlier`, what was said last of it, and that many items come later. It can come from another computer than before, which counts from then on.
   */
  function replace({ id, sourceId: brought }, hostId, body) {
    requireTaken(brought)
    const behind = behindOf(body)
    const items = listFrom(body.items)
    const session = shared(id)
    const claim = claimFrom(body)
    if (!holders.mayHold(session, hostId, claim)) throw heldElsewhere()
    // An older program can bring nothing at all when it could not read its file just then. Nobody means that by it.
    if (items.length === 0 && store.hasContent(session.id)) return {}
    const sourceId = goingOnAt(session, hostId)
    keeping(session, () => store.replaceItems(session.id, items, body.currentFrom, { hostId, state: claim.state, sourceId, behind }, limits.checkSizes, Number(body.earlier) || 0))
    if (sourceId) goingOn.delete(fileOf(session.ownerId, sourceId))
    awaited.get(hostId)?.delete(session.id)
    if (hostId) heardFrom(hostId)
    const now = store.getSession(session.id)
    tellOf(now)
    // Whoever has it open reads all that they have of it again.
    tell(store.audienceOf(now), 'items', { sessionId: session.id, isAnew: true })
    return {}
  }

  /** What was said since. */
  function change({ id, sourceId }, hostId, body) {
    requireTaken(sourceId)
    const session = shared(id)
    holders.requireHolder(session, hostId)
    keeping(session, () => store.changeItems(session.id, listFrom(body.changes), limits.checkSizes, behindOf(body)))
    tell(store.audienceOf(session), 'items', { sessionId: session.id })
  }

  /** What a computer goes on from after it lost the connection, or was started anew: which items are here, and whether it still counts for them. */
  function held({ id }, hostId) {
    const session = shared(id)
    return { ...store.itemNames(session.id), counts: session.hostId === hostId }
  }

  /**
   * What was said before what is here, a piece at a time. Once there is no room for more, that is noted, and what is here stays.
   * @returns {{ first: string, isFull?: true }} see `addEarlier` in store.mjs
   */
  function earlier({ id, sourceId }, hostId, { before, items, currentFrom, left }) {
    requireTaken(sourceId)
    const session = shared(id)
    holders.requireHolder(session, hostId)
    const piece = { before: String(before), items: listFrom(items), currentFrom: Number(currentFrom) || 0, left: Number(left) || 0 }
    const audience = store.audienceOf(session)
    try {
      // What is said from now on needs room as well, and matters more.
      const answer = store.addEarlier(session.id, piece, ({ session: bytes, person }) => limits.checkSizes({ session: bytes + limits.sessionBytes / 8, person: person + limits.sessionBytes / 8 }))
      tell(audience, 'items', { sessionId: session.id, isEarlier: true })
      if (piece.left === 0) tellOf(session)
      return answer
    } catch (error) {
      if (error.code !== 'too_large') throw error
      store.earlierIsFull(session.id)
      tell(audience, 'items', { sessionId: session.id, isEarlier: true })
      tellOf(session)
      tell([session.ownerId], 'notice', { text: `「${session.title}」太长，更早的没有存到团队服务器，同事从中间看起：${error.message}` })
      return { first: piece.before, isFull: true }
    }
  }

  /**
   * When what a computer brings by itself is more than the server keeps, nobody is there to read why: the owner
   * hears it in Orca, once for each session. Their computer goes on trying, and with its other sessions.
   */
  function keeping(session, work) {
    try {
      const done = work()
      toldOf.delete(session.id)
      return done
    } catch (error) {
      if (error.code === 'too_large' && !toldOf.has(session.id)) {
        toldOf.add(session.id)
        tell([session.ownerId], 'notice', { text: `「${session.title}」新说的内容没有存到团队服务器，同事看到的停在之前：${error.message}` })
      }
      throw error
    }
  }

  /** Whether it is open on its computer, and what else changes without a word. What it does not say stays as it is. */
  function report({ id, sourceId }, body) {
    requireTaken(sourceId)
    const session = shared(id)
    holders.requireHolder(session, body.hostId)
    store.setState(session.id, {
      state: oneOf(body.state, STATES, 'state'), mode: String(body.mode ?? '').slice(0, 40), title: body.title === undefined ? session.title : text(body.title, 'title'),
      branch: String(body.branch || session.branch), commit: commitFrom(body.commit) || session.commit, inChat: Boolean(body.inChat ?? session.inChat), noKey: ['old', 'changed'].includes(body.noKey) ? body.noKey : '', isRenamed: body.isRenamed === true
    })
    if (body.failed) store.noteFailure(session.id, failureFrom(body.failed))
    if (!isOpen(body.state)) holders.wasClosed(session)
    heardFrom(body.hostId)
    tellOf(session)
    const { state, inChat } = store.getSession(session.id)
    if (state !== session.state || inChat !== session.inChat) placeChanged(session)
  }
}
