/** Brings a message to its session, also when the team server cannot be reached for a while. */
import { setTimeout as sleep } from 'node:timers/promises'
import { isAway, mayHaveArrived, ServerError, type ServerLink } from '../../host/link.mjs'
import type { Job } from '../protocol'
import { ASK_AFTER, isThere, PATIENCE, untilThere } from '../reach'

/** Said of a later try, these hold for the ones before it as well: the message is not in the session. */
const NOT_IN = ['working', 'taken_back', 'withdrawn', 'lost']
/** As long as that has not come back to a server that has only just started, it is tried this often. */
const TRIED_EVERY = 2_000

type Link = Pick<ServerLink, 'call'>
/** `to`: what the server calls the session, or its computer and its name there. `stands` hears what the message waits for, and nothing once it is simply on its way; `signal` ends the waiting. */
type How = { messageId: string; to: string; stands: (how: Pick<Job, 'waits' | 'away' | 'asks'>) => void; signal: AbortSignal }

/**
 * What did not get through is brought again once the server can be reached, however long that takes. All tries have the same
 * id. Of one that may have arrived, the server is asked first: only where it is sure not to put it in twice, it is brought
 * again, and its author hears that it is there. A server from before cannot be asked: then they are to look. Its author was
 * told that it goes by itself: so it also waits for the computer of the session, where that comes back to the server later
 * than this one. The server says for how long that is to be expected.
 * @param send one try, which is given up when its signal aborts
 * @throws what the last try did; where one before it may have arrived, that is `unsure`
 */
export async function bring<T extends { repeated?: boolean }>(link: Link, send: (signal: AbortSignal) => Promise<T>, { messageId, to, stands, signal }: How): Promise<T> {
  let mayBeThereSince: number | null = null
  let wasAway = false
  const isOnItsWay = () => stands(mayBeThereSince === null ? {} : { asks: true })
  const isAwayFrom = (which: 'server' | 'computer') => stands({ away: which, ...(mayBeThereSince === null && { waits: true }) })
  const asFarAsKnown = (error: ServerError) => (mayBeThereSince === null || NOT_IN.includes(error.code) ? error : new ServerError(422, 'unsure', error.message))
  for (let patience = PATIENCE; ;) {
    const began = Date.now()
    try {
      const sent = await tryOnce(link, send, patience, () => wasAway && isOnItsWay())
      return mayBeThereSince === null ? sent : { ...sent, repeated: false } // whoever wrote it has sent it once
    } catch (error) {
      if (wasAway && isNotBackYet(error as ServerError)) {
        isAwayFrom('computer')
        await sleep(TRIED_EVERY, undefined, { signal }).catch(() => {})
        if (signal.aborted) throw asFarAsKnown(error as ServerError)
        continue
      }
      if (!(error instanceof ServerError) || !isAway(error)) throw asFarAsKnown(error as ServerError)
      wasAway = true
      patience *= 2
      if (mayHaveArrived(error)) mayBeThereSince ??= began
      let isKnown: boolean | null
      do {
        isAwayFrom('server')
        if (!await untilThere(link, signal)) throw asFarAsKnown(error)
        isOnItsWay()
        isKnown = mayBeThereSince === null || await isKnownThere(link, { messageId, to, since: Date.now() - mayBeThereSince })
      } while (isKnown === null)
      if (!isKnown) throw new ServerError(422, 'unsure', '发的时候断网了，服务器也说不准它到了没有')
    }
  }
}

/** The server has only just started: the computer of the session, or the Orca that has to open it there, may only not have come back to it. */
const isNotBackYet = ({ reason }: ServerError & { reason?: string }) => reason === 'started'

/** Whether the server is sure not to put it in twice; null where it was gone again before it said. */
const isKnownThere = (link: Link, about: { messageId: string; to: string; since: number }): Promise<boolean | null> => (
  link.call('POST', '/api/messages/known', about).then(({ isKnown }) => isKnown, (error) => (isAway(error) ? null : false))
)

/** A connection that is dead says nothing for a long time, and whoever wrote the message is not to wait that long to hear of it. `takesLong`: it was not refused at once. */
async function tryOnce<T>(link: Link, send: (signal: AbortSignal) => Promise<T>, patience: number, takesLong: () => void): Promise<T> {
  const cut = new AbortController()
  const answer = send(cut.signal)
  const hasEnded = answer.then(() => true, () => true)
  while (!await Promise.race([hasEnded, sleep(ASK_AFTER, false, { ref: false })])) {
    takesLong()
    if (!await isThere(link, patience)) cut.abort()
  }
  return answer
}
