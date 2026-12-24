/**
 * Whether the team stores a session by itself, shared or not: its repository is one of those the team's rules name. Such
 * a session stays on the server for its owner alone when it stops being shared; any other is deleted there. The server
 * decides the same way with the same function; every server has had these rules, so this needs no newer one.
 */
import { isCollected } from '../host/repository.mjs'
import type { Rules } from './protocol'
import type { Team } from './team'

/** Reads the rules as they are now. @returns says of a session on the server whether it is stored by itself */
export async function collecting(team: Team): Promise<(session: { sourceId?: string; remote: string }) => boolean> {
  const { repositories }: Rules = await team.link.call('GET', '/api/rules')
  return (session) => isCollected(session, repositories)
}
