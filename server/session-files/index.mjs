/**
 * The files of a session that is shared, for whoever may write into it: to be looked at, and to be given to it. What is asked for
 * goes through here to the computer of the session, and what it answers to whoever asked; neither is stored or written into the
 * log. Whoever may only read the session gets nothing. That is looked at three times: when they ask, once more when that computer
 * is about to read (it asks for that itself, see host/session-files/index.mjs), and before the answer is given, as its
 * owner can have stopped it at any moment. What a block is made of, `../blocks.mjs` says.
 */
import { FILE_CALLS } from '../../host/session-files/calls.mjs'
import { oneOf, Refusal } from '../http.mjs'

/** A piece of a file that is given to a session, as letters, and what is said of it. */
const MOST = 1024 * 1024
/** An Orca waits no longer for most of what it asks. */
const LIMIT = 25_000
/** What a program from before says of all that it does not know: see `Host.#answer`. */
const NOT_KNOWN_THERE = /^这个版本不认识/

/** @type {import('../blocks.mjs').Block} */
export const sessionFiles = { name: 'files', create }

/** @param {import('../blocks.mjs').Needs} needs */
function create({ live, access, features }) {
  return { routes: [['POST', '/api/sessions/:id/files', { kind: 'app', most: MOST }, ({ user, params, body }) => ask(user, params.id, body)]] }

  async function ask(user, id, { what, about }) {
    const method = `files.${oneOf(what, FILE_CALLS, 'what')}`
    const session = allowed(user, id)
    const mayStart = () => {
      access.requireStillIn(user)
      const now = allowed(user, id)
      if (now.hostId !== session.hostId) throw new Refusal(409, 'moved', `${session.owner} 换到另一台电脑上接着用这个会话了，再点一次`)
    }
    const value = await live.call(`host:${session.hostId}`, method, { ...Object(about), sessionId: session.sourceId, by: user.id, mustClaim: true }, { mayStart, timeout: LIMIT }).catch((error) => {
      if (NOT_KNOWN_THERE.test(error.message)) throw new Refusal(422, 'old_computer', `${session.owner} 的插件还是旧的，更新以后才能看文件、发文件`)
      if (error.code === 'offline') throw new Refusal(503, 'offline', `${session.owner} 的电脑没连上，现在看不了那里的文件`)
      if (['timeout', 'not_started'].includes(error.code)) throw new Refusal(422, 'timeout', `${session.owner} 的电脑没有及时回应，再试一次`)
      throw error
    })
    mayStart()
    return { value }
  }

  /** Whoever may write into it, and only while anybody may: with the sessions of its agent turned off nobody does. */
  function allowed(user, id) {
    const session = access.allowed(user, id, 'view')
    try {
      access.allowed(user, id, 'edit')
    } catch {
      throw new Refusal(403, 'only_read', `你只能看这个会话。要看它的文件，请 ${session.owner} 在共享设置里选“还能往里发话”`)
    }
    features.requireTaken(session.sourceId, '现在也看不了它的文件')
    return session
  }
}
