/**
 * Messages of which nobody could say whether they arrived: the connection broke in just that moment, or Claude was still at work, or asked its
 * owner something, when they had gone to it and were not in the session yet. Their computer is asked for each of them by its name, a moment later and then again and again for a while,
 * and once more whenever something new stands in that session. One that it has had is no
 * open question any more: it stands in the conversation, and need not stand under that as well. Nor is one that surely is not there, once Claude rests: that can be sent again without a doubt. Of any other nothing is said:
 * its author looks and decides. Of one that had waited in a queue, the server knows by the name that it had there.
 */
import type { ServerLink } from '../../host/link.mjs'
import type { Delivery, Job, Work } from '../protocol'
import { unsharedIn } from '../unshared'
import type { Team } from '../team'
import { Jobs } from './jobs'
import { hasArrivedInOwn } from './own-words'
import type { FateSaid } from './waiting'
import { inTheirWords } from './work'

/** What is new comes in many small pieces: they are asked about together. */
const AFTER = 2_000
/** How often it is asked again, in the first minute and later, and for how long. After that, only what is new there says that it may be known by now. */
const [OFTEN, SELDOM, A_MINUTE, LASTS] = [5_000, 15_000, 60_000, 15 * 60_000]

type Said = Job & { work: Extract<Work, { kind: 'say' }> }
const isFailed = (job: Job): job is Said => job.work.kind === 'say' && job.state === 'failed'
const isUnsure = (job: Job): job is Said => isFailed(job) && job.failure?.kind === 'unsure'
/** On a computer that was very busy, one that was told not to have got in can have done so later. */
const isOpen = (job: Job): job is Said => isUnsure(job) || (isFailed(job) && (job.result as Delivery | undefined)?.isLost === true)

/** @returns hears in which session something is new, or that a message ended; without an id, that it can have been in any */
export function settlesUnsure(team: { link: Pick<ServerLink, 'call'> } & Pick<Team, 'arrivedHere'>, jobs: Pick<Jobs, 'ready' | 'list' | 'hasArrived' | 'isLost' | 'heardOf'>): (sessionId?: string) => Promise<void> {
  /** The messages about which it will be asked, and when. */
  const soon = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>()

  function askIn(wait: number, job: Said): void {
    const [before, at] = [soon.get(job.id), Date.now() + wait]
    if (before && before.at <= at) return
    clearTimeout(before?.timer)
    soon.set(job.id, { at, timer: setTimeout(() => void ask(job), wait).unref() })
  }

  async function ask(job: Said): Promise<void> {
    const { id, work: { id: sessionId, messageId, text } } = job
    soon.delete(id)
    const now = () => jobs.list().find((one): one is Said => one.id === id && isOpen(one))
    if (!now()) return
    const waited = Jobs.waitedAs(job)
    const own = unsharedIn(sessionId)
    try {
      if (waited !== null && !own) {
        const { fates } = await team.link.call('POST', `/api/sessions/${sessionId}/queue/fates`, { ids: [waited] })
        const said = fates[waited] as FateSaid | undefined
        if (said && (said.fate !== 'unknown' || said.isLost)) return jobs.heardOf(waited, said)
      }
      const { hasArrived, lost } = await (own ? hasArrivedInOwn(team, own, messageId) : team.link.call('POST', `/api/sessions/${sessionId}/messages/arrived`, { messageId, text }))
      if (hasArrived === true) return jobs.hasArrived(id)
      if (lost) return jobs.isLost(id, await inTheirWords(team, sessionId, lost))
      const still = now()
      const age = Date.now() - (still?.endedAt ?? 0)
      if (still && isUnsure(still) && age < LASTS) askIn(age < A_MINUTE ? OFTEN : SELDOM, still)
    } catch {
      // A server from before has no answer to that; or it is away again, or the login gone: it stands as it did.
    }
  }

  return async (sessionId) => {
    await jobs.ready // as Orca starts, the server can be there before it is read what was going on when it was closed
    for (const job of jobs.list().filter(isOpen)) if (sessionId === undefined || job.work.id === sessionId) askIn(AFTER, job)
  }
}
