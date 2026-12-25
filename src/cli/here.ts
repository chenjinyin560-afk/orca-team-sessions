/** Where a command was called: in which session of which agent, and what that session was given. */
import { agentOf, sourceIdOf } from '../agents'
import type { Place } from '../hand-to-session'
import type { Agent, InOrca } from '../protocol'
import type { OrcaSessions } from '../orca-sessions'
import type { Parts } from '../worker/parts'
import type { Caller } from './asks'

/** `inOrca`: to open it there; only of one on this computer. */
export type Calling = { agent: Agent; id: string; sourceId: string; hostId: string | null; chat: string | null; inOrca: InOrca | null }

const DEFECT = /^(?:told of )?defect (.+)$/

export async function callingSession({ team, orca }: Pick<Parts, 'team' | 'orca'>, sessions: OrcaSessions, { from, hostId }: Caller): Promise<Calling | null> {
  const { chat = null, terminal, workspaceId = null } = from
  const called = (kind: string, id: string): Calling => {
    const agent = agentOf(kind)
    return { agent, id, sourceId: sourceIdOf(agent, id), hostId: hostId ?? team.hostId, chat, inOrca: hostId === null ? { workspaceId, agent: kind, sessionId: id } : null }
  }
  const [first, ...others] = from.sessions
  // An agent that was started by another one has the names of both: the one that Orca knows of is meant.
  if (first && others.length > 0 && hostId === null) {
    for (const one of from.sessions) if (await sessions.whereIs({ workspaceId, agent: one.agent, sessionId: one.id })) return called(one.agent, one.id)
  }
  if (first) return called(first.agent, first.id)
  if (!terminal || !workspaceId || hostId !== null) return null
  const { agents } = await orca.host.call('agents.list', { workspaceId }).catch(() => ({ agents: [] }))
  const found = agents.find((one) => one.terminalId === terminal && one.sessionId && one.agent)
  return found ? called(found.agent!, found.sessionId!) : null
}

/** The number of the defect that went into a session last; null when none did. */
export function defectOf({ hands }: Pick<Parts, 'hands'>, session: Calling | null): string | null {
  if (!session) return null
  const isThere = ([about, place]: [string, Place]) => DEFECT.test(about) && ('chat' in place ? place.chat === session.chat : place.session.sessionId === session.id && place.agent.kind === session.agent.kind)
  return DEFECT.exec(Object.entries(hands.places()).find(isThere)?.[0] ?? '')?.[1] ?? null
}
