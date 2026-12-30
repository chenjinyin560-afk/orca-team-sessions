/** What waits for this person at the server: the panel asks for it here, and the team server tells when there is something else. */
import type { WorkerPage } from '../worker/pages'
import { changing, reading } from '../worker/answers'
import { done } from '../worker/parts'

const INBOX = '/api/session-circle/inbox'

export const sessionCircle: WorkerPage = {
  name: 'session-circle',
  hear(type, _data, { tell }) {
    if (type === 'session-circle.inbox') tell('inbox')
  },
  answer({ orca: { panels }, team }) {
    panels.handle('session-circle.inbox', reading(() => team.link.call('GET', INBOX)))
    panels.handle('session-circle.away', changing(({ ids }) => done(team.link.call('POST', `${INBOX}/away`, { ids }))))
  }
}
