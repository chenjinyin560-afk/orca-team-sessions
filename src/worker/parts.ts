/** What the worker is made of; each group of requests gets all of it. */
import type { OrcaWorkerApi } from 'orca/worker'
import type { Computers } from '../computers'
import type { SessionOpener } from '../session-opener'
import type { Team } from '../team'
import type { Jobs } from './jobs'

export type Parts = { orca: OrcaWorkerApi; team: Team; computers: Computers; opener: SessionOpener; jobs: Jobs }

/** For requests whose answer says nothing. */
export async function done(work: Promise<unknown>): Promise<null> {
  await work
  return null
}
