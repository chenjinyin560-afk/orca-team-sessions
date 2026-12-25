/**
 * Messages of which nobody could say whether they arrived, as the connection broke in just that moment. Once something new
 * stands in that session, its computer can be reached, and is asked for each of them by its name. One that it has had is no
 * open question any more: it stands in the conversation, and need not stand under that as well. Of any other nothing is said:
 * its author looks and decides, as before. Of one that had waited in a queue, the server knows by the name that it had there.
 */
import type { ServerLink } from '../../host/link.mjs'
import type { Job, Work } from '../protocol'
import { isUnshared } from '../unshared'
import { Jobs } from './jobs'

/** What is new comes in many small pieces: they are asked about together. */
const AFTER = 2_000

type Unsure = Job & { work: Extract<Work, { kind: 'say' }> }
const isUnsure = (job: Job): job is Unsure => job.work.kind === 'say' && job.state === 'failed' && job.failure?.kind === 'unsure' && !isUnshared(job.work.id)

/** @returns hears in which session something is new; without an id, that it can have been in any */
export function settlesUnsure(team: { link: Pick<ServerLink, 'call'> }, jobs: Pick<Jobs, 'ready' | 'list' | 'hasArrived' | 'heardOf'>): (sessionId?: string) => Promise<void> {
  /** The messages about which it will be asked in a moment. */
  const soon = new Set<string>()

  async function ask(job: Unsure): Promise<void> {
    const { id, work: { id: sessionId, messageId, text } } = job
    soon.delete(id)
    if (!jobs.list().some((one) => one.id === id && isUnsure(one))) return
    const waited = Jobs.waitedAs(job)
    try {
      if (waited !== null) {
        const { fates } = await team.link.call('POST', `/api/sessions/${sessionId}/queue/fates`, { ids: [waited] })
        if (fates[waited]) return jobs.heardOf(waited, fates[waited])
      }
      const { hasArrived } = await team.link.call('POST', `/api/sessions/${sessionId}/messages/arrived`, { messageId, text })
      if (hasArrived === true) jobs.hasArrived(id)
    } catch {
      // A server from before has no answer to that; or it is away again, or the login gone: it stands as it did.
    }
  }

  return async (sessionId) => {
    await jobs.ready // as Orca starts, the server can be there before it is read what was going on when it was closed
    for (const job of jobs.list().filter(isUnsure)) {
      if (soon.has(job.id) || (sessionId !== undefined && job.work.id !== sessionId)) continue
      soon.add(job.id)
      setTimeout(() => void ask(job), AFTER).unref()
    }
  }
}
