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
  orca.panels.handle('jobs.dismiss', reading(async ({ id, takenBack }) => {
    await jobs.ready
    jobs.dismiss(id, takenBack)
    return null
  }))
  orca.panels.handle('jobs.stop', reading(async ({ id }) => {
    await jobs.ready
    jobs.stop(id)
    return null
  }))
}

/** For a request that waits until the work is done: what came of it, or why not. */
export async function finished<K extends Work['kind']>(jobs: Jobs, work: Extract<Work, { kind: K }>): Promise<Answer<WorkResult[K]>> {
  const { state, result, failure }: Job = await jobs.finish(work)
  return state === 'done' ? ok(result as WorkResult[K]) : failure!
}
