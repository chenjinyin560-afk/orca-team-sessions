/**
 * “我的” of one computer: one row for each session. Two lists tell of them: the plugin's own program on that computer
 * reads the files of the agents that it knows, and Orca lists the sessions of every agent on the computer it runs on. This is the
 * one place where the two are joined. It is in the worker, as the program on a computer cannot ask Orca.
 */
import { isBotRun, isClaude, nameOf, sourceIdOf, sourceOf } from './agents'
import type { Told } from './in-workspace'
import type { OrcaSession } from './orca-sessions'
import type { AgentList, ListedSession, OlderList, OwnSession, Session } from './protocol'
import type { Split } from './rewound'

/** A session as the program on a computer lists it. `folder`: where it began; a program from before it gave its owner those that are not shared does not say that. `inChat`: it is open in one of Orca's chats, as far as that program knows. */
export type FileSession = Omit<OwnSession, 'visibility'> & Split & { folder?: string; inChat?: boolean }
/** What the program on a computer says of the newest sessions there. `workspaces`: those of the Orca on that computer, if one runs there. `alsoHere`: what the server calls that very computer besides; a program that does not say it is one from before. The rest is as in `OwnList`. */
export type FromProgram = { sessions: FileSession[]; agents: string[]; others: Record<string, AgentList>; workspaces?: Told[]; alsoHere?: string[]; isOld?: true; allSince?: number }
/** What one says from before it read those of every agent. */
export type FromBefore = Pick<FromProgram, 'sessions' | 'agents' | 'allSince'> & { codex: AgentList }
/** A row, with what the program told of its file. */
export type Joined = ListedSession & Pick<FileSession, 'folder' | 'splitFrom'>
/**
 * `files`: what the program on the computer `hostId` lists. `untold`: sessions that it knows of and does not list here, so
 * that they are not to be taken from Orca, either. `shared`: this person's sessions on the server. `withSharing` adds to
 * a session how it is shared.
 */
export type Known = { hostId: string; files: FileSession[]; untold: string[]; shared: Session[]; withSharing(session: FileSession): OwnSession }

/** Orca says what its agent calls a session; the program and the server have the agent in the name, and so do the rows. */
const rowOf = ({ agent, id }: OrcaSession) => sourceIdOf(agent, id)

/**
 * Orca has a row for each file of most agents, and a session can have several: in two of its agent's homes, or in Windows
 * and in WSL. The one that was used last says how the session is now.
 */
function newestOfEach(listed: OrcaSession[]): Map<string, OrcaSession> {
  const oldestFirst = listed.toSorted((a, b) => a.updatedAt - b.updatedAt)
  const newest = new Map(oldestFirst.map((session) => [nameOf(session.agent.kind, session.id), session]))
  return new Map([...newest.values()].map((session) => [rowOf(session), session]))
}

/** Of one's own on the server: nobody else may open it. It is from when the server stored sessions by itself, or whoever it was shared with has left. */
export const isForNobody = ({ visibility, grants = [] }: Pick<Session, 'visibility' | 'grants'>): boolean => visibility === 'private' || (visibility === 'people' && grants.length === 0)

/**
 * A session that both lists have is the program's row, with all that can be done with it, and with what Orca alone knows:
 * in which workspace it opens it, whether it runs in a chat there, and of all agents but Claude what it is at. What only Orca lists can only be looked at, as nothing of ours has read
 * it; unless it is on the server: then a computer has read it, though not among its newest or not this one, and it opens
 * like any other. What it is at, and at which step, is what the server says then, as in every other list: Orca knows only
 * of what runs in it. What a bot ran, Orca's title says: the program calls such a session by its first words, which are
 * the bot's instructions.
 */
export function joined({ hostId, files, untold, shared, withSharing }: Known, listed: OrcaSession[]): Joined[] {
  const inOrca = newestOfEach(listed)
  const own = files.map((session): Joined => {
    const { agent } = sourceOf(session.id)
    const there = inOrca.get(session.id)
    // Claude Code notes what each session is at, and no other agent more than that a turn goes on: Orca knows it of those that it has open.
    const state = !isClaude(agent) && there && there.state !== 'unknown' ? there.state : session.state
    return { ...withSharing({ ...session, state, ...(there?.inChat !== undefined && { inChat: there.inChat }) }), agent, hostId: session.byProgram && !session.sharedId ? null : hostId, ...(there && { workspaceId: there.workspaceId }) }
  })
  const told = new Set([...files.map(({ id }) => id), ...untold])
  const others = [...inOrca].filter(([id]) => !told.has(id)).map(([id, session]): ListedSession => {
    const onServer = shared.find(({ sourceId }) => sourceId === id)
    if (!onServer?.hostId) return { ...session, id, sharedId: null, visibility: 'private', hostId: null }
    const { state, lastState, disconnected, doing } = onServer
    return { ...session, ...withSharing({ ...session, id, sharedId: onServer.id, state, lastState, disconnected, doing }), hostId: onServer.hostId }
  })
  // Stored by the server before it only took what is shared, and the file is gone here: its owner can still read it there, and delete it.
  const stored = shared.filter((one) => isForNobody(one) && one.hostId === hostId && !told.has(one.sourceId!) && !inOrca.has(one.sourceId!))
    .map(({ sourceId, id, title, updatedAt, project, branch, agent, state, model }): ListedSession => ({ ...withSharing({ id: sourceId!, sharedId: id, title, updatedAt, project, branch, state, model }), agent, hostId }))
  const bots = new Set(listed.filter(isBotRun).map(rowOf))
  return [...own, ...others, ...stored].map((row) => (bots.has(row.id) ? { ...row, byBot: true as const } : row)).toSorted((a, b) => b.updatedAt - a.updatedAt)
}

/**
 * What the program on a computer answers when it is asked for the sessions before a moment, and whose they can be. One from
 * before it could be asked that has no `older` in its answer, but the newest ones.
 */
export type OlderFromProgram = { older?: FileSession[]; agents: string[]; workspaces?: Told[]; alsoHere?: string[] }

/** The first `limit` of these, which are one batch. Two of the very same moment are not parted, as the next batch begins after the last moment of this one. */
export function batchOf(sessions: ListedSession[], limit: number): OlderList {
  const next = sessions.at(limit)
  return { sessions: sessions.slice(0, limit).filter(({ updatedAt }) => updatedAt !== next?.updatedAt), more: next !== undefined }
}
