/** What the worker keeps of what it did, for whoever opens the panel later. */
import type { OrcaWorkerApi } from 'orca/worker'
import { assert, test } from 'orca/testing'
import type { Job, Work } from '../protocol'
import { Jobs, type Doers } from './jobs'

const HOUR = 3_600_000
const say = (text: string): Work => ({ kind: 'say', title: '修登录', id: 's1', text, messageId: text })
const failed = (id: string, work: Work, hoursAgo: number, more: Partial<Job> = {}): Job => (
  { id, about: id, work, startedAt: 1, state: 'failed', endedAt: Date.now() - hoursAgo * HOUR, failure: { ok: false, kind: 'refused', text: '对方的电脑没连上' }, ...more }
)

/** The worker's jobs after Orca was opened again, with what was written down before. */
async function reopened(kept: Job[], doers: Partial<Doers> = {}): Promise<{ jobs: Jobs; written: () => Job[] | null }> {
  let written: Job[] | null = kept
  const storage = { get: async () => written, set: async (_: string, jobs: Job[]) => void (written = jobs), delete: async () => void (written = null) }
  const jobs = new Jobs({ storage, log: () => {} } as unknown as OrcaWorkerApi, doers as Doers, () => {})
  await jobs.ready
  return { jobs, written: () => written }
}

test('a message that did not arrive is there with its words until its author has decided about it, however long that takes', async () => {
  const old = [failed('message', say('写了很久的一段话'), 24 * 9), failed('taken back', say('改过的'), 24 * 9, { read: true }), failed('computer', { kind: 'connect', title: '开发机', place: 'ssh:box' }, 24 * 9), failed('computer today', { kind: 'connect', title: '开发机', place: 'ssh:b' }, 2)]
  const { jobs } = await reopened(old)
  assert.deepEqual(jobs.list().map(({ id }) => id), ['message', 'computer today'])
  jobs.dismiss('message', true)
  assert.deepEqual(jobs.list().map(({ id }) => id), ['computer today'])
})

test('nor do the many things that were done since take its place', async () => {
  const { jobs, written } = await reopened([failed('message', say('写了很久的一段话'), 1)], { connect: async () => null })
  for (let nth = 0; nth < 40; nth++) {
    const { id } = jobs.begin({ kind: 'connect', title: '开发机', place: `ssh:${nth}` })
    for (let tries = 0; tries < 200 && jobs.list().some((job) => job.id === id && job.state === 'running'); tries++) await new Promise((resolve) => setTimeout(resolve, 1))
  }
  assert.equal(jobs.list().filter(({ state }) => state === 'done').length, 30)
  assert.deepEqual([jobs.list()[0].id, written()![0].id], ['message', 'message'])
})
