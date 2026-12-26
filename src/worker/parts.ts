/** What the worker is made of; each group of requests gets all of it. */
import type { OrcaWorkerApi } from 'orca/worker'
import type { Computers } from '../computers'
import type { QueueKeeper } from '../queue-keeper'
import type { OlderSessions } from '../older-sessions'
import type { HandToSession } from '../hands/hands'
import type { LastRead } from '../last-read'
import type { OrcaSessions } from '../orca-sessions'
import type { SessionOpener } from '../session-opener'
import type { Team } from '../team'
import type { WaitingInOrca } from '../waiting-in-orca'
import type { Jobs } from './jobs'

export type Parts = { orca: OrcaWorkerApi; team: Team; computers: Computers; older: OlderSessions; opener: SessionOpener; jobs: Jobs; queues: QueueKeeper; hands: HandToSession; sessions: OrcaSessions; waitingInOrca: WaitingInOrca; last: LastRead }

/** For requests whose answer says nothing. */
export async function done(work: Promise<unknown>): Promise<null> {
  await work
  return null
}
