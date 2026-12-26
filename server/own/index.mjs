/**
 * One's own sessions on one's other computers, though they are on no server: to be read, to be copied to the computer that
 * one sits at, and to be written into. What is asked for goes through here from one Orca of a person to another one of
 * theirs, and is neither stored nor written into the log. Once they have signed out, nothing more is done for them, and
 * nothing that was still on its way is given to them. What a block is made of, `blocks.mjs` says.
 */
import { randomUUID } from 'node:crypto'
import { whyNotPrivately } from '../../host/seen-by.mjs'
import { Refusal, text } from '../http.mjs'
import { listFrom } from '../shares.mjs'

const NOT_SENT = '这条没有送进去'
/** Added to why a message did not get through. */
const WORDS = { notStarted: NOT_SENT, unsure: '不确定送到没有' }
const MAX_MESSAGE = 20_000
/** So many messages are asked after at once. */
const MOST_ASKED = 200

/** @type {import('../blocks.mjs').Block} */
export const own = { name: 'own', ownerCalls: ['own.items', 'own.about', 'own.handOut', 'own.copy'], claimed: ['own.copy'], create }

/** @param {import('../blocks.mjs').Needs} needs */
function create({ store, live, once }) {
  /** Computer and session -> how opening it goes: once, for all messages that come meanwhile. */
  const openings = new Map()
  return {
    routes: [
      ['POST', '/api/own/messages', { kind: 'app' }, ({ user, body }) => send(user, body)],
      ['POST', '/api/own/messages/arrived', { kind: 'app' }, ({ user, body }) => hasArrived(user, body)],
      ['POST', '/api/own/fates', { kind: 'app' }, ({ user, body }) => fates(user, body)]
    ]
  }

  function theirs(user, { hostId, sourceId }) {
    if (store.ownerOfHost(text(hostId, 'hostId')) !== user.id) throw new Refusal(404, 'no_host', '没有找到你的这台电脑')
    return text(sourceId, 'sourceId')
  }

  /**
   * As into a session that is on the server (messenger.mjs), but nobody else is told of it, and it does not stand in a list
   * of what waits. `queued`: it waits in a chat of Orca's there, under that name; what becomes of it, `fates` says.
   * `addsFolder`, `addedFolder`: see `send` in messenger.mjs.
   */
  async function send(user, { hostId, sourceId, text: typed, messageId, addsFolder, ago }) {
    const sessionId = theirs(user, { hostId, sourceId })
    const id = `${user.id} ${messageId ? text(messageId, 'messageId') : randomUUID()}`
    // Nobody else writes there, so that it need not say who did.
    const message = { sessionId, from: '', text: text(typed, 'text', MAX_MESSAGE), messageId: id, own: true, isUnshared: true, mustClaim: true, ...(Number.isFinite(ago) && { ago }) }
    const mayStart = () => {
      requireStillIn(user)
      requireStillPrivate(user, hostId, sessionId)
    }
    const say = () => live.call(`host:${hostId}`, 'say', message, { mayStart, words: WORDS })
    return once.pass(`${id} ${hostId} ${sessionId}`, async () => {
      let opened = null
      const answer = await say().catch(async (error) => {
        if (error.code !== 'closed') throw error
        live.requireOpen(`user:${user.id}`, error)
        mayStart()
        opened = await open(user, hostId, sessionId, addsFolder === true)
        return say()
      })
      return { repeated: Boolean(answer?.repeated), ...(answer?.queued && { queued: { id: answer.queued } }), ...(opened?.addedFolder && { addedFolder: opened.addedFolder }), ...(answer?.joined === true && { joined: true }) }
    })
  }

  /** Of one of which nobody said whether it got in: see `hasArrived` in messenger.mjs. */
  async function hasArrived(user, { hostId, sourceId, messageId }) {
    const [sessionId, id] = [theirs(user, { hostId, sourceId }), `${user.id} ${text(messageId, 'messageId')}`]
    if (once.hasArrived(`${id} ${hostId} ${sessionId}`)) return { hasArrived: true }
    const said = await live.call(`host:${hostId}`, 'say.hasArrived', { sessionId, messageId: id }).catch(() => false)
    requireStillIn(user)
    return { hasArrived: said === true, ...(said?.lost && { lost: String(said.lost.toOwner) }) }
  }

  /** What became of messages that waited in the chat of a session, by their names there, as whichever Orca of theirs has that chat says. */
  async function fates(user, { hostId, sourceId, ids }) {
    const sessionId = theirs(user, { hostId, sourceId })
    const asked = { hostId, sessionId, sharedId: `at ${hostId} ${sessionId}`, act: 'fates', ids: listFrom(ids).slice(0, MOST_ASKED).map(String) }
    const answer = await live.call(`user:${user.id}`, 'queue.act', asked)
    requireStillIn(user)
    return { fates: answer?.fates ?? {} }
  }

  function open(user, hostId, sessionId, addsFolder) {
    const key = `${hostId} ${sessionId}`
    const opening = openings.get(key) ?? live.call(`user:${user.id}`, 'open', { hostId, sessionId, ...(addsFolder && { addsFolder }) })
      .catch((error) => {
        throw error.code === 'timeout' ? new Refusal(422, 'not_opened', `你在那台电脑上的 Orca 没有及时打开这个会话，${NOT_SENT}`) : error
      })
      .finally(() => openings.delete(key))
    openings.set(key, opening)
    return opening
  }

  /**
   * It can have been shared since its owner wrote this, which was for nobody else: that is said, and nothing goes in. So it is
   * where another copy of the same session is shared: the team sees whichever of the two something was said in last.
   */
  function requireStillPrivate(user, hostId, sessionId) {
    const session = store.findSession(user.id, sessionId)
    if (!session) return
    const why = whyNotPrivately({ visibility: session.visibility, grants: store.grantsOf(session.id) }, { isThisOne: session.hostId === hostId, others: store.listUsers().length - 1 })
    if (why) throw new Refusal(409, 'shared_meanwhile', why)
  }

  /** The login can have ended between sending the message and typing it, or before the session is opened for that. */
  function requireStillIn(user) {
    const author = store.whoHas(user.token)
    if (!author || author.hasLeft) throw new Refusal(409, 'not_started', `发这条消息的登录已经失效，${NOT_SENT}`)
  }
}
