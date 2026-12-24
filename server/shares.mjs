/** Takes in what computers say about sessions, and decides who may open them. */
import { cleanTextAgain } from '../host/clean.mjs'
import { repositoryName } from '../host/repository.mjs'
import { cleanedItems } from './cleaning.mjs'
import { oneOf, Refusal, text } from './http.mjs'
import { timeOf } from './store.mjs'

/** Uploading a long session takes a while. */
const SHARE_TIMEOUT = 115_000
/** `unknown`: of an agent that does not say whether it is open, when Orca has it nowhere. */
export const STATES = ['starting', 'working', 'idle', 'waiting', 'closed', 'unknown']
const UNFINISHED = '上传太慢或者中途断了。可以再试一次'
const PUSHED = ['before', 'never', 'nowhere', 'outside']

/**
 * What a computer counted in the folder of a session: files that are not committed, commits that no remote has, and
 * whether the branch was pushed (see `host/code.mjs`). null is what it could not count, which is not none. An older
 * program counts no commits, and says nothing of them.
 */
function codeFrom({ changed, unpushed, pushed }) {
  const count = (value) => (value === null ? null : Number(value) || 0)
  return { changed: count(changed), ...(pushed !== undefined && { unpushed: count(unpushed ?? null), pushed: PUSHED.includes(pushed) ? pushed : null }) }
}

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live,
 *   holders: ReturnType<typeof import('./holders.mjs').createHolders>, tell: Function, tellOf: Function, limit?: number,
 *   limits: ReturnType<typeof import('./limits.mjs').createLimits>, requireTaken: (sourceId: string) => void,
 *   shared: (session: object, before: { userId: string, role: 'view' | 'edit' }[], said: object, wasShared: boolean) => object, wants: (user: object, access: object) => void }} server `limit`: for how long a computer is waited for; `shared` hears each time that an owner decided who may open a session, with what they asked for and whether anybody could before, in the same step, and what it gives back goes to whoever shared it; `wants` throws what is wrong with what they ask for, before a computer is asked for the session */
