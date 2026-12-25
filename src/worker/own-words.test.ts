/**
 * What this person writes into a session of theirs that is on no server: the way that it goes, that it is held back when
 * somebody else sees the session by then, and how it is found out what became of what waits. The numbers in brackets are
 * those of the reviews of 我的: W the first one, V the last.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { ServerError } from '../../host/link.mjs'
import type { Failure } from '../protocol'
import type { Asked, Done } from '../queue-keeper'
import { NoChatError, NotHereError } from '../queue-keeper'
import { fatesInOwn, sayInOwn } from './own-words'
import { WaitingMessages, type Said } from './waiting'

const [HERE, THERE] = [{ hostId: null, sourceId: 's' }, { hostId: 'h2', sourceId: 's' }]
const WORDS = { text: '私下的话', messageId: 'm1' }
const HOW = { timeout: 1_000 }
const closed = () => Object.assign(new Error('没开着'), { code: 'closed' })

/** This computer: `says` is what its program answers, one after the other; `why` a reason not to put it in any more. */
function play({ says = [undefined] as unknown[], why = [''] as string[] } = {}) {
  const did: unknown[] = []
  const team = {
    hostId: 'h1',
    async sayHere(...given: unknown[]) {
      did.push(['say', ...given])
      const answer = says.length > 1 ? says.shift() : says[0]
      if (answer instanceof Error) throw answer
      return answer
    },
    link: { async call(...asked: unknown[]) { did.push(asked.slice(0, 3)); return { repeated: false, queued: { id: 'q9' } } } }
  }
  const computers = { open: async (...where: unknown[]) => { did.push(['open', ...where]); return {} }, whyNotPrivately: async () => (why.length > 1 ? why.shift()! : why[0]!) }
  return { did, team: team as never, computers: computers as never }
}

test('into one on this computer they go without the server; into one on another, it passes them on (W: the words that nobody shared)', async () => {
  const here = play({ says: [{ queued: null }] })
  assert.deepEqual(await sayInOwn(here.team, here.computers, HERE, WORDS, HOW), { repeated: false })
  assert.deepEqual(here.did, [['say', 's', WORDS]])
  const there = play()
  assert.deepEqual(await sayInOwn(there.team, there.computers, THERE, WORDS, HOW), { repeated: false, queued: { id: 'q9' } })
  assert.deepEqual(there.did, [['POST', '/api/own/messages', { hostId: 'h2', sourceId: 's', addsFolder: true, ...WORDS }]], 'they are its owner’s, so a folder may be added to Orca for them')
})

test('the name under which one waits in a chat comes back, also for one that was sent before (W10: it was taken for sent)', async () => {
  const { team, computers } = play({ says: [{ queued: 'q1' }, { repeated: true, queued: 'q1' }] })
  assert.deepEqual(await sayInOwn(team, computers, HERE, WORDS, HOW), { repeated: false, queued: { id: 'q1' } })
  assert.deepEqual(await sayInOwn(team, computers, HERE, WORDS, HOW), { repeated: true, queued: { id: 'q1' } })
})

test('a closed one is opened first; whether it was shared meanwhile is asked before each try, and nothing goes in then (V2)', async () => {
  const opened = play({ says: [closed(), { queued: null }] })
  await sayInOwn(opened.team, opened.computers, HERE, WORDS, HOW)
  assert.deepEqual(opened.did, [['say', 's', WORDS], ['open', 'h1', 's', { isOwners: true }], ['say', 's', WORDS]])

  // Its folder was gone, and it goes on in another file: they go into that (9 号).
  const gone = () => Object.assign(new Error('文件夹不在了'), { code: 'folder_gone' })
  const moved = play({ says: [gone(), { queued: null }] })
  Object.assign(moved.computers, { open: async () => ({ goesOnIn: 'now' }) })
  assert.deepEqual(await sayInOwn(moved.team, moved.computers, HERE, WORDS, { timeout: 1_000 }), { repeated: false, goesOnIn: 'now' })
  assert.deepEqual(moved.did, [['say', 's', WORDS], ['say', 'now', WORDS]])

  const why = '这个会话已经共享给全团队，他们会看到这句，所以没有送进去'
  const isHeldBack = (error: unknown) => (error as ServerError).code === 'shared_meanwhile' && (error as ServerError).message === why
  const at = play({ why: [why] })
  await assert.rejects(sayInOwn(at.team, at.computers, HERE, WORDS, HOW), isHeldBack)
  assert.deepEqual(at.did, [])
  const meanwhile = play({ says: [closed(), { queued: null }], why: ['', why] })
  await assert.rejects(sayInOwn(meanwhile.team, meanwhile.computers, HERE, WORDS, HOW), isHeldBack)
  assert.deepEqual(meanwhile.did, [['say', 's', WORDS], ['open', 'h1', 's', { isOwners: true }]], 'it was shared while it was opened')
})

