/** What people are told in the Orcas they have open. */
import { unasked } from './unasked.mjs'

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, log: (line: string) => void, changed: (sessionId: string) => void }} server `changed` hears of every session that something is told of */
export function createNotices({ store, live, log, changed }) {
  return { tell, tellOf, noteDeed, noteVisit }

  /**
   * What somebody did with a session of someone else: its owner sees it there, among those who came, also if they have
   * that on screen, and hears of it now. Not once the session is gone: it can go away meanwhile, and then there is nothing left that it could be about.
   * @param {'message' | 'takeover'} kind
   * @param {string} text what its owner hears
   * @param {string} [more] what is written down of it besides; never what was said
   */
  function noteVisit(user, session, kind, text, more) {
    if (session.ownerId === user.id || !store.getSession(session.id)) return
    if (store.findUser(user.id)) store.noteVisit(session, user.id, kind, more) // whoever writes from Feishu need not be in the team: then nobody came
    tellOf(session, [session.ownerId])
    tell([session.ownerId], 'notice', { text })
  }

  /**
   * Whatever an administrator does to others goes through here, so that it is always written down
   * and those it is about always hear it. Only an Orca that is open now hears it.
   * @param {{ id: string, name: string }} admin
   * @param {string} deed what the log says; the name stands before it
   * @param {{ to: string[], text: string }[]} told what each of them hears; it follows on `管理员 安 `
   * @param {{ id: string, title: string }} [session] the one it was done to, if it was one
   */
  function noteDeed(admin, deed, told, session) {
    store.note(admin.id, deed, session)
    for (const { to, text } of told) tell(to, 'notice', { text: `管理员 ${admin.name} ${text}` })
  }

  /** Tells those who can see a session that something about it changed. */
  function tellOf(session, audience = store.audienceOf(session)) {
    tell(audience, 'sessions', { ownerId: session.ownerId })
    store.afterwards(() => unasked(log, () => changed(session.id)))
  }

  function tell(userIds, type, data = {}) {
    store.afterwards(() => {
      for (const id of new Set(userIds)) live.send(`user:${id}`, type, data)
      if (type === 'items') unasked(log, () => changed(data.sessionId))
    })
  }
}
