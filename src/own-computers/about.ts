/** What the server knows of this person's computers besides whether they are connected: see server/my-computers. One from before has nothing to say. */
import type { Team } from '../team'

export const BLOCK = 'my-computers'
type About = { id: string; givenName: string | null; seenAt: number | null }

const hasBlock = (team: Team) => team.status.blocks?.includes(BLOCK) ?? false

export async function aboutComputers(team: Team): Promise<Map<string, About>> {
  const all: About[] = hasBlock(team) ? await team.link.call('GET', '/api/my-computers').catch(() => []) : []
  return new Map(all.map((one) => [one.id, one]))
}

export async function rename(team: Team, hostId: string, name: string): Promise<void> {
  await team.link.call('PUT', `/api/my-computers/${hostId}/name`, { name })
}
