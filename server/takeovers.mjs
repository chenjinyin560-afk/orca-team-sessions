/** Lets a person's computer go on with a session, and tells its owner once it does. */
import { Refusal, text } from './http.mjs'

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, noteVisit: Function }} server */
export function createTakeovers({ store, live, noteVisit }) {
  return { takeOver, handOut }

  /** Asks a computer to write the session into its own files. Only when it says that it did, the session was taken over; that can be after this person was told that it took too long. */
  async function takeOver(user, hostId, session, params) {
    const noteIt = () => note(user, session)
    const answer = await live.call(`host:${hostId}`, 'takeover', params, { onLate: noteIt })
    noteIt()
    return answer
  }

  /** The content, which the computer fetches while it is asked. */
  function handOut(user, session, { hostId, sourceId }) {
    // A computer's login reads a session only while its owner asks for that from Orca.
    const isAsked = live.askedFor(`host:${hostId}`, 'takeover', ({ sharedId }) => sharedId === session.id)
    if (user.kind === 'host' && !isAsked) throw new Refusal(403, 'forbidden', '没有人让这台电脑复制这个会话')
    const items = store.currentItems(session.id)
    if (items.length === 0) throw new Refusal(409, 'empty', '这个会话还没有内容')
    store.startPrivate(user.id, text(sourceId, 'sourceId'))
    if (!isAsked) note(user, session) // nobody will say how it went
    else if (session.ownerId !== user.id) store.noteVisit(session, user.id, 'view') // they have it now, whatever becomes of the copy
    const { owner, title, remote, branch, commit, version } = session
    return { session: { owner, title, remote, branch, commit, version }, items }
  }

  function note(user, session) {
    noteVisit(user, session, 'takeover', `${user.name} 复制了「${session.title}」`)
  }
}
