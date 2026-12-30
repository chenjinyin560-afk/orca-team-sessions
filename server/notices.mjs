/** What people are told in the Orcas they have open. */
import { randomUUID } from 'node:crypto'

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, put: ReturnType<typeof import('./inbox.mjs').createInbox>['put'] }} server */
export function createNotices({ store, live, put }) {
  return { tell, tellOf, noteDeed, noteVisit }

  /**
   * What somebody did with a session of someone else is written down, and nobody is told: what a colleague says stands in the
   * session under their name. Not once the session is gone: it can go away meanwhile, and then there is nothing left that it could be about.
   * @param {'message' | 'takeover'} kind
   * @param {string} [more] what is written down of it besides; never what was said
   */
  function noteVisit(user, session, kind, more) {
    if (session.ownerId === user.id || !store.getSession(session.id) || !store.findUser(user.id)) return // whoever writes from Feishu need not be in the team: then nobody came
    store.noteVisit(session, user.id, kind, more)
  }

  /**
   * Whatever an administrator does to others goes through here, so that it is always written down
   * and those it is about always hear it: who has no Orca open, once they open it (`came` in inbox.mjs). Whoever is not in
   * the team any more reads why where one joins.
   * @param {{ id: string, name: string }} admin
   * @param {string} deed what the log says; the name stands before it. Every administrator reads it, so it does not say what a session is called
   * @param {{ to: string[], text: string }[]} told what each of them hears; it follows on `管理员 安 `
   */
  function noteDeed(admin, deed, told) {
    store.note(admin.id, deed)
    for (const { to, text } of told) {
      const words = `管理员 ${admin.name} ${text}`
      const kept = put(to.filter((id) => id !== admin.id), { key: `session-circle admin ${randomUUID()}`, block: 'session-circle', kind: 'admin', text: words, isNews: true })
      tell(to.filter((id) => !kept.includes(id)), 'notice', { text: words })
    }
  }

  /** Tells those who can see a session that something about it changed. */
  function tellOf(session, audience = store.audienceOf(session)) {
    tell(audience, 'sessions', { ownerId: session.ownerId })
  }

  function tell(userIds, type, data = {}) {
    store.afterwards(() => {
      for (const id of new Set(userIds)) live.send(`user:${id}`, type, data)
    })
  }
}
