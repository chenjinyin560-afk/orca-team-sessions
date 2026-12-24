/** What the panel asks about the things that take long: to begin one, what goes on, and that it has read what became of one. */
import type { Answer, Job, Work, WorkResult } from '../protocol'
import { ok, reading } from './answers'
import type { Jobs } from './jobs'
import type { Parts } from './parts'

export function answerJobs({ orca, jobs }: Parts): void {
  orca.panels.handle('jobs.list', reading(async () => {
    await jobs.ready
    return jobs.list()
  }))
  orca.panels.handle('jobs.start', reading(async (work) => {
    await jobs.ready
    return jobs.begin(work)
  }))
  orca.panels.handle('jobs.dismiss', reading(({ id, forget }) => {
    jobs.dismiss(id, forget)
    return null
  }))
}

/** For a request that waits until the work is done, as the panel of before asks: what came of it, or why not. */
export async function finished<K extends Work['kind']>(jobs: Jobs, work: Extract<Work, { kind: K }>): Promise<Answer<WorkResult[K]>> {
  const job: Job = await jobs.finish(work)
  // A message always has an answer that says how it went.
  if (job.state === 'done' || work.kind === 'say') return ok(job.result as WorkResult[K])
  return job.failure!
}
