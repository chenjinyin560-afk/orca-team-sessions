/** What the panel asks about sessions on the team server: listing and reading them, sharing, writing into them, taking them over. */
import { ServerError } from '../../host/link.mjs'
import { collecting } from '../collected'
import { type Item, pageReader } from '../page'
import type { Filter, Session, SessionDetails } from '../protocol'
import { changing, reading } from './answers'
import { finished } from './job-requests'
import { done, type Parts } from './parts'
import { withSpeakers } from './speakers'
import { forPanel, withComposer } from './writing'

const PAGE = 80

export function answerSessions({ orca, team, computers, jobs }: Parts): void {
  const get = (path: string) => team.link.call('GET', path)
  const pageOf = pageReader()

  orca.panels.handle('sessions.list', reading(async (filter) => (await get(`/api/sessions?${queryFrom(filter)}`) as Session[]).map(withComposer)))
  orca.panels.handle('sessions.projects', reading(() => get('/api/projects')))
  orca.panels.handle('session.get', reading(async ({ id }) => {
    const details: SessionDetails | null = await get(`/api/sessions/${id}`).catch((error: unknown) => {
      if (error instanceof ServerError && error.status === 404) return null
      throw error
    })
    if (!details) return null
    const session = forPanel(details, await computers.reached())
    if (!session.mine) return session
    const { state, lastState, hostId, sourceId, composer } = session
    const isAsked = state === 'closed' && !lastState && hostId && sourceId && composer.kind !== 'none'
    const [collected, noWayIn] = await Promise.all([collecting(team), isAsked ? computers.noWayInto(hostId, sourceId) : null])
    return { ...session, collected: collected(details), noWayIn }
  }))
  orca.panels.handle('session.page', reading(async ({ id, before }) => {
    // One more than is shown tells whether there are older ones.
    const items: Item[] = await get(`/api/sessions/${id}/items?limit=${PAGE + 1}${before ? `&before=${before}` : ''}`)
    return withSpeakers(pageOf(id, before, items.slice(-PAGE), items.length > PAGE), () => get('/api/users'))
  }))
  orca.panels.handle('session.show', changing(({ hostId, sessionId, way }) => computers.show(hostId, sessionId, way)))
  // These three take long. They wait for the end here, for the panel of before; the new one begins them as jobs.
  orca.panels.handle('session.share', (input) => finished(jobs, { kind: 'share', title: '', ...input }))
  orca.panels.handle('session.setAccess', changing(({ id, access }) => done(team.link.call('PATCH', `/api/sessions/${id}`, access))))
  orca.panels.handle('session.remove', changing(({ id }) => done(team.link.call('DELETE', `/api/sessions/${id}`))))
  orca.panels.handle('session.say', (input) => finished(jobs, { kind: 'say', title: '', ...input }))
  orca.panels.handle('session.takeOver', (input) => finished(jobs, { kind: 'takeOver', title: '', ...input }))
}

export function queryFrom({ running, everyones, ...filter }: Filter): string {
  const wanted = Object.entries({ ...filter, running: running && 1, everyones: everyones && 1 })
  return String(new URLSearchParams(wanted.filter(([, value]) => value).map(([key, value]) => [key, String(value)])))
}
