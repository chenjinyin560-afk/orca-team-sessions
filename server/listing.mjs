/** What people get to see of sessions without opening them: the list, also of what a search found, and what it says about each. */
import { createHash } from 'node:crypto'
import { CLAUDE, isClaude, sourceOf } from '../host/agents.mjs'
import { knowsAgents, RANK } from './access.mjs'
import { pageSize } from './http.mjs'
import { excerpt } from './words.mjs'

/** Of every agent but Claude, as the kinds are looked for (`withoutAgents`). */
const ALL_OTHERS = '*'

/** What stays the same of a session when its owner stops sharing it, which deletes it here, and shares it anew. What it is called on their computer, nobody learns from it. */
const threadOf = ({ ownerId, sourceId }) => createHash('sha256').update(`${ownerId}\n${sourceId}`).digest('base64url').slice(0, 22)

/** @param {{ store: import('./store.mjs').Store, keepsWords: () => boolean }} server `keepsWords`: what is written while the agent waits for its owner is kept here until they have decided (until-owner.mjs) */
export function createListing({ store, keepsWords }) {
  return { list, projects, describe, sharedAnew }

  /** Whoever's plugin knows of no other agent than Claude gets nothing of theirs. */
  function leftOut(user) {
    return knowsAgents(user) ? [] : [ALL_OTHERS]
  }

  /** What the list can be narrowed to: no project of which it would show nothing. */
  function projects(user) {
    return store.projectsFor(user.id, leftOut(user))
  }

  function list(user, { search: typed = '', ownerId, project, agent, running, shared, limit }) {
    const search = typed.replace(/[\x00-\x1f]/g, ' ').trim()
    const found = store.listSessions({
      me: user.id, search, ownerId, project, agent,
      running: Boolean(running), shared: Boolean(shared), withoutAgents: agent === CLAUDE.kind ? [ALL_OTHERS] : leftOut(user), limit: pageSize(limit) // whoever gets fewer than they asked for knows that there are no more
    })
    const items = search ? store.findItems(found.map(({ id }) => id), search) : new Map()
    return found.map((session) => {
      const item = items.get(session.id)
      return { ...describe(user, session), ...(item && { excerpt: excerpt(item, search) }) }
    })
  }

  /** The session of this `thread`, as far as this person may see one: whoever has words for one that was not shared any more looks for it under the id that it has now. */
  function sharedAnew(user, thread) {
    const found = store.namesFor(user.id).find((one) => threadOf(one) === thread)
    return found && store.getSession(found.id)
  }

  /** Its owner reads in the list, too, who of the chosen people may do what; whoever may write into it, whether its agent asks the owner first. */
  function describe(user, session) {
    const role = store.roleOf(user.id, session)
    const mine = role === 'owner'
    const { sourceId, hostId, version, envMissing, preview, doing, mode, inChat, noKey, ...about } = session
    const { agent } = sourceOf(sourceId)
    const canEdit = RANK[role] >= RANK.edit
    return {
      ...about, agent, thread: threadOf(session), ...((inChat || !isClaude(agent)) && { inChat }), ...(role && { preview, doing }), mine, canOpen: role !== null, canEdit, ...(canEdit && mode && { mode }), ...(canEdit && noKey && { noKey }),
      ...(canEdit && !mine && session.state === 'waiting' && keepsWords() && { keepsWords: true }),
      ...(mine && { sourceId, hostId, envMissing, ...(session.visibility === 'people' && { grants: store.grantsOf(session.id) }) })
    }
  }
}