export function createShares({ store, live, holders, tell, tellOf, limit = SHARE_TIMEOUT, limits, requireTaken, shared, wants }) {
  return { share, takeIn, settle, callOff, giveAccess, sharingSaidBy }

  /**
   * Asks a computer to share one of its sessions. For as long as its owner waits for this, and only
   * then, the computer can hand the session in: what does not work out leaves nothing behind. Who may open it is
   * what its owner says now: what they asked before, maybe of another computer that has the session, too, and that
   * is still uploading it, is not waited for any more.
   */
  async function share(user, hostId, params) {
    requireTaken(params.sessionId)
    wants(user, params.access ?? {})
    callOff({ ownerId: user.id, sourceId: params.sessionId }, '上传时你又共享了一次这个会话，以后来的那次为准')
    try {
      // `atOnce` tells the computer about `takeIn`; older servers do not have it.
      return await live.call(`host:${hostId}`, 'share', { ...params, atOnce: true }, { timeout: limit })
    } catch (error) {
      // A computer with an older program may have done it without being able to say so.
      const sharedId = error.code === 'timeout' && sharedAsWanted(user, params)
      if (sharedId) return { sharedId, removed: null, changed: null } // nobody heard what it left out and what it counted
      throw new Refusal(error.status, error.code, `没有共享成功：${error.code === 'timeout' ? UNFINISHED : error.message}`)
    }
  }

  /**
   * All of a session from the computer that was asked to share it. Its owner hears at once that it worked.
   * When another computer counts for the session, what is here from there is what others get to see. Cleaning it
   * takes a while: whether its owner still waits is what counts after that.
   * @returns {Promise<{ sharedId: string, isElsewhere: boolean, askAgain?: true }>} `askAgain`: as for `replace` in contents.mjs
   */
  async function takeIn(user, callId, body) {
    const behind = behindOf(body) // before what is in it is cleaned, which takes a while
    const isAsked = () => live.asked(callId)?.method === 'share'
    const items = isAsked() ? await cleanedItems(listFrom(body.items)) : []
    const call = live.asked(callId)
    if (!isAsked()) throw new Refusal(409, 'not_asked', '已经不需要共享这个会话了')
    const about = {
      ...aboutFrom({ ...body, hostId: call.channel.slice('host:'.length), sourceId: call.params.sessionId }),
      state: oneOf(body.state, STATES, 'state'), envMissing: Boolean(body.envMissing), inChat: Boolean(body.inChat), isRenamed: body.isRenamed === true, behind
    }
    if (items.length === 0) throw new Refusal(409, 'empty', '这个会话还没有内容')
    requireTaken(about.sourceId) // that can have been turned off since it was asked for
    const known = store.findSession(user.id, about.sourceId)
    const before = known ? store.audienceOf(known) : []
    const chosen = known ? store.grantsOf(known.id) : []
    const isElsewhere = Boolean(known) && !holders.mayHold(known, about.hostId, claimFrom(body))
    const askAgain = Boolean(known) && !isElsewhere && asksFirst.withContent(body) && store.bringsBack(known.id, items, about.hostId)
    // What its owner asked for along with that, as to give the work of it to somebody, is there as well, or none of it is.
    const { sharedId, ...more } = store.inOneStep(() => {
      const id = store.shareSession(user.id, about, { content: isElsewhere || askAgain ? null : { items, currentFrom: body.currentFrom, check: limits.checkSizes }, access: accessFrom(call.params.access, user) })
      if (askAgain) store.countsFrom(id, about)
      const session = store.getSession(id)
      const audience = store.audienceOf(session)
      tellOf(session, [...before, ...audience])
      tell(audience, 'items', { sessionId: id })
      return { ...shared(session, chosen, call.params.access, Boolean(known) && known.visibility !== 'private'), sharedId: id }
    })
    live.answer(callId, { value: { ...more, sharedId, removed: Number(body.removed) || 0, ...codeFrom(body) } })
    return { sharedId, isElsewhere, ...(askAgain && { askAgain }) }
  }

  /**
   * For whoever did not hear how sharing went: from now on it is no longer waited for, so what this
   * says stays true.
   */
  function settle(user, hostId, params) {
    end(({ channel, params: { sessionId } }) => channel === `host:${hostId}` && sessionId === params.sessionId, UNFINISHED)
    return { sharedId: sharedAsWanted(user, params) }
  }

  /** Its owner, or an administrator, decided something else about a session that is being shared: what comes last counts. */
  function callOff({ ownerId, sourceId }, why) {
    store.afterwards(() => end(({ channel, params }) => params.sessionId === sourceId && store.ownerOfHost(channel.slice('host:'.length)) === ownerId, why))
  }

  function end(matches, message) {
    live.end((call) => call.method === 'share' && matches(call), { code: 'not_shared', message })
  }

  function sharedAsWanted(user, { sessionId, access }) {
    const session = store.findSession(user.id, sessionId)
    if (!session) return null
    const inWords = ({ visibility, role, grants }) => JSON.stringify([visibility, role, grants.map((grant) => `${grant.userId} ${grant.role}`).sort()])
    return inWords({ ...session, grants: store.grantsOf(session.id) }) === inWords(accessFrom(access, user)) ? session.id : null
  }

  function giveAccess(session, wanted, user) {
    const [before, chosen] = [store.audienceOf(session), store.grantsOf(session.id)]
    const access = accessFrom(wanted, user)
    if (isWider(access, { ...session, grants: chosen })) requireTaken(session.sourceId, '现在只能给更少的人看，或者停止共享')
    store.inOneStep(() => {
      store.setAccess(session.id, access)
      const now = store.getSession(session.id)
      tellOf(session, [...before, ...store.audienceOf(now)])
      shared(now, chosen, wanted, session.visibility !== 'private')
    })
  }

  /**
   * What a program says that its owner decides just now: that a session is shared, and who may open it; older ones say
   * the second when they have brought all of it. Only an Orca speaks for its owner. A computer's login is no more than
   * that, and may be in other hands: it is heard while the owner asks that computer to share this session, and who may
   * open it then is what the owner asked for, whatever the computer says.
   * @returns {{ shared: boolean, access?: object }}
   */
  function sharingSaidBy(user, { hostId, sourceId, shared, access }) {
    if (!shared && !access) return { shared: false }
    if (user.kind === 'app') return { shared: true, access }
    const asked = live.askedFor(`host:${hostId}`, 'share', ({ sessionId }) => sessionId === sourceId)
    if (!asked) throw new Refusal(403, 'forbidden', '只有会话的主人能共享、能改给谁看，要在 Orca 里操作')
    return { shared: true, access: access && asked.access }
  }

  /** `role` is what the whole team may do; `grants` is for chosen people; `writers`: some of the whole team who may write as well. The dialog, where its owner decides for all of them at once, does not say these, which ends it. */
  function accessFrom({ visibility, role = 'view', grants = [], writers = [] } = {}, user) {
    const people = new Set(store.listUsers().map(({ id }) => id))
    const chosen = { people: grants, team: writers.map((userId) => ({ userId, role: 'edit' })) }[visibility] ?? []
    return {
      visibility: oneOf(visibility, ['private', 'people', 'team'], 'visibility'),
      role: oneOf(role, ['view', 'edit'], 'role'),
      grants: chosen
        .filter(({ userId }) => people.has(userId) && userId !== user.id)
        .map((grant) => ({ userId: grant.userId, role: oneOf(grant.role, ['view', 'edit'], 'role') }))
    }
  }
}

