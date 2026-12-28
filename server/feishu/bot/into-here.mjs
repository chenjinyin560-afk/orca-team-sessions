/**
 * Words into a session that this server does not have, and what comes of them. Its computer is told what to put into it, and
 * is asked what has been said there since: only the answer is kept, by `answers.mjs`, like every other. So a session need not
 * be shared for somebody to have it do something.
 */
import { unwaited } from '../../unasked.mjs'
import { Refusal } from '../../http.mjs'

const NOT_SENT = '这条没有送进去'
const WORDS = { notStarted: NOT_SENT, unsure: '不确定送到没有' }
/** So much of a session is asked for at once, of what came since the question. */
const MOST = 3_000
/** How often it is asked: most answers are there within a minute or two, and after that nobody counts the seconds. Its computer reads only what is new in the file. */
const [EVERY, SELDOM, OFTEN_FOR] = [1_000, 4_000, 2 * 60_000]

/** @param {{ live: import('../../live.mjs').Live, log: (line: string) => void }} server */
export function createIntoHere({ live, log }) {
  /** Computer and session -> how opening it goes: once, for all messages that come meanwhile. */
  const openings = new Map()
  /** Key of a session -> what was seen in it last. */
  const seen = new Map()
  return { say, hasArrived, now: nowIn, lookAt, forget, forgetOne: (key) => void seen.delete(key) }

  function ask({ at: { hostId, sourceId } }, method, more = {}) {
    return live.call(`host:${hostId}`, method, { sessionId: sourceId, ...more })
  }

  /** What it is at, and the number of the last thing that was said there: nothing of what that was. @returns {Promise<{ lastSeq: number, state: string }>} */
  async function nowIn(answerer) {
    const { state, lastSeq } = await ask(answerer, 'session.state', { withLastSeq: true })
    // A program from before cannot say the number alone.
    return { state, lastSeq: lastSeq ?? (await ask(answerer, 'own.items', { limit: 1 })).at(-1)?.seq ?? 0 }
  }

  /** @param {number} after only what came after this one: what was said before the question is nobody's here @returns {Promise<{ items: object[], state: string, preview: object | null }>} the oldest first, each with its number (`seq`). `preview`: why its agent gives no answer, or that it tries again to reach its model, as the server has it of a session of its own */
  async function since(answerer, after) {
    const [items, { state, failed = null }] = await Promise.all([ask(answerer, 'own.items', { after, limit: MOST, goesOut: true }), ask(answerer, 'session.state', { goesOut: true })])
    return { items: items.filter(({ seq }) => seq > after), state, preview: failed }
  }

  /**
   * What had come after this one when it was last asked, which is done anew by itself: nobody waits for a computer here.
   * @returns {{ items: object[], state: string, preview: object | null, isAway: boolean } | null} null as long as nothing was heard
   */
  function lookAt(answerer, after) {
    const known = seen.get(answerer.key) ?? { began: Date.now(), at: 0, isAsking: false, found: null }
    if (!known.isAsking && Date.now() - known.at >= (Date.now() - known.began < OFTEN_FOR ? EVERY : SELDOM)) {
      seen.set(answerer.key, { ...known, isAsking: true })
      void unwaited(log, async () => {
        const found = await since(answerer, after).catch(() => null)
        // While its computer is away it can still come back with the answer.
        seen.set(answerer.key, { ...known, at: Date.now(), isAsking: false, found: found ? { ...found, isAway: false } : known.found && { ...known.found, isAway: true } })
      })
    }
    return known.found
  }

  /** @param {Set<string>} open the sessions that something is waited for in */
  function forget(open) {
    for (const key of seen.keys()) if (!open.has(key)) seen.delete(key)
  }

  /**
   * @param {import('./answerers.mjs').Answerer} answerer @param {{ from: string, text: string, messageId: string, isOwners: boolean, addsFolder: boolean, ago?: number }} message `isOwners`: they wrote it themselves; `ago`: see `take` in host/inbox.mjs
   * @param {() => void} mayStart throws if it is not to go in any more
   * @returns {Promise<{ queued: { id: string } | null, addedFolder?: string, repeated: boolean }>} as `send` of messenger.mjs
   */
  async function say({ at: { hostId, sourceId }, ownerId }, { from, text, messageId, isOwners, addsFolder, ago }, mayStart) {
    const put = () => live.call(`host:${hostId}`, 'say', { sessionId: sourceId, from, text, messageId, isUnshared: true, mustClaim: true, ...(ago !== undefined && { ago }), ...(isOwners ? { own: true } : { isLetIn: true }) }, { mayStart, words: WORDS })
    let opened = null
    const answer = await put().catch(async (error) => {
      if (error.code !== 'closed' || !live.isOpen(`user:${ownerId}`)) throw error
      mayStart()
      opened = await open(ownerId, hostId, sourceId, addsFolder)
      return put()
    })
    return { queued: answer?.queued ? { id: answer.queued } : null, repeated: Boolean(answer?.repeated), ...(opened?.addedFolder && { addedFolder: opened.addedFolder }) }
  }

  /** As in messenger.mjs, of one that `say` brought there. @returns {Promise<{ hasArrived: boolean, lost?: string }>} */
  async function hasArrived(answerer, messageId) {
    const said = await ask(answerer, 'say.hasArrived', { messageId })
    return { hasArrived: said === true, ...(said?.lost && { lost: String(said.lost.toColleague) }) }
  }

  function open(ownerId, hostId, sessionId, addsFolder) {
    const key = `${hostId} ${sessionId} ${addsFolder}`
    const opening = openings.get(key) ?? live.call(`user:${ownerId}`, 'open', { hostId, sessionId, ...(addsFolder && { addsFolder }) })
      .catch((error) => {
        throw error.code === 'timeout' ? new Refusal(422, 'not_opened', `主人的 Orca 没有及时打开这个会话，${NOT_SENT}`) : error
      })
      .finally(() => openings.delete(key))
    openings.set(key, opening)
    return opening
  }
}
