/**
 * One record for each session, whatever list it came from. A session of one's own is known by its owner and the name it
 * has in their files, from before it is shared and after: that name is the same on every computer that has the file, and
 * the server has one session for it. The computer is where it is, a field of the record. A colleague's session is known
 * under the name it has on the server. Lists hold only keys.
 */
import { isClaude, sourceOf } from '../../agents'
import { isOpen } from './states'
import type { Agent, Composer, Doing, Grant, InWorkspace, ListedSession, OpenAt, Preview, Role, Session, SessionDetails, SessionState, Space, Visibility } from '../../protocol'

export type Rec = {
  key: string
  /** What the server calls it; null while it is only on a computer. */
  id: string | null
  /** See `OwnSession`. */
  stored?: string
  /** See `Session`. */
  thread?: string
  /** Only of one's own that its computer gives to them: what it is asked for by while no server has it. */
  ownId?: string
  /** Where it is in this person's own files: the name it has there, and the computer that the list read last told of; null for a colleague's, and for one that `isOnlyListed`. */
  own: { hostId: string; id: string } | null
  agent: Agent
  title: string
  /** What this person calls it themselves, and in which of the team's groups it is (`../shelves/`); null: nothing, and none. */
  note?: string | null
  shelf?: string | null
  owner: string
  ownerId: string
  mine: boolean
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
  /** Only of a colleague's that this person may write into: see `Asking`. null: it is not known, also if it was before. */
  mode?: string | null
  messages?: number
  model?: string
  /** See `Session`. */
  earlier?: Session['earlier']
  /** Only of one's own: which colleagues may see it. */
  grants?: Grant[]
  /** Which of its owner's decisions these are, see `SessionDetails`; known only once they were asked for by name. */
  decision?: number
  /** What this person may write into it, as the worker says. */
  composer?: Composer
  /** Only of one's own that a computer has read: Orca can open it from here. */
  here?: boolean
  /** Only of one's own, once its page is open: why no message can get into it while it is closed. */
  /** See `Session`. */
  needsPlace?: boolean
  /** What its agent called it before its chat was rewound, or it was moved to another folder: it is the same session. */
  was?: string[]
  /** The key of what this one is by now. */
  goesOnAs?: string
  /** See `ListedSession`; null once it waits no longer. */
  waitsFrom?: number | null
  /** Only of one that runs in Orca, as “我的” lists it: in a chat there, or in a terminal. null: that is not known, also if it was before. */
  inChat?: boolean | null
  /** It is open now, and that in a terminal and not in a chat of Orca's. One that is closed is of neither kind: it can be opened as either. */
  inTerminal?: boolean
  /** Only of one that waits for its owner: where Orca has it open, if that is the way there. null: another one is, see `showing`. */
  isAt?: OpenAt | null
  /** Only of one that Orca lists: the workspace in which it opens it; null when its folder is in none. */
  workspaceId?: string | null
  /** Only as “我的” lists it: the workspace that it is in; null when it is in none, and not there when nobody says. */
  workspace?: InWorkspace | null
  /** See `ListedSession`. */
  space?: Space
  noWay?: ListedSession['noWay']
  /** Only as “我的” lists it: a bot of Orca's ran it, or another program, and no person. */
  byBot?: boolean
  byProgram?: boolean
  /** See `ListedSession`. */
  hasTwin?: boolean
  isBranch?: boolean
}

export type Records = Record<string, Rec>
/** What a session is read, written into and gone on with by, on the server or only on its computer; null for one that this panel can do nothing of that with. */
export const readAs = ({ id, ownId }: Pick<Rec, 'id' | 'ownId'>): string | null => id ?? ownId ?? null
/** Whether that is its name, or was before it was shared, or stopped being so. */
export const isCalled = ({ id, ownId }: Pick<Rec, 'id' | 'ownId'>, name: string): boolean => name === id || name === ownId
/** What it is called here: by what this person calls it, where they do. */
export const titleOf = ({ title, note }: Pick<Rec, 'title' | 'note'>): string => note || title
/** What a list holds of them. */
export const keysOf = (recs: Rec[]): string[] => recs.map(({ key }) => key)

/**
 * No computer is in it: the server goes by one of its owner's computers at a time, and that one changes. `id` is the name
 * that the session has on the server, shared or not: its agent is in it, as two agents may use the same name. `onlyOn`:
 * only of one that is not the one on the server, its computer: see own-keys.ts.
 */
export const keyOfOwn = (ownerId: string, id: string, onlyOn: string | null = null) => `${ownerId}/${id}${onlyOn === null ? '' : `${ON}${onlyOn}`}`
const ON = ' @'
/** The key of one's own session without its computer, which is the one that it has on the server. */
export const sharedKeyOf = (key: string) => key.split(ON)[0]

/** The name that its agent gave a session of one's own, out of the key that was made of it. */
export const sessionIdOf = ({ key, ownerId }: Rec) => sourceOf(sharedKeyOf(key).slice(ownerId.length + 1)).id

/** Only its owner is told where a session is in their files: the name it has there, and the computer that the server goes by. */
const ownOf = ({ mine, hostId, sourceId }: Session) => (mine && hostId && sourceId ? { hostId, id: sourceId } : null)

