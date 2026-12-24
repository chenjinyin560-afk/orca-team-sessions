/**
 * What a row of “我的” shows when it is unfolded: the folder of the session, what was said first and last in it, and the
 * model. Of a session on this computer nothing of that goes anywhere but to the panel; of one on another computer, the
 * program there says it, and it goes through the team server like the lists.
 */
import { aboutSession as aboutOwn } from '../host/about-session.mjs'
import { reads } from '../host/sessions.mjs'
import { agentOf, sourceIdOf } from './agents'
import { oldProgram } from './computers'
import type { AboutSession } from './protocol'
import type { Parts } from './worker/parts'

/** @returns null when nothing of ours can read the sessions of this agent */
export async function aboutSession(parts: Pick<Parts, 'team' | 'computers'>, { place, agent, sessionId }: { place: string; agent: string; sessionId: string }): Promise<AboutSession | null> {
  if (!reads(agent)) return null
  const id = sourceIdOf(agentOf(agent), sessionId)
  return place === 'local' ? aboutOwn(id) : aboutThere(parts, place, id)
}

async function aboutThere({ team, computers }: Pick<Parts, 'team' | 'computers'>, place: string, sessionId: string): Promise<AboutSession> {
  const { about } = await team.ask(await computers.hostIdAt(place), 'session.state', { sessionId, about: true })
  if (!about) throw oldProgram('还说不出会话的内容')
  return about
}
