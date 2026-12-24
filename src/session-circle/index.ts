/** What people have to do with each other's sessions, at the worker: the panel asks for it here, and the team server tells when something waits for this person. */
import type { WorkerPage } from '../worker/pages'
import { changing, reading } from '../worker/answers'
import { done } from '../worker/parts'
import type { PassStep } from './protocol'

const BASE = '/api/session-circle'

export const sessionCircle: WorkerPage = {
  name: 'session-circle',
  hear(type, _data, { tell }) {
    if (type === 'session-circle.inbox') tell('inbox')
  },
  answer({ orca, team, tell }) {
    const call = (method: string, path: string, body?: object) => team.link.call(method, `${BASE}${path}`, body)
    /** For whoever did it: what they see of it is read anew. */
    const did = async <T>(work: Promise<T>): Promise<T> => {
      const value = await work
      tell('done')
      return value
    }
    const { panels } = orca
    panels.handle('session-circle.inbox', reading(() => call('GET', '/inbox')))
    panels.handle('session-circle.away', changing(({ ids }) => done(call('POST', '/inbox/away', { ids }))))
    panels.handle('session-circle.about', reading(({ id }) => call('GET', `/sessions/${id}`)))
    panels.handle('session-circle.wish', changing(({ id, text }) => did(done(call('POST', `/sessions/${id}/wish`, { text })))))
    panels.handle('session-circle.takeBackWish', changing(({ id, wish }) => did(done(call('DELETE', `/sessions/${id}/wishes/${wish}`)))))
    panels.handle('session-circle.answerWish', changing(({ id, wish, allow }) => did(call('POST', `/sessions/${id}/wishes/${wish}`, { allow }))))
    panels.handle('session-circle.remind', changing(({ id }) => did(done(call('POST', `/sessions/${id}/remind`)))))
    panels.handle('session-circle.setRole', changing(({ id, userId, role }) => did(done(call('PUT', `/sessions/${id}/people/${userId}`, { role })))))
    panels.handle('session-circle.tellAgain', changing(({ id, userId }) => done(call('POST', `/sessions/${id}/people/${userId}/tell-again`))))
    panels.handle('session-circle.write', changing(({ userId, ...words }) => done(call('POST', `/people/${userId}/words`, words))))
    panels.handle('session-circle.left', reading(() => call('GET', '/left')))
    panels.handle('session-circle.decideLeft', changing(({ id, what }) => done(call('POST', `/left/${id}`, { what }))))
    panels.handle('session-circle.closeNote', changing(({ id }) => done(call('DELETE', `/sessions/${id}/note`))))
    panels.handle('session-circle.passes', reading(() => call('GET', '/passes')))
    panels.handle('session-circle.pass', changing(({ id, ...passing }) => did(call('POST', `/sessions/${id}/pass`, passing))))
    panels.handle('session-circle.step', changing(({ id, step }: { id: string; step: PassStep }) => did(call('POST', `/passes/${id}/${step}`, step === 'take' && team.hostId ? { computer: team.hostId } : undefined))))
    panels.handle('session-circle.giveBack', changing(({ id, line, branch }) => did(done(call('POST', `/passes/${id}/give-back`, { line, branch })))))
  }
}
