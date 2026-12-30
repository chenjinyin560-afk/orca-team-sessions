/** All that the panel shows first, in one answer: it may ask only so often, so not once for each thing on screen. */
import { ServerError } from '../../host/link.mjs'
import type { Colleague, Filter, Session, Shelf, TeamView } from '../protocol'
import type { Computers } from '../computers'
import type { Team } from '../team'
import { reading } from './answers'
import type { Parts } from './parts'
import { queryFrom } from './session-requests'
import { forPanel } from './writing'

/** As many as the server lists at most: what is open has to be among them however long ago it was used. */
const MANY = 200

export function answerOpening({ orca, team, computers, jobs, last }: Parts): void {
  orca.panels.handle('last.read', reading(({ those }) => last.look(those)))
  orca.panels.handle('panel.open', reading(async ({ filter }) => {
    await jobs.ready
    team.lookAgain()
    const view = team.status.me ? await reading(() => teamView(team, computers, filter))(undefined) : null
    // The server takes a while over the list. Who one is and what goes on are read after it: the panel takes all of an answer for what is so now.
    const { status } = team
    return { status, jobs: jobs.list(), team: status.me ? view : null }
  }))
}

/** The team's list as it is filtered, every session that is open somewhere under the same person, project and agent, and who is in the team. What is stored for its owner alone stands in 我的, and not among what the team sees. */
/** The server is an older one again, or has just turned them off, and that is not known here yet. */
function noneThere(error: unknown): undefined {
  if (!(error instanceof ServerError) || error.code !== 'no_route') throw error
}

async function teamView(team: Team, computers: Computers, filter: Filter): Promise<TeamView> {
  const list = (wanted: Filter): Promise<Session[]> => team.link.call('GET', `/api/sessions?${queryFrom({ ...wanted, shared: true })}`)
  const { ownerId, project, agent } = filter
  const hasShelves = Boolean(team.status.blocks?.includes('shelves'))
  const [reached, people, projects, listed, open, shelves, shelved] = await Promise.all([
    computers.reached(), team.link.call('GET', '/api/users') as Promise<Colleague[]>, team.link.call('GET', '/api/projects') as Promise<string[]>, list(filter), list({ ownerId, project, agent, running: true, limit: MANY }),
    hasShelves ? (team.link.call('GET', '/api/shelves') as Promise<Shelf[]>).catch(noneThere) : undefined, hasShelves ? list({ ownerId, project, agent, shelved: true, limit: MANY }) : []
  ])
  team.hasNames([...people.map(({ name }) => name), ...projects])
  const [sessions, active, inShelves] = await Promise.all([listed, open, shelved].map((some) => forPanel(team, some, reached)))
  return { people, projects, sessions, active, ...(shelves && { shelves, shelved: inShelves }) }
}
