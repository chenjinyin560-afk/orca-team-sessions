/**
 * “我的” of one computer: one row for each session. Two lists tell of them: the plugin's own program on that computer
 * reads Claude's files, and Orca lists the sessions of every agent on the computer it runs on. This is the one place where
 * the two are joined. It is in the worker, as the program on a computer cannot ask Orca.
 */
import { CLAUDE, isBotRun, nameOf } from './agents'
import type { OrcaSession } from './orca-sessions'
import type { ListedSession, OwnSession, Session } from './protocol'

/** A session as the program on a computer lists it. */
export type FileSession = Omit<OwnSession, 'visibility'>
/** `files`: what the program on the computer `hostId` lists. `shared`: this person's sessions on the server. `withSharing` adds to a session how it is shared. */
export type Known = { hostId: string; files: FileSession[]; shared: Session[]; withSharing(session: FileSession): OwnSession }

/**
 * Orca has a row for each file of most agents, and a session can have several: in two of its agent's homes, or in Windows
 * and in WSL. The one that was used last says how the session is now.
 */
function newestOfEach(listed: OrcaSession[]): OrcaSession[] {
  const oldestFirst = listed.toSorted((a, b) => a.updatedAt - b.updatedAt)
  return [...new Map(oldestFirst.map((session) => [nameOf(session.agent.kind, session.id), session])).values()]
}

/**
 * A session that both lists have is the program's row, with all that can be done with it. What Orca alone lists can only
 * be looked at, as nothing of ours has read it; unless it is on the server, which has Claude's sessions alone: then a
 * computer has read it, though not among its newest or not this one, and it opens like any other. What it is at, and at
 * which step, is what the server says then, as in every other list: Orca knows only of what runs in it. What a bot ran,
 * Orca's title says: the program calls such a session by its first words, which are the bot's instructions.
 */
export function joined({ hostId, files, shared, withSharing }: Known, listed: OrcaSession[]): ListedSession[] {
  const read = new Set(files.map(({ id }) => id))
  const isClaudes = ({ agent }: OrcaSession) => agent.kind === CLAUDE.kind
  const others = newestOfEach(listed).filter((session) => !(isClaudes(session) && read.has(session.id))).map((session): ListedSession => {
    const onServer = isClaudes(session) && shared.find(({ sourceId }) => sourceId === session.id)
    if (!onServer || !onServer.hostId) return { ...session, sharedId: null, visibility: 'private', hostId: null }
    const { state, lastState, disconnected, doing } = onServer
    return { ...session, ...withSharing({ ...session, sharedId: onServer.id, state, lastState, disconnected, doing }), hostId: onServer.hostId }
  })
  const bots = new Set(listed.filter(isBotRun).map(({ agent, id }) => nameOf(agent.kind, id)))
  const rows = [...files.map((session): ListedSession => ({ ...withSharing(session), agent: CLAUDE, hostId })), ...others]
  return rows.map((row) => (bots.has(nameOf(row.agent.kind, row.id)) ? { ...row, byBot: true as const } : row)).toSorted((a, b) => b.updatedAt - a.updatedAt)
}
