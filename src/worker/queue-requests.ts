/** What the panel asks about the messages that wait to get into a session; and what the server asks of the Orca that has them. */
import { ServerError } from '../../host/link.mjs'
import type { QueueDone } from '../protocol'
import type { Asked, Which } from '../queue-keeper'
import { changing, reading } from './answers'
import type { Parts } from './parts'

/** What the server says when a message is not there any more as this person saw it: that is an answer, and their words go somewhere else. */
const LOST: Record<string, 'gone' | 'changed'> = { gone: 'gone', removed: 'gone', changed: 'changed' }

export function answerQueues({ orca, team }: Parts): void {
  orca.panels.handle('session.queue', reading(({ id }) => team.link.call('GET', `/api/sessions/${id}/queue`)))
  orca.panels.handle('session.queueAct', changing(async ({ id, act, ...what }): Promise<QueueDone> => {
    const { entry, ...how } = 'entry' in what ? what : { ...what, entry: undefined }
    return team.link.call('POST', `/api/sessions/${id}/queue/acts`, { act, id: entry, ...how }).catch((error: unknown) => {
      const lost = error instanceof ServerError ? LOST[error.code] : undefined
      if (!lost) throw error
      return { lost, text: (error as Error).message }
    })
  }))
}

/** The server answers this at once, or not at all. */
export const CLAIM_LIMIT = 10_000

/** @returns whether it was a question about queues */
export const isAboutQueues = (method: string): boolean => method === 'queue.follow' || method === 'queue.act'

export function answerAboutQueue({ queues, team }: Pick<Parts, 'queues' | 'team'>, method: string, params: object, callId: string): Promise<unknown> {
  if (method === 'queue.follow') return queues.follow(params as Which & { lasts: number })
  return queues.act(params as Asked, (card) => team.link.call('POST', `/api/calls/${callId}/claim`, { ...(card && { card }) }, { timeout: CLAIM_LIMIT }))
}