/** The name of the record: for one's own the same as in “我的”. */
export function keyOf(session: Session): string {
  const own = ownOf(session)
  return own ? keyOfOwn(session.ownerId, own.id) : session.id
}

export function fromServer(session: Session): Rec {
  const { id, thread, ownId, agent, title, note, shelf, owner, ownerId, mine, project, branch, state, lastState, disconnected = false, updatedAt, visibility, role, earlier, canOpen, canEdit, grants, preview, doing, mode, messages, model, composer, here, needsPlace } = session
  return {
    key: keyOf(session), id, thread, ...(ownId && { ownId }), own: ownOf(session), agent, title, note: note || null, shelf: shelf ?? null, owner, ownerId, mine, project, branch,
    state, inTerminal: isOpen(state) && !session.inChat, lastState, disconnected, updatedAt, visibility, role, earlier, grants, canOpen, canEdit, preview, doing, mode: mode ?? null, messages, model, composer, here, needsPlace
  }
}

/**
 * A session as “我的” lists it. Its owner is whoever looks at the panel. Which step it is at, only the server tells: of one
 * that is not there any more, what was known of that is over.
 */
export function fromOwn(session: ListedSession, me: { id: string; name: string }): Rec {
  const { id, hostId, agent, title, state, lastState, disconnected = false, updatedAt, project = '', branch = '', sharedId, stored, visibility, role, earlier, grants, preview, doing, messages, model, composer, workspaceId, workspace, space, here, byBot = false, byProgram, inChat, ownId, isAt, waitsFrom, hasTwin = false, noWay, was, isBranch } = session
  // For what one waits, 我的 does not always know, or not yet: that it does not say it, changes nothing.
  const step = doing ?? (state === 'waiting' ? undefined : null)
  return {
    key: keyOfOwn(me.id, id, session.onlyOn), id: sharedId, stored, ownId, own: hostId ? { hostId, id } : null, agent, title, owner: me.name, ownerId: me.id, mine: true, project, branch,
    state, inTerminal: isOpen(state) ? session.inChat === undefined ? undefined : !session.inChat : false, lastState, disconnected, updatedAt, visibility, role, earlier, grants, canOpen: Boolean(sharedId ?? ownId), canEdit: Boolean(sharedId), preview, doing: step, messages, model, composer, workspaceId, workspace, space, here, byBot, byProgram, inChat: inChat ?? null, isAt, waitsFrom, hasTwin, noWay, was, isBranch
  }
}

/** What the server tells the owner of a session alone, under the name that the record has here. */
export function fromDetails(before: Rec, details: SessionDetails): Rec {
  const { grants = [], decision } = details
  return { ...fromServer(details), key: before.key, own: before.own, grants, decision }
}

/** The server has it no longer: it is only on its computer, as before it was shared. */
const offServer = (rec: Rec): Rec => ({ ...rec, id: null, visibility: 'private', earlier: undefined, canOpen: rec.ownId !== undefined, canEdit: false, grants: [], decision: undefined })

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
 * a computer itself. What a list does not say stays as it was known. Whether it is on the server, or anything of it from
 * before, and what it was at when its computer went away, every list says. One that goes by another key by now is found by it: see `pointingToNow`.
 */
export function withRecords(records: Records, read: Rec[]): Records {
  const next = { ...records }
  for (const rec of read) {
    const before = next[rec.key]
    const said = Object.fromEntries(Object.entries(rec).filter(([, value]) => value !== undefined && value !== ''))
    next[rec.key] = before ? { ...before, ...said, id: rec.id, stored: rec.stored, lastState: rec.lastState, own: rec.own ?? before.own } : rec
  }
  return pointingToNow(next, read)
}

/**
 * What the server has under one name is one session. Where one of one's own is called something else by its agent than when it
 * was read before, as its chat was rewound or it was moved to another folder, it is known by two keys: the one from before
 * points to the one that was just read.
 */
function pointingToNow(records: Records, read: Rec[]): Records {
  const nowOf = new Map(read.flatMap((rec) => (rec.id && rec.own ? [[rec.id, rec] as const] : [])))
  for (const rec of Object.values(records)) {
    const now = rec.id ? nowOf.get(rec.id) : undefined
    if (!now || !rec.own || rec.own.id === now.own!.id) continue
    records[rec.key] = { ...rec, goesOnAs: now.key }
    if (records[now.key].goesOnAs) records[now.key] = { ...records[now.key], goesOnAs: undefined }
  }
  return records
}

/** Orca says that it is there, and nothing of ours has read it: it can be opened in Orca, and not be shared. */
export const isOnlyListed = ({ id, own }: Rec) => !id && !own

/** Whoever may open it can only read it, as its owner wants it so. */
export const isOnlyRead = ({ canEdit }: Rec) => !canEdit

/** What it is at, only Orca says, of what runs in it, and not when that has ended: Claude Code alone notes it in files that the plugin reads. */
export const isToldByOrca = (rec: Rec) => isOnlyListed(rec) || !isClaude(rec.agent)

/** Shared with somebody, as “我的” groups them. */
export const isShared = ({ id, visibility }: Pick<Rec, 'id' | 'visibility'>) => Boolean(id) && visibility !== 'private'