/** Whether anybody may do more by this than `before`; of those who come to the team later, too. */
function isWider(access, before) {
  const RANK = { view: 1, edit: 2 }
  // One of the whole team can have more than the others.
  const mayDo = ({ visibility, role, grants }, userId) => (visibility === 'private' ? 0 : Math.max(visibility === 'team' ? RANK[role] : 0, RANK[grants.find((one) => one.userId === userId)?.role] ?? 0))
  return [null, ...access.grants.map(({ userId }) => userId)].some((userId) => mayDo(access, userId) > mayDo(before, userId))
}

/** What a computer says about a session, besides its content. */
export function aboutFrom(body) {
  const about = Object.fromEntries(['hostId', 'sourceId', 'title', 'project'].map((key) => [key, text(body[key], key)]))
  for (const key of ['remote', 'branch', 'version']) about[key] = String(body[key] ?? '')
  about.remote = repositoryName(about.remote) // an older program says in which folder of its computer one is
  // An older program knows fewer ways in which a password is written, and the title is the first thing that someone said.
  return { ...about, title: cleanTextAgain(about.title), commit: commitFrom(body.commit), copiedFrom: body.copiedFrom ?? null, usedAt: Number(body.usedAt) || Date.now() }
}

export function commitFrom(value) {
  return /^[0-9a-f]{7,64}$/.test(value) ? value : ''
}

export function listFrom(value) {
  if (!Array.isArray(value)) throw new Refusal(400, 'bad_input', '会话内容不对')
  return value
}

/** How far the clock of the computer that sent this just now is behind the one here; none is known of a program from before, which does not say when it did. */
export const behindOf = ({ sentAt }) => Date.now() - (Number(sentAt) || Date.now())

/**
 * The server keeps what was left out of a session once: only the computer that had the project's `.env` could tell
 * what it was. A program that asks the server about that before it brings a session again is also one that says what
 * its content counts for (`claim`), and whether a `.env` was missing when it says what a session is at. The released
 * one does none of that, and what it brings does not take the place of what something was left out of.
 */
export const asksFirst = { withContent: (body) => Boolean(body.claim), withState: (body) => body.envMissing !== undefined }

/** What a computer says for its content to count; older programs only send the content. */
export function claimFrom({ items = [], claim }) {
  if (!claim) return { lastAt: timeOf(items.at(-1)) }
  return { lastAt: Number(claim.lastAt) || 0, settledAt: Number(claim.settledAt) || 0, state: oneOf(claim.state, STATES, 'state') }
}
