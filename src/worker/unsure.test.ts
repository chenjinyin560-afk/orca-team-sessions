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
    async call(_: string, path: string, { messageId }: { messageId?: string } = {}) {
      if (messageId) asked.push(`${path} ${messageId}`)
      return answer(messageId!)
    }
  }
  const arrivedHere = async (sourceId: string, messageId: string) => {
    asked.push(`here ${sourceId} ${messageId}`)
    return answer(messageId) as never
  }
  return { jobs, asked, hears: settlesUnsure({ link: link as never, arrivedHere }, jobs), states: () => jobs.list().map(({ state, result }) => `${state} ${(result as Delivery).outcome}`) }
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

// Guards: the fourth round of exploring (12-25). What nobody knew stood there as that, for as long as he looked.
test('2 号: nobody has to do anything for it: it is asked again and again, and once Claude rests it is said that it did not get in, with why; or that it did', async () => {
  const OWNER = { mine: false, owner: '小李' }
  let nth = 0
  const { jobs, asked, hears, states } = await scene([['说不准', 's1']], (messageId) => (messageId === undefined ? OWNER : ++nth < 3 ? { hasArrived: false } : { hasArrived: false, lost: 'Claude 没有收到这句话，多半是它正好停下来问主人' }))
  await hears('s1')
  await new Promise((resolve) => setTimeout(resolve, 2_100))
  assert.deepEqual([asked.length, states()], [1, ['failed unsure']])
  jobs.dismiss(jobs.list()[0].id)
  await new Promise((resolve) => setTimeout(resolve, 10_200))
  assert.deepEqual(jobs.list().map(({ state, read, failure, result }) => [state, read, failure, result]), [['failed', undefined, { ok: false, kind: 'refused', text: 'Claude 没有收到这句话，多半是它正好停下来问 小李' }, { outcome: 'not_sent', why: 'Claude 没有收到这句话，多半是它正好停下来问 小李', isLost: true }]], 'its author reads that anew')
  const { length } = asked
  await new Promise((resolve) => setTimeout(resolve, 5_300))
  assert.equal(asked.length, length, 'and that is that')
})

test('2 号: the same of one’s own session that is on no server: its own computer is asked, without one', async () => {
  const { asked, hears, states } = await scene([['说不准', 'here s1']], () => ({ lost: { toOwner: 'Claude 没有收到这句话，多半是它正好停下来问你' } }))
  await hears()
  await new Promise((resolve) => setTimeout(resolve, 2_100))
  assert.deepEqual([asked, states()], [['here s1 m0'], ['failed not_sent']])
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
  const hears = settlesUnsure({ link: { call: async () => ({ hasArrived: true }) } as never, arrivedHere: async () => false }, jobs)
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
  await settlesUnsure({ link: link as never, arrivedHere: async () => false }, jobs)()
  await new Promise((resolve) => setTimeout(resolve, 2_100))
  assert.deepEqual(asked, [['/api/sessions/s1/queue/fates', { ids: ['card-1'] }]])
  assert.deepEqual(jobs.list().map(({ result }) => (result as Delivery).outcome), ['not_sent'])
})
