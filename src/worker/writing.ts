/**
 * Whether this person may write into a session, and why not: decided here, for every session the panel is told of, so
 * that the panel only puts it into words. A server from before says less about a session; what it does not say is not so.
 */
import { CLAUDE, isClaude, opensForWords } from '../agents'
import type { Agent, Composer, NoBox, Session, Unreachable } from '../protocol'
import type { Team } from '../team'

/** For the owner of a session whose folder was added to their Orca, as they wrote into it. */
export const addedWords = (folder: string) => `已把文件夹 ${folder} 加到 Orca`

type Asked = Pick<Session, 'agent' | 'mine' | 'canEdit' | 'state' | 'ownerLeft' | 'disconnected' | 'inChat'> & { byProgram?: boolean }

const none = (why: NoBox): Composer => ({ kind: 'none', why })

/**
 * No message reaches the session of someone who has left, or a computer that was disconnected, whatever was allowed
 * before. Into a terminal, words are only typed for Claude: a session of any other agent takes them where it is open in one
 * of Orca's chats, and one of Codex' that is not known to be open anywhere is opened in one for them. An agent that waits for its owner to allow a step takes nothing meanwhile, but what its owner writes into
 * one of those chats: there it waits in the queue, where in a terminal it would answer for them. What a program ran by
 * itself can be read, and nobody goes on with it there.
 * `isFar`: it is on a computer that Orca reaches over SSH or WSL, where it has no chats; that is known of one's own alone.
 * `unreachable`: the session is open, and Orca, which would have to put the words there, has it nowhere or twice.
 * `isBefore`: see `Team.isBeforeOwnWords`.
 */
export function composerOf({ agent, mine, canEdit, state, ownerLeft, disconnected, inChat, byProgram, isFar = false, unreachable, isBefore = false }: Asked & { unreachable?: Unreachable; isBefore?: boolean; isFar?: boolean }): Composer {
  if (ownerLeft) return none('left')
  if (disconnected) return none('disconnected')
  if (!mine && !canEdit) return none('view')
  if (byProgram) return none('program')
  if (!isClaude(agent) && !inChat) {
    if (!opensForWords(agent)) return none('agent')
    if (isFar) return none('far')
    if (state !== 'closed' && state !== 'unknown') return none('terminal')
  }
  if (unreachable) return none(unreachable) // also once a step is allowed
  if (state === 'waiting') return mine && inChat && !isBefore ? { kind: 'own', waits: true } : none('waiting')
  return { kind: mine ? 'own' : 'direct' }
}

/** What a server says of a session. The released one does not say of which agent it is: it has Claude's alone. */
type Told = Omit<Asked, 'agent'> & { agent?: Agent } & Pick<Session, 'hostId' | 'sourceId'>
export const withAgent = <S extends { agent?: Agent }>(session: S): S & { agent: Agent } => ({ ...session, agent: session.agent ?? CLAUDE })

/** Which of these sessions are open on this computer where Orca cannot put words into them, by their names there. The server names the computer of one's own sessions only. */
export const unreachableOf = (team: Pick<Team, 'hostId' | 'unreachable'>, sessions: Told[]): Promise<Map<string, Unreachable>> => (
  team.unreachable(sessions.filter(({ hostId, agent = CLAUDE }) => isClaude(agent) && hostId === team.hostId).map(({ sourceId = '', state }) => ({ id: sourceId, state })))
)

type Reaching = Pick<Team, 'hostId' | 'unreachable'> & Partial<Pick<Team, 'isBeforeOwnWords'>>

/** Each session as the server gives it, with what may be written into it. Of one that is open on this computer, Orca may have to say whether it has it. `reached`: see `forPanel`. */
export async function withComposers<S extends Told>(team: Reaching, sessions: S[], reached = new Set<string>()): Promise<(S & { agent: Agent; composer: Composer })[]> {
  const unreachable = await unreachableOf(team, sessions)
  return sessions.map(withAgent).map((session) => ({ ...session, composer: composerOf({ ...session, isBefore: team.isBeforeOwnWords, isFar: session.hostId !== team.hostId && reached.has(session.hostId ?? ''), unreachable: session.hostId === team.hostId ? unreachable.get(session.sourceId ?? '') : undefined }) }))
}

/**
 * What a worker adds for the panel to what the server says of sessions: what may be written into each and, of one's
 * own, whether Orca can open it from here. `reached`: see `Computers.reached`.
 */
export async function forPanel<S extends Told>(team: Reaching, sessions: S[], reached: Set<string>): Promise<(S & { agent: Agent; composer: Composer; here?: boolean })[]> {
  const known = await withComposers(team, sessions, reached)
  return known.map((session) => ({ ...session, ...(session.mine && { here: Boolean(session.hostId && reached.has(session.hostId)) }) }))
}
