/** Messages of which nobody knew whether they arrived: when their computer is asked, and what its answer changes. */
import { assert, test } from 'orca/testing'
import type { Delivery } from '../protocol'
import { Jobs, type Doers } from './jobs'
import { storageLikeOrcas } from './testing'
import { settlesUnsure } from './unsure'

const ENDS: Record<string, Delivery> = { 说不准: { outcome: 'unsure', why: '那台电脑断开了，不确定送到没有' }, 没送到: { outcome: 'not_sent', why: '那台电脑没连上' } }

/** The messages, each into the session of its name, and what the server was asked about them. */
async function scene(messages: [text: string, sessionId: string][], answer: (messageId: string) => unknown, { orca } = storageLikeOrcas()) {
  const jobs = new Jobs(orca, { say: async ({ text }: { text: string }) => ENDS[text] } as unknown as Doers, () => {})
  await jobs.ready
  messages.forEach(([text, id], nth) => jobs.begin({ kind: 'say', title: '修登录', id, text, messageId: `m${nth}` }))
  while (jobs.list().some(({ state }) => state === 'running')) await new Promise((resolve) => setTimeout(resolve, 0))
  const asked: string[] = []
  const link = {
    async call(_: string, path: string, { messageId }: { messageId: string }) {
      asked.push(`${path} ${messageId}`)
      return answer(messageId)
    }
  }
  return { jobs, asked, hears: settlesUnsure({ link: link as never }, jobs), states: () => jobs.list().map(({ state, result }) => `${state} ${(result as Delivery).outcome}`) }
}

test('something new in a session: its computer is asked once for all of it, and only about what nobody knows; what it had is no question any more', async () => {
  const { asked, hears, states } = await scene([['说不准', 's1'], ['说不准', 's2'], ['没送到', 's1'], ['说不准', 's1']], (messageId) => ({ hasArrived: messageId === 'm0' }))
  for (let nth = 0; nth < 5; nth++) void hears('s1')
  await new Promise((resolve) => setTimeout(resolve, 2_100))
  assert.deepEqual(asked, ['/api/sessions/s1/messages/arrived m0', '/api/sessions/s1/messages/arrived m3'])
  assert.deepEqual(states(), ['done sent', 'failed unsure', 'failed not_sent', 'failed unsure'])
  await hears()
  await new Promise((resolve) => setTimeout(resolve, 2_100))
  assert.deepEqual(asked.slice(2).map((one) => one.slice(-2)), ['m1', 'm3'], 'after the connection was gone, about all that is left')
})

test('a server from before, and one that is gone again: it stands as it did', async () => {
  const { asked, hears, states } = await scene([['说不准', 's1']], () => { throw Object.assign(new Error('没有这个接口'), { status: 404 }) })
  await hears('s1')
  await new Promise((resolve) => setTimeout(resolve, 2_100))
  assert.deepEqual([asked.length, states()], [1, ['failed unsure']])
})

test('Orca was closed while a message was on its way: the server is there before what was going on is read, and it is asked all the same', async () => {
  const kept = storageLikeOrcas()
  const before = new Jobs(kept.orca, { say: () => new Promise(() => {}) } as unknown as Doers, () => {})
  await before.ready
  before.begin({ kind: 'say', title: '修登录', id: 's1', text: '说不准', messageId: 'm0' })
  await new Promise((resolve) => setTimeout(resolve, 20)) // until that is written down
  const jobs = new Jobs(kept.orca, {} as Doers, () => {})
  const hears = settlesUnsure({ link: { call: async () => ({ hasArrived: true }) } as never }, jobs)
  assert.deepEqual(jobs.list(), [])
  await hears()
  assert.deepEqual(jobs.list().map(({ state, failure }) => [state, failure?.kind]), [['failed', 'unsure']])
  await new Promise((resolve) => setTimeout(resolve, 2_100))
  assert.deepEqual(jobs.list().map(({ state }) => state), ['done'])
})

test('one that had waited is asked about by the name that it had there: this Orca was closed as it was taken out', async () => {
  const jobs = new Jobs(storageLikeOrcas().orca, {} as Doers, () => {})
  await jobs.cameBack({ kind: 'say', title: '修登录', id: 's1', text: '再跑一遍', messageId: 'm1' }, { ok: false, kind: 'unsure', text: '不知道' }, 'card-1')
  const asked: [string, unknown][] = []
  const link = { call: async (_: string, path: string, body: unknown) => { asked.push([path, body]); return { fates: { 'card-1': { fate: 'withdrawn', why: '小李 停止了共享' } } } } }
  await settlesUnsure({ link: link as never }, jobs)()
  await new Promise((resolve) => setTimeout(resolve, 2_100))
  assert.deepEqual(asked, [['/api/sessions/s1/queue/fates', { ids: ['card-1'] }]])
  assert.deepEqual(jobs.list().map(({ result }) => (result as Delivery).outcome), ['not_sent'])
})
