/** All that the panel shows first, in one answer: it may ask only so often, so not once for each thing on screen. */
import type { Colleague, Filter, Person, Session, TeamView } from '../protocol'
import type { Computers } from '../computers'
import type { Team } from '../team'
import { reading } from './answers'
import type { Parts } from './parts'
import { queryFrom } from './session-requests'
import { forPanel } from './writing'

/** As many as the server lists at most: what is open has to be among them however long ago it was used. */
const MANY = 200
const ALL = 1_000

/** What the server says about a member; only newer ones say whether they are an administrator and have a computer connected. */
type User = Person & { isAdmin?: boolean; online?: boolean }

export function answerOpening({ orca, team, computers, jobs }: Parts): void {
  orca.panels.handle('panel.open', reading(async ({ filter }) => {
    await jobs.ready
    const view = team.status.me ? await reading(() => teamView(team, computers, filter))(undefined) : null
    // The server takes a while over the list. Who one is and what goes on are read after it: the panel takes all of an answer for what is so now.
    const { status } = team
    return { status, jobs: jobs.list(), team: status.me ? view : null }
  }))
}

/**
 * The team's list as it is filtered, every session that is open somewhere under the same person, project and agent, and who is
 * in the team. The members' numbers count what the one who asks may open, whatever the filter: the server lists nothing else.
 */
async function teamView(team: Team, computers: Computers, filter: Filter): Promise<TeamView> {
  const list = (wanted: Filter): Promise<Session[]> => team.link.call('GET', `/api/sessions?${queryFrom(wanted)}`)
  const { ownerId, project, agent } = filter
  const [reached, users, projects, listed, open, all] = await Promise.all([
    computers.reached(),
    team.link.call('GET', '/api/users') as Promise<User[]>, team.link.call('GET', '/api/projects') as Promise<string[]>,
    list(filter), list({ ownerId, project, agent, running: true, limit: MANY }), list({ limit: ALL })
  ])
  const people = users.map((user) => colleague(user, all.filter((session) => session.ownerId === user.id && session.canOpen)))
  const [sessions, active] = await Promise.all([listed, open].map((some) => forPanel(team, some, reached)))
  return { people, projects, sessions, active }
}

function colleague({ id, name, isAdmin, online }: User, sessions: Session[]): Colleague {
  const count = (states: Session['state'][]) => sessions.filter(({ state }) => states.includes(state)).length
  return {
    id, name, ...(typeof isAdmin === 'boolean' && { isAdmin }), ...(typeof online === 'boolean' && { online }),
    sessions: sessions.length, running: count(['working', 'starting']), waiting: count(['waiting'])
  }
}
