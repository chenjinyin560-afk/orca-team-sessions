/** Who may do what with a session. */
import { isClaude, sourceOf } from '../host/agents.mjs'
import { KNOWS_AGENTS } from '../host/release.mjs'
import { Refusal } from './http.mjs'

export const RANK = { view: 1, edit: 2, owner: 3 }

/**
 * Whether whoever asks can be told of a session: a plugin from before there were other agents than Claude would show it as
 * one of Claude's, so for that one the others are not there.
 * @param {{ kind: string, can?: string[] }} user
 */
export const knowsAgents = ({ kind, can = [] }) => kind !== 'app' || can.includes(KNOWS_AGENTS)

/** @param {import('./store.mjs').Store} store */
export function createAccess(store) {
  return { existing, allowed, requireStillIn }

  /** Whoever asked can have signed out while somebody else did it: what comes back is for nobody then. @param {{ token: string }} user */
  function requireStillIn({ token }) {
    if (store.whoHas(token)?.hasLeft !== false) throw new Refusal(401, 'signed_out', '登录已失效，需要重新加入')
  }

  function existing(sessionId) {
    const session = store.getSession(sessionId)
    if (!session) throw new Refusal(404, 'not_found', '没有找到，可能已经停止共享')
    return session
  }

  /** @param {'view' | 'edit' | 'owner'} needed */
  function allowed(user, sessionId, needed) {
    const session = existing(sessionId)
    const role = isClaude(sourceOf(session.sourceId).agent) || knowsAgents(user) ? store.roleOf(user.id, session) : null
    if (!role) throw new Refusal(404, 'not_found', '没有找到，可能已经停止共享')
    if (RANK[role] < RANK[needed]) throw new Refusal(403, 'forbidden', needed === 'edit' ? '你只能看这个会话' : '只有会话的主人能改')
    return session
  }
}
