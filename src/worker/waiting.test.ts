/** What becomes of this person's messages that wait: none is lost without a word, whoever was away when it happened. */
import { afterEach, assert, test } from 'orca/testing'
import type { Failure } from '../protocol'
import { WaitingMessages, type FateSaid, type Said } from './waiting'

const say = (text: string, id = 's1'): Said => ({ kind: 'say', title: '修登录', id, text, messageId: `m-${text}` })
let last: WaitingMessages | null = null
const ends: (() => void)[] = []
afterEach(() => {
  last?.stop()
  for (const end of ends.splice(0)) end()
})

function play({ storage = {} as Record<string, unknown>, fates = {} as Record<string, FateSaid>, isAway = false } = {}) {
  const back: [text: string, failure: Failure][] = []
  const asked: unknown[] = []
  const server = { fates, isAway }
  /** `deletes`: Orca takes away what it is told to. `isWritten`: what comes back is written down where it comes back to. `isSlow`: it takes a moment to write. */
  const keeps = { deletes: true, isWritten: true, isSlow: false }
  const orca = {
    storage: {
      keys: async () => Object.keys(storage), get: async (key: string) => storage[key] ?? null, set: async (key: string, value: unknown) => {
        if (keeps.isSlow) await settle()
        storage[key] = structuredClone(value)
      },
      delete: async (key: string) => {
        if (!keeps.deletes) throw new Error('database is locked')
        delete storage[key]
      }
    },
    log: () => {}
  }
  const link = {
    async call(_method: string, path: string, body: unknown) {
      if (server.isAway) throw new Error('连不上服务器')
      asked.push([path, body])
      return { fates: server.fates }
    }
  }
  const waiting = last = new WaitingMessages(orca as never, { link } as never, async (work, failure) => {
    back.push([work.text, failure])
    return keeps.isWritten
  })
  return { waiting, back, asked, storage, server, keeps }
}
/** What is to be tried again in a minute is tried when a test says that it has passed. */
function minutes() {
  const [later, never, due] = [globalThis.setTimeout, globalThis.clearTimeout, new Map<object, () => void>()]
  globalThis.setTimeout = ((work: () => void, wait?: number) => {
    if (wait !== 60_000) return later(work, wait)
    const name = {}
    due.set(name, work)
    return name
  }) as unknown as typeof setTimeout
  globalThis.clearTimeout = ((name?: NodeJS.Timeout) => void (due.delete(name as object) || never(name))) as typeof clearTimeout
  ends.push(() => Object.assign(globalThis, { setTimeout: later, clearTimeout: never }))
  return async function passes() {
    const works = [...due.values()]
    due.clear()
    for (const work of works) work()
    await settle()
  }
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

const WITHDRAWN: FateSaid = { fate: 'withdrawn', why: '小李 把它删掉了' }

// Guards 445797ad: the note that a message waited stayed when Orca did not delete it, and the next Orca brought the same words back a second time, under another name: pressed again, they were sent twice.
test('Orca does not take away the note of a message that came back: that is tried again, and neither this Orca nor the next one brings it back once more', async () => {
  const { waiting, back, storage, keeps } = play()
  const passes = minutes()
  await waiting.add(say('一'), 'a')
  keeps.deletes = false
  waiting.hear({ id: 'a', ...WITHDRAWN })
  await settle()
  await passes()
  assert.deepEqual([back.length, kept(storage)], [1, ['a']])
  waiting.stop()

  const next = play({ storage, fates: { a: WITHDRAWN } })
  await next.waiting.askAll()
  await settle()
  assert.deepEqual([next.back, next.asked, next.storage], [[], [], {}], 'it knows by the note itself that this is over, and takes it away')
})

test('one that went in, of which the note could not be taken away, does not come back as one that nobody knows of', async () => {
  const { waiting, storage, keeps } = play()
  await waiting.add(say('一'), 'a')
  keeps.deletes = false
  waiting.hear({ id: 'a', fate: 'in', why: '' })
  await settle()
  waiting.stop()
  const next = play({ storage, fates: { a: { fate: 'unknown', why: '' } } })
  await next.waiting.askAll()
  assert.deepEqual(next.back, [])
})

// Guards 766b64ec: words that Orca did not write down where they came back to were gone when it was closed, as the note that they had waited was deleted all the same.
test('a message that could not be written down where it came back to is kept here, and brought once more each minute until it is', async () => {
  const { waiting, back, storage, keeps } = play()
  const passes = minutes()
  await waiting.add(say('一'), 'a')
  keeps.isWritten = false
  waiting.hear({ id: 'a', ...WITHDRAWN })
  await settle()
  assert.deepEqual([back.length, kept(storage)], [1, ['a']])
  await passes()
  assert.deepEqual([back.length, kept(storage)], [2, ['a']])
  keeps.isWritten = true
  await passes()
  assert.deepEqual([back.length, kept(storage)], [3, []])
  await passes()
  assert.equal(back.length, 3)
})

test('Orca was closed before that worked: the next one asks what became of it, and brings it back', async () => {
  const { waiting, storage, keeps } = play()
  await waiting.add(say('一'), 'a')
  keeps.isWritten = false
  waiting.hear({ id: 'a', ...WITHDRAWN })
  await settle()
  waiting.stop()
  const next = play({ storage, fates: { a: WITHDRAWN } })
  await next.waiting.askAll()
  await settle()
  assert.deepEqual([next.back.map(([text]) => text), next.storage], [['一'], {}])
})

test('the login has ended while a message could not be brought back: whoever signs in next does not find it', async () => {
  const { waiting, back, storage, keeps } = play()
  const passes = minutes()
  await waiting.add(say('一'), 'a')
  keeps.isWritten = false
  waiting.hear({ id: 'a', ...WITHDRAWN })
  await settle()
  await waiting.clear()
  await passes()
  assert.deepEqual([back.length, storage], [1, {}])
})

test('one of which nobody knew is sent once more under its old name, and waits there again: its note stays', async () => {
  const { waiting, storage, keeps } = play()
  const passes = minutes()
  await waiting.add(say('一'), 'a')
  keeps.deletes = false
  waiting.hear({ id: 'a', fate: 'unknown', why: '' })
  await settle()
  keeps.deletes = true
  await waiting.add(say('一'), 'a')
  await passes()
  assert.deepEqual(kept(storage), ['a'])
  assert.equal((storage['waiting a'] as { isOver?: true }).isOver, undefined)
})

// What stays there is asked for by whoever signs in next, on their server, and comes back to them in the end.
test('小王 leaves the team while Orca still writes down that their message waits: nothing of it is there for whoever signs in next', async () => {
  const { waiting, storage, keeps } = play()
  await waiting.ready
  keeps.isSlow = true
  const adding = waiting.add(say('写给原来那个团队的'), 'a')
  await new Promise((resolve) => setTimeout(resolve, 0)) // by now it is at that
  await waiting.clear()
  await adding
  await settle()
  assert.deepEqual(storage, {})
})
