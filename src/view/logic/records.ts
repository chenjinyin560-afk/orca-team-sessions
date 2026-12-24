/**
 * One record for each session, whatever list it came from. A session of one's own is known by its owner and the name it
 * has in their files, from before it is shared and after: that name is the same on every computer that has the file, and
 * the server has one session for it. The computer is where it is, a field of the record. A colleague's session is known
 * under the name it has on the server. Lists hold only keys.
 */
import { CLAUDE } from '../../agents'
import type { Agent, Composer, Doing, Grant, ListedSession, NoWayIn, Preview, Role, Session, SessionDetails, SessionState, Visibility, Visit } from '../../protocol'

export type Rec = {
  key: string
  /** What the server calls it; null while it is only on a computer. */
  id: string | null
  /** Where it is in this person's own files: the name it has there, and the computer that the list read last told of; null for a colleague's, and for one that `isOnlyListed`. */
  own: { hostId: string; id: string } | null
  agent: Agent
  title: string
  owner: string
  ownerId: string
  mine: boolean
  ownerLeft: boolean
  project: string
  branch: string
  state: SessionState
  lastState?: SessionState
  disconnected: boolean
  updatedAt: number
  visibility: Visibility
  role?: Role
  canOpen: boolean
  canEdit: boolean
  preview?: Preview | null
  doing?: Doing | null
  messages?: number
  model?: string
  envMissing: boolean
  /** Only of one's own that is on the server: the team stores it by itself, so it stays there when it stops being shared. */
  collected?: boolean
  /** Only of one's own, once its owner asked: which colleagues may see it, and who came by. */
  grants?: Grant[]
  visits?: Visit[]
  /** What this person may write into it, as the worker says. */
  composer?: Composer
  /** Only of one's own that a computer has read: Orca can open it from here. */
  here?: boolean
  /** Only of one's own, once its page is open: why no message can get into it while it is closed. */
  noWayIn?: NoWayIn | null
  /** Only of one that `isOnlyListed`: the workspace in which Orca opens it; null when its folder is in none. */
  workspaceId?: string | null
  /** Only as “我的” lists it: a bot of Orca's ran it, and no person. */
  byBot?: boolean
}

export type Records = Record<string, Rec>

/**
 * No computer is in it: the server goes by one of its owner's computers at a time, and that one changes. Claude's go by
 * their name alone, as on the server; another agent is named with it, as two agents may use the same name.
 */
export const keyOfOwn = (ownerId: string, id: string, { kind }: Agent) => `${ownerId}/${kind === CLAUDE.kind ? '' : `${kind}:`}${id}`

/** The name that its agent gave a session of one's own, out of the key that was made of it. */
export const sessionIdOf = ({ key, ownerId, agent: { kind } }: Rec) => key.slice(ownerId.length + 1 + (kind === CLAUDE.kind ? 0 : kind.length + 1))

/** Only its owner is told where a session is in their files: the name it has there, and the computer that the server goes by. */
const ownOf = ({ mine, hostId, sourceId }: Session) => (mine && hostId && sourceId ? { hostId, id: sourceId } : null)

/** The name of the record: for one's own the same as in “我的”. */
export function keyOf(session: Session): string {
  const own = ownOf(session)
  return own ? keyOfOwn(session.ownerId, own.id, CLAUDE) : session.id
}

/** Every session on the server is Claude's. */
export function fromServer(session: Session): Rec {
  const { id, title, owner, ownerId, mine, ownerLeft = false, project, branch, state, lastState, disconnected = false, updatedAt, visibility, role, canOpen, canEdit, preview, doing, messages, model, envMissing = false, composer, here, noWayIn } = session
  return {
    key: keyOf(session), id, own: ownOf(session), agent: CLAUDE, title, owner, ownerId, mine, ownerLeft, project, branch,
    state, lastState, disconnected, updatedAt, visibility, role, canOpen, canEdit, preview, doing, messages, model, envMissing, composer, here, noWayIn
  }
}

/** A session as “我的” lists it. Its owner is whoever looks at the panel. */
export function fromOwn(session: ListedSession, me: { id: string; name: string }): Rec {
  const { id, hostId, agent, title, state, lastState, disconnected = false, updatedAt, project = '', branch = '', sharedId, visibility, role, envMissing = false, collected, preview, doing, messages, model, composer, workspaceId, here, byBot = false } = session
  return {
    key: keyOfOwn(me.id, id, agent), id: sharedId, own: hostId ? { hostId, id } : null, agent, title, owner: me.name, ownerId: me.id, mine: true, ownerLeft: false, project, branch,
    state, lastState, disconnected, updatedAt, visibility, role, canOpen: Boolean(sharedId), canEdit: Boolean(sharedId), preview, doing, messages, model, envMissing, collected, composer, workspaceId, here, byBot
  }
}

/** What the server tells the owner of a session alone, under the name that the record has here. */
export function fromDetails(before: Rec, details: SessionDetails): Rec {
  const { grants = [], visits = [], collected } = details
  return { ...fromServer(details), key: before.key, own: before.own, grants, visits, collected }
}

/** The server has it no longer: it is only on its computer, as before it was shared. */
const offServer = (rec: Rec): Rec => ({ ...rec, id: null, visibility: 'private', canOpen: false, canEdit: false, collected: undefined, grants: [], visits: [] })

/**
 * The server has the session of this name no longer, or not for this person. One of their own is only on its computer
 * then; a colleague's is nothing they know of any more, so no list that still holds its name shows it.
 */
export function withoutServer(records: Records, key: string): Records {
  const { [key]: rec, ...others } = records
  return rec?.own ? { ...others, [key]: offServer(rec) } : others
}

/**
 * Puts what was just read into the records. Two lists tell of a session of one's own: the server's, which goes by one of
 * its owner's computers, and that of each computer that has its file. The list that was read last counts for all it
 * says: what the session is called and is at, and where it is, for which the server names the computer it goes by and
 * a computer itself. What a list does not say stays as it was known: a computer does not say on which branch a session
 * is. Whether it is on the server, and what it was at when its computer went away, every list says.
 */
export function withRecords(records: Records, read: Rec[]): Records {
  const next = { ...records }
  for (const rec of read) {
    const before = next[rec.key]
    const said = Object.fromEntries(Object.entries(rec).filter(([, value]) => value !== undefined && value !== ''))
    next[rec.key] = before ? { ...before, ...said, id: rec.id, lastState: rec.lastState, own: rec.own ?? before.own } : rec
  }
  return next
}

/** Orca says that it is there, and nothing of ours has read it: it can be opened in Orca, and not be shared. */
export const isOnlyListed = ({ id, own }: Rec) => !id && !own

/** Shared with somebody, as “我的” groups them. */
export const isShared = ({ id, visibility }: Pick<Rec, 'id' | 'visibility'>) => Boolean(id) && visibility !== 'private'
