/** What becomes of this person's messages that wait: none is lost without a word, whoever was away when it happened. */
import { afterEach, assert, test } from 'orca/testing'
import type { Failure } from '../protocol'
import { WaitingMessages, type FateSaid, type Said } from './waiting'

const say = (text: string, id = 's1'): Said => ({ kind: 'say', title: '修登录', id, text, messageId: `m-${text}` })
let last: WaitingMessages | null = null
afterEach(() => last?.stop())

function play({ storage = {} as Record<string, unknown>, fates = {} as Record<string, FateSaid>, isAway = false } = {}) {
  const back: [text: string, failure: Failure][] = []
  const asked: unknown[] = []
  const server = { fates, isAway }
  const orca = {
    storage: { keys: async () => Object.keys(storage), get: async (key: string) => storage[key] ?? null, set: async (key: string, value: unknown) => { storage[key] = structuredClone(value) }, delete: async (key: string) => { delete storage[key] } },
    log: () => {}
  }
  const link = {
    async call(_method: string, path: string, body: unknown) {
      if (server.isAway) throw new Error('连不上服务器')
      asked.push([path, body])
      return { fates: server.fates }
    }
  }
  const waiting = last = new WaitingMessages(orca as never, { link } as never, async (work, failure) => void back.push([work.text, failure]))
  return { waiting, back, asked, storage, server }
}
const kept = (storage: Record<string, unknown>) => Object.keys(storage).map((key) => key.replace(/^waiting /, ''))
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

test('a message that went in, or that its author took out, is no news; one that somebody else took out comes back with the reason', async () => {
  const { waiting, back, storage } = play()
  await waiting.ready
  for (const id of ['a', 'b', 'c']) waiting.add(say(id), id)
  await settle()
  assert.deepEqual(kept(storage), ['a', 'b', 'c'])
  waiting.hear({ id: 'a', fate: 'in', why: '' })
  waiting.hear({ id: 'b', fate: 'withdrawn', why: '' })
  waiting.hear({ id: 'c', fate: 'withdrawn', why: '小李 把它删掉了' })
  waiting.hear({ id: 'c', fate: 'withdrawn', why: '小李 把它删掉了' })
  await settle()
  assert.deepEqual(back, [['c', { ok: false, kind: 'refused', text: '它在排队时，小李 把它删掉了，所以没有送进去' }]], 'once')
  assert.deepEqual(storage, {}, 'nothing is kept any longer')
})

test('the news of a message can come before it is known that it waits', async () => {
  const { waiting, back, storage } = play()
  await waiting.ready
  waiting.hear({ id: 'a', fate: 'withdrawn', why: '主人已经改成只能看' })
  waiting.hear({ id: 'b', fate: 'in', why: '' })
  waiting.add(say('一'), 'a')
  waiting.add(say('二'), 'b')
  await settle()
  assert.deepEqual([back.map(([text]) => text), kept(storage)], [['一'], []])
})

test('Orca was closed meanwhile: what waited is asked for, session by session, once the server is there again', async () => {
  const before = play()
  await before.waiting.ready
  before.waiting.add(say('一'), 'a')
  before.waiting.add(say('二', 's2'), 'b')
  before.waiting.add(say('三'), 'c')
  await settle()
  before.waiting.stop()
  const { waiting, back, asked, storage, server } = play({ storage: before.storage, isAway: true, fates: { a: { fate: 'withdrawn', why: '主人已经改成只能看' }, b: { fate: 'waits', why: '' }, c: { fate: 'unknown', why: '' } } })
  await waiting.askAll()
  assert.deepEqual([back, kept(storage)], [[], ['a', 'b', 'c']], 'without an answer nothing is known')
  server.isAway = false
  await waiting.askAll()
  assert.deepEqual(asked, [['/api/sessions/s1/queue/fates', { ids: ['a', 'c'] }], ['/api/sessions/s2/queue/fates', { ids: ['b'] }]])
  assert.deepEqual(back.map(([text, { kind }]) => [text, kind]), [['一', 'refused'], ['三', 'unsure']])
  await settle()
  assert.deepEqual(kept(storage), ['b'])
})

test('with the login, what was sent with it is forgotten', async () => {
  const { waiting, storage } = play()
  await waiting.ready
  waiting.add(say('一'), 'a')
  await waiting.clear()
  assert.deepEqual(storage, {})
})
