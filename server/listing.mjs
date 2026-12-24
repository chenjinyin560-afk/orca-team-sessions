/** What people get to see of sessions without opening them: the list, also of what a search found, and what it says about each. */
import { RANK } from './access.mjs'
import { pageSize } from './http.mjs'
import { excerpt } from './words.mjs'

/** @param {import('./store.mjs').Store} store */
export function createListing(store) {
  return { list, describe }

  function list(user, { everyones, search: typed = '', ownerId, project, running, limit }) {
    const search = typed.replace(/[\x00-\x1f]/g, ' ').trim()
    const found = store.listSessions({
      me: user.id, everyones: Boolean(everyones) && user.isAdmin, search, ownerId, project,
      running: Boolean(running), limit: pageSize(limit) // whoever gets fewer than they asked for knows that there are no more
    })
    const items = search ? store.findItems(found.map(({ id }) => id), search) : new Map()
    return found.map((session) => {
      const item = items.get(session.id)
      return { ...describe(user, session), ...(item && { excerpt: excerpt(item, search) }) }
    })
  }

  /** Who may not open a session learns that it exists, but not what is in it. */
  function describe(user, session) {
    const role = store.roleOf(user.id, session)
    const mine = role === 'owner'
    const { sourceId, hostId, version, keeperId, envMissing, preview, doing, ...about } = session
    return { ...about, ...(role && { preview, doing }), mine, canOpen: role !== null, canEdit: RANK[role] >= RANK.edit, ...(mine && { sourceId, hostId, envMissing }) }
  }
}
