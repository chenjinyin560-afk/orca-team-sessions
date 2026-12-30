/** The groups that this person puts the team's sessions into, and what they call one: the team server keeps both, for them alone. The list of the team brings them. */
import { changing } from '../worker/answers'
import type { WorkerPage } from '../worker/pages'
import { done } from '../worker/parts'

const at = (id: string, what = '') => `/api/shelves/${what}${encodeURIComponent(id)}`

export const shelves: WorkerPage = {
  name: 'shelves',
  answer({ orca: { panels }, team }) {
    panels.handle('shelves.make', changing(({ name, session }) => team.link.call('POST', '/api/shelves', { name, ...(session && { session }) })))
    panels.handle('shelves.name', changing(({ id, name }) => done(team.link.call('PUT', at(id), { name }))))
    panels.handle('shelves.order', changing(({ ids }) => done(team.link.call('POST', '/api/shelves/order', { ids }))))
    panels.handle('shelves.remove', changing(({ id }) => done(team.link.call('DELETE', at(id)))))
    panels.handle('shelves.put', changing(({ session, shelf }) => done(team.link.call('PUT', at(session, 'sessions/'), { shelf }))))
    panels.handle('shelves.note', changing(({ session, note }) => done(team.link.call('PUT', at(session, 'notes/'), { note }))))
  }
}
