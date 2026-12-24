/** Takes in what computers bring of sessions that their owner shared or the team collects. */
import { cleanTextAgain } from '../host/clean.mjs'
import { countMarkers } from '../host/left-out.mjs'
import { createAccess } from './access.mjs'
import { cleanedItems } from './cleaning.mjs'
import { heldElsewhere } from './holders.mjs'
import { oneOf, text } from './http.mjs'
import { aboutFrom, claimFrom, commitFrom, listFrom, STATES } from './shares.mjs'

const DAY = 86_400_000
/** A file of a person, as their computers call it. */
const fileOf = (ownerId, sourceId) => `${ownerId} ${sourceId}`
/**
 * The server keeps what was left out of a session once: only the computer that had the project's `.env` could tell
 * what it was. A program that asks the server about that before it brings a session again is also one that says what
 * its content counts for (`claim`), and whether a `.env` was missing when it says what a session is at. The released
 * one does none of that, and what it brings does not take the place of what something was left out of.
 */
const asksFirst = { withContent: (body) => Boolean(body.claim), withState: (body) => body.envMissing !== undefined }

/**
 * @param {{ store: import('./store.mjs').Store, holders: ReturnType<typeof import('./holders.mjs').createHolders>, tell: Function, tellOf: Function, giveAccess: Function, sharingSaidBy: Function, heardFrom: (hostId: string) => void,
 *   isCollected: (about: { remote: string }) => boolean, limits: ReturnType<typeof import('./limits.mjs').createLimits> }} server
 */
export function createContents({ store, holders, tell, tellOf, giveAccess, sharingSaidBy, heardFrom, isCollected, limits }) {
  const { existing } = createAccess(store)
  /** The sessions whose owner was told that no more of them is kept, so that they hear it once and not with every try of their computer. */
  const toldOf = new Set()
  /**
   * The files that the chat of a session goes on in since it was rewound, while the session is not that file: owner
   * and file -> the session, and the computers that have the file. Not kept when the server ends: a computer that can
   * tell says it again.
   */
  const goingOn = new Map()
  return { register, replace, change, report }

  /**
   * A computer has this session. @returns its id here, null if it does not belong here; and whether another
   * computer counts for it, so that nobody uploads all of it to hear that
   */
  function register(user, body) {
    const about = aboutFrom(body)
    const { shared, access } = sharingSaidBy(user, body)
    const { visibility, keepDays } = store.getRules()
    const id = continuedElsewhere(user, about, body.continues)?.id
      ?? store.saveSession(user.id, about, { collected: isCollected(about), shared, since: keepDays && Date.now() - keepDays * DAY, visibility })
    if (access) giveAccess(store.getSession(id), access, user)
    const isHolder = Boolean(id) && holders.mayHold(store.getSession(id), about.hostId, claimFrom(body))
    if (isHolder) store.setVersion(id, about)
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
  function continuedElsewhere(user, { sourceId, hostId }, said) {
    const key = fileOf(user.id, sourceId)
    const noted = goingOn.get(key)
    const sharedId = said ?? noted?.sharedId
    const session = sharedId && store.getSession(sharedId)
    goingOn.delete(key)
    if (session?.ownerId !== user.id || store.findSession(user.id, sourceId)) return undefined
    if (session.hostId === hostId) return void store.continueAs(session.id, sourceId)
    // On one computer a chat goes on in one file: the last one that it said so of.
    for (const { hostIds } of [...goingOn.values()].filter((other) => other.sharedId === sharedId)) hostIds.delete(hostId)
    goingOn.set(key, { sharedId, sourceId, hostIds: (noted?.hostIds ?? new Set()).add(hostId) })
    return session
  }

  /** The file that a session goes on in on a computer that has it, and does not count for the session yet. */
  function goingOnAt({ id }, hostId) {
    return [...goingOn.values()].find(({ sharedId, hostIds }) => sharedId === id && hostIds.has(hostId))?.sourceId
  }

  /**
   * All of the conversation. It can come from another computer than before, which counts from then on. Cleaning it
   * takes a while, and what the session is by then is what counts.
   */
  async function replace({ id }, hostId, body) {
    const items = await cleanedItems(listFrom(body.items))
    const session = existing(id)
    const claim = claimFrom(body)
    if (!holders.mayHold(session, hostId, claim)) throw heldElsewhere()
    hideCopy(session, items)
    const sourceId = goingOnAt(session, hostId)
    keeping(session, () => store.replaceItems(session.id, items, body.currentFrom, { hostId, state: claim.state, sourceId, asked: asksFirst.withContent(body) }, limits.checkSizes))
    if (sourceId) goingOn.delete(fileOf(session.ownerId, sourceId))
    if (hostId) heardFrom(hostId)
    const now = store.getSession(session.id)
    tellOf(now)
    tell(store.audienceOf(now), 'items', { sessionId: session.id })
  }

  /** What was said since. */
  async function change({ id }, hostId, body) {
    const said = listFrom(body.changes)
    const items = await cleanedItems(said.map(({ item }) => item))
    const session = existing(id)
    holders.requireHolder(session, hostId)
    hideCopy(session, items)
    keeping(session, () => store.changeItems(session.id, said.map((change, at) => ({ ...change, item: items[at] })), limits.checkSizes))
    tell(store.audienceOf(session), 'items', { sessionId: session.id })
  }

  /** Before what makes it a copy is there to be read. Whoever could open it until now hears that it is gone from their list. */
  function hideCopy(session, items) {
    const before = store.audienceOf(session)
    if (store.hideCopy(session, items)) tellOf(session, before)
  }

  /**
   * When what a computer brings by itself is more than the server keeps, nobody is there to read why: the owner
   * hears it in Orca, once for each session. Their computer goes on trying, and with its other sessions.
   */
  function keeping(session, work) {
    try {
      work()
      toldOf.delete(session.id)
    } catch (error) {
      if (error.code === 'too_large' && !toldOf.has(session.id)) {
        toldOf.add(session.id)
        tell([session.ownerId], 'notice', { text: `「${session.title}」新说的内容没有存到团队服务器，同事看到的停在之前：${error.message}` })
      }
      throw error
    }
  }

  /**
   * Whether it is open on its computer, and what else changes without a word. What it does not say stays as it is, and
   * so does a title that a password from a `.env` was left out of, when the program is one that did not ask.
   */
  function report(session, body) {
    holders.requireHolder(session, body.hostId)
    const keepsTitle = body.title === undefined || (countMarkers(session.title, 'env:') > 0 && !asksFirst.withState(body))
    store.setState(session.id, {
      state: oneOf(body.state, STATES, 'state'), title: keepsTitle ? session.title : cleanTextAgain(text(body.title, 'title')),
      branch: String(body.branch || session.branch), commit: commitFrom(body.commit) || session.commit, envMissing: Boolean(body.envMissing ?? session.envMissing)
    })
    if (body.state === 'closed') holders.wasClosed(session)
    heardFrom(body.hostId)
    tellOf(session)
  }
}
