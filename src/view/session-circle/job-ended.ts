/** Waits for a job of the worker's that was begun here, as what comes after a copy or an upload needs what came of it. */
import type { Job, Work } from '../../protocol'
import type { Needs } from './base'

type Waited = Extract<Work, { kind: 'share' | 'takeOver' }>

/** @returns the job as it ended, which is told once; null when it was not begun, or is gone without an end, as when this person left the team */
export async function jobEnded({ store, begin }: Pick<Needs, 'store' | 'begin'>, work: Waited): Promise<Job | null> {
  const isIt = ({ work: one }: Job) => (work.kind === 'share' ? one.kind === 'share' && one.sessionId === work.sessionId && one.hostId === work.hostId : one.kind === 'takeOver' && one.id === work.id && one.workspaceId === work.workspaceId)
  const look = () => store.get().jobs.findLast(isIt)
  if (!await begin(work)) return null
  const begun = look()
  if (begun?.state !== 'running') return begun ?? null
  return new Promise((resolve) => {
    const stop = store.watch(() => {
      const now = look()
      if (now?.state === 'running') return
      stop()
      resolve(now ?? null)
    })
  })
}
