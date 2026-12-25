/** Lets a person's computer go on with a session, and writes down that it does. */
import { isClaude, sourceOf } from '../host/agents.mjs'
import { wasCutForCompaction } from '../host/cut.mjs'
import { leftBehind, MARKS } from '../host/left-behind.mjs'
import { Refusal } from './http.mjs'

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, noteVisit: Function }} server */
export function createTakeovers({ store, live, noteVisit }) {
  return { takeOver, handOut, leftBehindIn, hasOldCuts }

  /** Asks a computer to write the session into its own files. Only when it says that it did, the session was taken over; that can be after this person was told that it took too long. */
  async function takeOver(user, hostId, session, params) {
    const noteIt = () => noteVisit(user, session, 'takeover')
    const answer = await live.call(`host:${hostId}`, 'takeover', params, { onLate: noteIt })
    noteIt()
    return answer
  }

  /**
   * The content, which the computer fetches while it is asked. Asked for a record, it leaves a file that an agent of any
   * kind can go on from, and is given with `everything` also what was said before the last compaction; else it makes a session of Claude's of whatever it gets, which only Claude's own can become. A
   * plugin that takes every session for one of Claude's does not know of records.
   */
  function handOut(user, session, { hostId, everything = false }) {
    const asked = live.askedFor(`host:${hostId}`, 'takeover', ({ sharedId }) => sharedId === session.id)
    const { agent } = sourceOf(session.sourceId)
    if (!isClaude(agent) && !asked?.record) throw new Refusal(409, 'other_agent', `这是 ${agent.name} 的会话，请先更新插件`)
    // A computer's login reads a session only while its owner asks for that from Orca.
    if (user.kind === 'host' && !asked) throw new Refusal(403, 'forbidden', '没有人让这台电脑接管这个会话')
    if (session.earlier === 'coming' && (everything === true || store.beginsInMind(session.id))) throw new Refusal(409, 'still_coming', '更早的对话还在传，传完才能接管。过一会儿再试')
    const items = store.currentItems(session.id)
    if (items.length === 0) throw new Refusal(409, 'empty', '这个会话还没有内容')
    if (items.every(({ begunAnew }) => begunAnew)) throw new Refusal(409, 'empty', '这个会话回到了开头，还没有接着说，现在没有内容可以接管。等它说了下一句再来')
    if (!asked) noteVisit(user, session, 'takeover') // nobody will say how it went
    else if (session.ownerId !== user.id) store.noteVisit(session, user.id, 'view') // they have it now, whatever becomes of the copy
    const { owner, title, remote, branch, commit, version } = session
    return { session: { owner, title, remote, branch, commit, version }, items, ...(everything === true && { earlier: store.currentItems(session.id, { earlier: true }) }) }
  }

  /** What whoever goes on with a session will not find in it. */
  function leftBehindIn(session) {
    return leftBehind(store.itemsWithMarks(session.id, MARKS))
  }

  /** Whether an older program brought only the beginning of something in it that this one would bring whole: its computer asks before it brings all of the session once more. */
  function hasOldCuts(session) {
    return store.itemsWithMarks(session.id, ['"t":"result"']).some(({ blocks }) => blocks.some(wasCutForCompaction))
  }
}
