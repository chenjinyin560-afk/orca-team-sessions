/**
 * Somebody is no longer in the team: what they shared goes from the server with them, in the same step in which they are
 * removed. It is the way that a session goes when its owner stops sharing it (`deletions.mjs`), so nothing is left of it here;
 * on their own computer it goes on, and so does what a colleague has taken over, which is a session of that colleague's.
 * Nothing of it comes back with them: they share it anew, or not.
 *
 * What a server from before had stored of theirs and nobody shares does not go: whoever removes them is not told of it, and it can be all
 * that is left of a session. Nobody can open it, and `clear-stored.mjs` lists it for whoever runs the server.
 *
 * What stayed of those whom a server until 0.2.0-beta.5 removed is not deleted by itself: whoever removed them read that it stays.
 */
import { Refusal } from './http.mjs'

/** Why nobody finds a session of theirs any more, for whoever wrote into it. The panel says the same of one that was open: see `goneWords` there. */
export const goneWith = (owner) => `${owner} 已不在团队，这个会话已经删掉`

/** Of one that is not there for somebody any more. @param {import('./store.mjs').Store} store @param {{ ownerId: string, owner: string }} session as it was */
export const whyGone = (store, { ownerId, owner }) => (store.findUser(ownerId)?.leftAt ? goneWith(owner) : '这个会话不再共享给你，或者已经从服务器删掉')

/**
 * @param {{ store: import('./store.mjs').Store, queues: ReturnType<typeof import('./queues.mjs').createQueues>, remove: ReturnType<typeof import('./deletions.mjs').createDeletions>['remove'],
 *   left: (userId: string, adminId: string) => void, goesToo: (userId: string) => { [what: string]: number | boolean } }} server `left`: what the blocks keep of them goes as well, and `goesToo` is how much that is, see `blocks.mjs`
 */
export function createLeaving({ store, queues, remove, left, goesToo }) {
  return { sharedBy, goesWith, requireRead, leaves }

  /** What goes with them: the same ones are counted before, and deleted then. */
  function sharedBy(userId) {
    return store.sessionsOf(userId).filter((session) => store.isShared(session))
  }

  /** How much would be deleted with them now: whoever is about to remove them reads that first. */
  function goesWith(userId) {
    return { sessions: sharedBy(userId).length, ...goesToo(userId) }
  }

  /**
   * It cannot be taken back, so whoever does it has read what goes. A plugin until 0.2.0-beta.5 asks whether to remove somebody whose
   * sessions stay, and says nothing of what it showed.
   * @param {{ id: string, name: string }} leaver still in the team @param {unknown} read what was read of `goesWith`
   */
  function requireRead({ id, name }, read) {
    if (!read || typeof read !== 'object') throw new Refusal(409, 'old_plugin', `先更新插件，再移除 ${name}。现在移除，他共享的会话会从服务器删掉，和这个窗口上写的不一样。更新以后，移除之前会写清楚删掉多少`)
    if (Object.entries(goesWith(id)).some(([what, much]) => read[what] !== much)) throw new Refusal(409, 'not_what_was_read', '会一起删掉的刚刚变了。上面是现在的数，看一眼再点')
  }

  /**
   * A part of the one step in which somebody is removed: where anything of it does not work, nothing of it is done, and they are in the team still.
   * @param {{ id: string, name: string }} leaver @param {{ id: string }} admin
   * @returns {number} how many sessions they had shared
   */
  function leaves({ id, name }, admin) {
    const [sessions, shared] = [store.sessionsOf(id), sharedBy(id)]
    sessions.forEach(queues.leavesBehind) // also in those that stay: one can have been shared once
    for (const session of shared) remove(session, { by: admin.id, why: `${name} 被移出团队，从服务器删除` })
    left(id, admin.id)
    // While their Orca still listens: what others wrote and waits there is not to go in, whatever becomes of the session here.
    store.afterwards(() => queues.personLeft(id))
    for (const session of sessions) store.afterwards(() => queues.goesWithOwner(session))
    return shared.length
  }
}
