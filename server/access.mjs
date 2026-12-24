/** Who may do what with a session. */
import { Refusal } from './http.mjs'

export const RANK = { view: 1, edit: 2, owner: 3 }

/** @param {import('./store.mjs').Store} store */
export function createAccess(store) {
  return { existing, allowed }

  function existing(sessionId) {
    const session = store.getSession(sessionId)
    if (!session) throw new Refusal(404, 'not_found', '没有找到，可能已经停止共享')
    return session
  }

  /** @param {'view' | 'edit' | 'owner'} needed */
  function allowed(user, sessionId, needed) {
    const session = existing(sessionId)
    const role = store.roleOf(user.id, session)
    if (!role) throw new Refusal(404, 'not_found', '没有找到，可能已经停止共享')
    if (RANK[role] < RANK[needed]) throw new Refusal(403, 'forbidden', needed === 'edit' ? '你只能看这个会话' : '只有会话的主人能改')
    return session
  }
}
