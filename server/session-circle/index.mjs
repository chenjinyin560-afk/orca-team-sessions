/** That a session is shared with somebody is told to them (`inbox.mjs`), until they have looked at it. */

const BLOCK = 'session-circle'
const sharedKey = ({ id }) => `${BLOCK} shared ${id}`

/** What this block is made of, `blocks.mjs` says. @type {import('../blocks.mjs').Block} */
export const sessionCircle = {
  name: BLOCK,
  create({ store, inbox }) {
    const isAmong = (some, userId) => some.some((one) => one.userId === userId)
    return {
      routes: inbox.routes,
      /** Those who are chosen by name hear that they are now; the whole team does not hear of every session that is for everyone. */
      shared(session, before) {
        const { id, ownerId, title, visibility } = session
        const chosen = store.grantsOf(id)
        for (const { userId, role } of visibility === 'team' ? [] : chosen) {
          if (!isAmong(before, userId)) inbox.put(userId, { key: sharedKey(session), block: BLOCK, kind: 'shared', by: ownerId, sessionId: id, text: `把「${title}」共享给你${role === 'edit' ? '，你能看，也能发话' : ''}` })
        }
        for (const { userId } of before) if (!isAmong(chosen, userId)) inbox.done(sharedKey(session), userId)
      },
      /** They looked at it: that it is shared with them is no news any more. */
      opened(user, session) {
        if (inbox.has(sharedKey(session), user.id)) inbox.done(sharedKey(session), user.id)
      }
    }
  }
}
