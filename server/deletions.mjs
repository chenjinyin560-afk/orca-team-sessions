/** Sessions that go away from the server: because someone deletes them, or because nobody used them for too long. */

const DAY = 86_400_000
/** How many of the sessions that one notice is about it names. */
const NAMED = 3

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, tell: Function, tellOf: Function, noteDeed: Function, callOff: Function,
 *   leaving: (session: object, byOwner: boolean) => void }} server `leaving` hears of each before it is gone, in the same step */
export function createDeletions({ store, live, tell, tellOf, noteDeed, callOff, leaving }) {
  return { remove, removeAs, tidy }

  /** @param {{ forGood: boolean, by?: string, why?: string }} how as for `deleteSession` */
  function remove(session, how = { forGood: true }) {
    callOff(session, '上传时这个会话被删除了')
    const audience = store.audienceOf(session)
    store.inOneStep(() => {
      leaving(session, !how.why && (how.by ?? session.ownerId) === session.ownerId)
      store.deleteSession(session, how)
    })
    const computers = store.hostsOf(session.ownerId)
    store.afterwards(() => computers.forEach(({ id }) => live.send(`host:${id}`, 'removed', { sharedId: session.id }))) // others know it, too
    tellOf(session, audience)
  }

  /** Its owner deletes it, or an administrator. */
  function removeAs(user, session) {
    if (session.ownerId !== user.id) noteDeed(user, `删除了 ${session.owner} 的会话「${session.title}」`, [aboutDeleting(session)], session)
    remove(session, { forGood: true, by: user.id })
  }

  function aboutDeleting(session) {
    const { to, whose } = whoLoses(session)
    return { to, text: session.ownerLeft
      ? `从服务器删除了 ${whose}会话「${session.title}」`
      : `从服务器删除了${whose}会话「${session.title}」。你电脑上的不受影响；以后不会自动存，要再给别人看可以重新共享` }
  }

  function tidy() {
    const { keepDays } = store.getRules()
    if (keepDays === 0) return
    const deleted = []
    for (const session of store.sessionsUnusedSince(Date.now() - keepDays * DAY)) {
      // What only was stored for its owner is still on their computer, and nobody else could open it.
      if (session.messages > 0 && session.visibility !== 'private') deleted.push({ title: session.title, ...whoLoses(session) })
      remove(session, { forGood: false, why: `${keepDays} 天没用，自动从服务器删除` })
    }
    tellUnused(deleted, keepDays)
  }

  /**
   * Whose loss it is when a session is deleted: its owner's. Once they have left, whoever has it now has no other copy
   * of it, nor have those it was shared with; what none of them could open is nobody's. Ask before it is gone.
   * @returns {{ to: string[], whose: string }}
   */
  function whoLoses(session) {
    const { id, ownerId, keeperId, owner, ownerLeft, visibility } = session
    if (ownerLeft) return { to: [keeperId, ...store.grantsOf(id).map(({ userId }) => userId)].filter((one) => store.roleOf(one, session)), whose: `${owner} 留下的` }
    return { to: [ownerId], whose: visibility === 'private' ? '你的' : '你共享的' }
  }

  /**
   * Tells people which sessions were deleted because nobody used them; once for all of someone's, as there can be hundreds.
   * @param {{ to: string[], whose: string, title: string }[]} deleted
   */
  function tellUnused(deleted, days) {
    const news = deleted.flatMap(({ to, ...one }) => [...new Set(to)].map((id) => ({ id, ...one })))
    for (const all of Map.groupBy(news, ({ id, whose }) => `${id} ${whose}`).values()) {
      const [{ id, whose, title }] = all
      const some = all.slice(0, NAMED).map((one) => `「${one.title}」`).join('')
      tell([id], 'notice', {
        text: all.length === 1 ? `${whose}会话「${title}」${days} 天没用，已经从服务器删除`
          : `${whose} ${all.length} 个会话 ${days} 天没用，已经从服务器删除：${some}${all.length > NAMED ? '等' : ''}`
      })
    }
  }
}