/** What became of messages, as Orca's queue here says it, or the server for one on another computer. */
const keeper = (answer: Done | Error) => {
  const asked: Asked[] = []
  return { asked, act: async (what: Asked) => { asked.push(what); if (answer instanceof Error) throw answer; return answer } }
}
test('what became of those that wait is asked of the chat here, or by way of the server; one that somebody took out in Orca comes back with that (W10)', async () => {
  const { team } = play()
  const queues = keeper({ fates: { a: 'in', b: 'withdrawn', c: 'waits', d: 'missing' } })
  assert.deepEqual(await fatesInOwn(team, queues, HERE, ['a', 'b', 'c', 'd']), {
    a: { fate: 'in', why: '' }, b: { fate: 'withdrawn', why: '在 Orca 里被删掉了' }, c: { fate: 'waits', why: '' }, d: { fate: 'unknown', why: '' }
  })
  assert.deepEqual(queues.asked, [{ hostId: 'h1', sessionId: 's', sharedId: 'here s', act: 'fates', ids: ['a', 'b', 'c', 'd'] }])
  const far = { hostId: 'h1', link: { call: async () => ({ fates: { a: 'in' } }) } } as never
  assert.deepEqual(await fatesInOwn(far, queues, THERE, ['a']), { a: { fate: 'in', why: '' } })
})

test('where no chat of this Orca has the session any more, nobody knows what became of it; while its computer cannot be reached, it is asked again later (V6)', async () => {
  const { team } = play()
  assert.deepEqual(await fatesInOwn(team, keeper(new NoChatError('没有')), HERE, ['a']), { a: { fate: 'unknown', why: '' } })
  await assert.rejects(fatesInOwn(team, keeper(new NotHereError('连不到')), HERE, ['a']), (error) => (error as NotHereError).code === 'not_here')
})

let waiting: WaitingMessages | null = null
afterEach(() => waiting?.stop())

test('of a message in one of these sessions the server is not asked under the name of the session, which it must not hear; it comes back when it did not go in (W10)', async () => {
  const storage: Record<string, unknown> = {}
  const orca = {
    storage: { keys: async () => Object.keys(storage), get: async (key: string) => storage[key] ?? null, set: async (key: string, value: unknown) => { storage[key] = value }, delete: async (key: string) => { delete storage[key] } }, log: () => {}
  }
  const [toServer, asked, back]: [unknown[], unknown[], [string, Failure][]] = [[], [], []]
  const link = { async call(...what: unknown[]) { toServer.push(what[1]); return { fates: {} } } }
  waiting = new WaitingMessages(orca as never, { link } as never, async ({ text }, failure) => back.push([text, failure]) > 0, async (own, ids) => {
    asked.push([own, ids])
    return { q1: { fate: 'withdrawn', why: '在 Orca 里被删掉了' }, q2: { fate: 'waits', why: '' } }
  })
  const say = (text: string, id: string): Said => ({ kind: 'say', title: '私下的', id, text, messageId: `m-${text}` })
  await waiting.ready
  await waiting.add(say('一', 'here s'), 'q1')
  await waiting.add(say('二', 'here s'), 'q2')
  await waiting.add(say('三', 'shared'), 'q3')
  await waiting.askAll()
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual(asked, [[{ hostId: null, sourceId: 's' }, ['q1', 'q2']]])
  assert.deepEqual(toServer, ['/api/sessions/shared/queue/fates'])
  assert.deepEqual(back, [['一', { ok: false, kind: 'refused', text: '它在排队时，在 Orca 里被删掉了，所以没有送进去' }]])
  assert.deepEqual(Object.keys(storage).toSorted(), ['waiting q2', 'waiting q3'])
})
