/** Sessions that go away from the server: their owner stops sharing them, or somebody deletes them. */

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, tell: Function, tellOf: Function, noteDeed: Function, callOff: Function, deleted: (session: object) => void, leavesBehind: (session: object) => void }} server `deleted` hears of it in the same step; `leavesBehind` right before, while it is known who wrote what waits there, and what was said */
export function createDeletions({ store, live, tell, tellOf, noteDeed, callOff, deleted, leavesBehind }) {
  return { remove, removeAs }

  /** @param {{ by?: string, why?: string }} [how] as for `deleteSession` */
  function remove(session, how) {
    callOff(session, '上传时这个会话被删除了')
    const audience = store.audienceOf(session)
    store.inOneStep(() => {
      leavesBehind(session)
      store.deleteSession(session, how)
      deleted(session)
    })
    const computers = store.hostsOf(session.ownerId)
    store.afterwards(() => computers.forEach(({ id }) => live.send(`host:${id}`, 'removed', { sharedId: session.id }))) // others know it, too
    tellOf(session, audience)
  }

  /** Its owner deletes it, or an administrator. */
  function removeAs(user, session) {
    if (session.ownerId !== user.id) noteDeed(user, `删除了 ${session.owner} 的一个会话`, [aboutDeleting(session)]) // which one it was, its owner alone hears
    remove(session, { by: user.id })
  }

  function aboutDeleting({ ownerId, title }) {
    return { to: [ownerId], text: `从服务器删除了你共享的会话「${title}」。你电脑上的不受影响，要再给别人看可以重新共享` }
  }
}
