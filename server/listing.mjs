/** What people get to see of sessions without opening them: the list, also of what a search found, and what it says about each. */
import { CLAUDE, isClaude, sourceOf } from '../host/agents.mjs'
import { knowsAgents, RANK } from './access.mjs'
import { pageSize } from './http.mjs'
import { excerpt } from './words.mjs'

/** Of every agent but Claude, as the kinds are looked for (`withoutAgents`). */
const ALL_OTHERS = '*'

/** @param {{ store: import('./store.mjs').Store }} server */
export function createListing({ store }) {
  return { list, projects, describe }

  /** Whoever's plugin knows of no other agent than Claude gets nothing of theirs. */
  function leftOut(user) {
    return knowsAgents(user) ? [] : [ALL_OTHERS]
  }

  /** What the list can be narrowed to: no project of which it would show nothing. */
  function projects(user) {
    return store.projectsFor(user.id, leftOut(user))
  }

  function list(user, { everyones, search: typed = '', ownerId, project, agent, running, limit }) {
    const search = typed.replace(/[\x00-\x1f]/g, ' ').trim()
    const found = store.listSessions({
      me: user.id, everyones: Boolean(everyones) && user.isAdmin, search, ownerId, project, agent,
      running: Boolean(running), withoutAgents: agent === CLAUDE.kind ? [ALL_OTHERS] : leftOut(user), limit: pageSize(limit) // whoever gets fewer than they asked for knows that there are no more
    })
    const items = search ? store.findItems(found.map(({ id }) => id), search) : new Map()
    return found.map((session) => {
      const item = items.get(session.id)
      return { ...describe(user, session), ...(item && { excerpt: excerpt(item, search) }) }
    })
  }

  /** Who may not open a session learns that it exists, but not what is in it. Its owner reads in the list, too, who of the chosen people may do what; whoever may write into it, whether its agent asks the owner first. */
  function describe(user, session) {
    const role = store.roleOf(user.id, session)
    const mine = role === 'owner'
    const { sourceId, hostId, version, keeperId, envMissing, preview, doing, mode, inChat, ...about } = session
    const { agent } = sourceOf(sourceId)
    const canEdit = RANK[role] >= RANK.edit
    return {
      ...about, agent, ...((inChat || !isClaude(agent)) && { inChat }), ...(role && { preview, doing }), mine, canOpen: role !== null, canEdit, ...(canEdit && mode && { mode }),
      ...(mine && { sourceId, hostId, envMissing, ...(session.visibility === 'people' && { grants: store.grantsOf(session.id) }) })
    }
  }
}
