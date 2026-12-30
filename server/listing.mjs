/** What people get to see of sessions without opening them: the list, also of what a search found, and what it says about each. */
import { CLAUDE, isClaude, sourceOf } from '../host/agents.mjs'
import { knowsAgents, RANK } from './access.mjs'
import { pageSize } from './http.mjs'
import { threadOf } from './thread.mjs'
import { excerpt } from './words.mjs'

/** Of every agent but Claude, as the kinds are looked for (`withoutAgents`). */
const ALL_OTHERS = '*'

/** @param {{ store: import('./store.mjs').Store, keepsWords: () => boolean, shelves: ReturnType<typeof import('./shelves/kept.mjs').createShelves> }} server `keepsWords`: what is written while the agent waits for its owner is kept here until they have decided (until-owner.mjs) */
export function createListing({ store, keepsWords, shelves }) {
  return { list, projects, describe, sharedAnew }

  /** Whoever's plugin knows of no other agent than Claude gets nothing of theirs. */
  function leftOut(user) {
    return knowsAgents(user) ? [] : [ALL_OTHERS]
  }

  /** What the list can be narrowed to: no project of which it would show nothing. */
  function projects(user) {
    return store.projectsFor(user.id, leftOut(user))
  }

  /** `shelved`: those that this person has in a group of their own, however long ago they were used. What they call one themselves is searched as well. */
  function list(user, { search: typed = '', ownerId, project, agent, running, shared, shelved, limit }) {
    const search = typed.replace(/[\x00-\x1f]/g, ' ').trim()
    const found = store.listSessions({
      me: user.id, search, ownerId, project, agent,
      running: Boolean(running), shared: Boolean(shared), ...(shelved && { among: shelves.among(user.id) }), called: search ? shelves.called(user.id, search) : [], withoutAgents: agent === CLAUDE.kind ? [ALL_OTHERS] : leftOut(user), limit: pageSize(limit) // whoever gets fewer than they asked for knows that there are no more
    })
    const items = search ? store.findItems(found.map(({ id }) => id), search) : new Map()
    const own = shelves.of(user.id)
    return found.map((session) => {
      const item = items.get(session.id)
      return { ...describe(user, session, own), ...(item && { excerpt: excerpt(item, search) }) }
    })
  }

  /** The session of this `thread`, as far as this person may see one: whoever has words for one that was not shared any more looks for it under the id that it has now. */
  function sharedAnew(user, thread) {
    const found = store.namesFor(user.id).find((one) => threadOf(one) === thread)
    return found && store.getSession(found.id)
  }

  /** Its owner reads in the list, too, who of the chosen people may do what; whoever may write into it, whether its agent asks the owner first. `note`, `shelf`: what this person calls it, and in which of their groups they have it. */
  function describe(user, session, own = shelves.of(user.id)) {
    const { note, shelf } = own(session)
    const role = store.roleOf(user.id, session)
    const mine = role === 'owner'
    const { sourceId, hostId, version, preview, doing, mode, inChat, noKey, ...about } = session
    const { agent } = sourceOf(sourceId)
    const canEdit = RANK[role] >= RANK.edit
    return {
      ...about, agent, thread: threadOf(session), ...(note && { note }), ...(shelf && { shelf }), ...((inChat || !isClaude(agent)) && { inChat }), ...(role && { preview, doing }), mine, canOpen: role !== null, canEdit, ...(canEdit && mode && { mode }), ...(canEdit && noKey && { noKey }),
      ...(canEdit && !mine && session.state === 'waiting' && keepsWords() && { keepsWords: true }),
      ...(mine && { sourceId, hostId, ...(session.visibility === 'people' && { grants: store.grantsOf(session.id) }) })
    }
  }
}
