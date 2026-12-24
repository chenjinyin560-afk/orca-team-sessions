/** A team that has used this for years: fifty people, five thousand sessions, and fifty agents at work at once. */
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { ServerLink } from '../../host/link.mjs'
import { createApp } from '../app.mjs'
import { Store } from '../store.mjs'

const [PEOPLE, SESSIONS, WORKING] = [50, 5_000, 50]
/** The panel asks for this many, and for as many more whenever somebody wants to see older ones. */
const PAGE = 40
const store = new Store(':memory:')
const app = createApp({ store, setupCode: null })
/** Newest first. */
const ids = []
let ann

before(async () => {
  const people = Array.from({ length: PEOPLE }, (_, at) => store.addUser(`同事 ${at}`, at === 0))
  const hosts = people.map((userId) => store.saveHost({ id: null, userId, name: '电脑', place: 'local' }))
  const start = Date.now() - 60_000
  for (let at = 0; at < SESSIONS; at++) {
    const said = (id, kind, text) => ({ id: `${at} ${id}`, kind, at: new Date(start - at * 60_000).toISOString(), ...(kind === 'assistant' && { model: 'claude-opus-5-6' }), blocks: [{ t: 'text', text }] })
    const items = Array.from({ length: 10 }, (_, one) => said(one, one % 2 ? 'assistant' : 'user', `第 ${at} 个会话里说的第 ${one} 句，${'关于退款任务为什么会重复执行。'.repeat(5)}`))
    const about = { hostId: hosts[at % PEOPLE], sourceId: `source ${at}`, title: `会话 ${at}`, project: `项目 ${at % 20}`, remote: '', branch: 'main', commit: '', version: '1', state: at < WORKING ? 'working' : 'closed' }
    ids.push(store.shareSession(people[at % PEOPLE], about, { content: { items, currentFrom: 0 }, access: { visibility: 'team', role: 'view', grants: [] } }))
  }
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  ann = new ServerLink({ server: `http://127.0.0.1:${app.server.address().port}`, token: store.addToken(people[0], 'app') })
})

after(async () => {
  await app.stop()
})

const list = async (query) => (await ann.call('GET', `/api/sessions?${query}`)).map(({ id }) => id)

test('every session can be reached by asking for more and more, however many there are', async () => {
  for (const limit of [PAGE, 1_000, 1_000 + PAGE]) assert.deepEqual(await list(`limit=${limit}`), ids.slice(0, limit), 'less than what was asked for means that there are no more')
  assert.deepEqual(await list(`limit=${SESSIONS + PAGE}`), ids)
})

test('a page size that is no whole number above nothing gets neither everything there is nor an error inside the server', async () => {
  const me = (await ann.call('GET', '/api/me')).id
  const items = Array.from({ length: 201 }, (_, at) => ({ id: `long ${at}`, kind: 'user', at: '2020-01-01T00:00:00.000Z', blocks: [{ t: 'text', text: `很久以前的第 ${at} 句` }] }))
  const about = { hostId: store.hostsOf(me)[0].id, sourceId: 'long', title: '很长的会话', project: '项目 0', remote: '', branch: 'main', commit: '', version: '1', state: 'closed' }
  const long = store.shareSession(me, about, { content: { items, currentFrom: 0 }, access: { visibility: 'private', role: 'view', grants: [] } })
  /** How many it gave, or the status with which it refused. */
  const got = (where) => ann.call('GET', where).then(({ length }) => length, ({ status }) => status)
  const fine = (most) => (said) => (said === 400 || (said >= 1 && said <= most) ? 'fine' : said)
  const [sessions, said] = [fine(50), fine(200)] // what each gives when no size is asked for, and at most
  assert.deepEqual({
    'sessions, -1': sessions(await got('/api/sessions?limit=-1')), 'sessions, 1.5': sessions(await got('/api/sessions?limit=1.5')),
    'sessions, 1e30': sessions(await got('/api/sessions?limit=1e30')), // whole, but more than SQLite counts to
    'items, -1': said(await got(`/api/sessions/${long}/items?limit=-1`)), 'items, 1.5': said(await got(`/api/sessions/${long}/items?limit=1.5`))
  }, { 'sessions, -1': 'fine', 'sessions, 1.5': 'fine', 'sessions, 1e30': 'fine', 'items, -1': 'fine', 'items, 1.5': 'fine' })
})

test('lists and searches take moments while fifty sessions go on every second', async () => {
  const last = new Map(ids.slice(0, WORKING).map((id, at) => [id, `${at} 9`]))
  /** How many things were said so far. */
  let written = 0
  /** Each of the fifty says one more thing, one after the other. Whoever else has something to do gets a turn after each, as between two requests. */
  const goOn = async (step) => {
    for (const [id, after] of [...last]) {
      const item = { id: `${id} ${step}`, kind: 'assistant', at: new Date().toISOString(), blocks: [{ t: 'text', text: `第 ${step} 步` }] }
      store.changeItems(id, [{ item, after, reset: false }]) // as its computer brings it, but only one person's login is here
      last.set(id, item.id)
      written++
      await new Promise(setImmediate)
    }
  }
  const searches = ['退款', '第 4321 个', '没有人说过这个'].map((words) => `limit=${PAGE}&search=${encodeURIComponent(words)}`)
  const queries = [`limit=${PAGE}`, 'running=1&limit=200', `limit=${PAGE}&project=${encodeURIComponent('项目 3')}`, `everyones=1&limit=${PAGE}`, `limit=${SESSIONS}`, ...searches]
  const slowest = {}
  for (let round = 0; round < 3; round++) {
    for (const [at, query] of queries.entries()) {
      const going = goOn(`${round} ${at}`)
      const [asked, before] = [performance.now(), written]
      const found = await list(query)
      slowest[query] = Math.max(slowest[query] ?? 0, performance.now() - asked)
      assert.ok(written > before, `${query}: something was said while it was answered, or its time is that of a server with nothing else to do`)
      if (query.startsWith('running')) assert.deepEqual(found.sort(), ids.slice(0, WORKING).sort())
      await going
    }
  }
  assert.equal(written, 3 * queries.length * WORKING, 'all of them went on, every time')
  assert.deepEqual(await list(searches[1]), [ids[4_321]])
  // It takes a third of a second at most; this only is about whether somebody has to wait.
  for (const [query, time] of Object.entries(slowest)) assert.ok(time < 3_000, `${query}: ${Math.round(time)} ms`)
})

test('a search does not take longer for every session it shows, though all are long and have the word everywhere', async () => {
  const [LONG, SAID, SHOWN] = [300, 300, 200]
  const long = new Store(':memory:')
  const owner = long.addUser('安', true)
  const hostId = long.saveHost({ id: null, userId: owner, name: '电脑', place: 'local' })
  for (let at = 0; at < LONG; at++) {
    const items = Array.from({ length: SAID }, (_, one) => ({ id: `${at} ${one}`, kind: 'user', at: new Date(Date.now() - at * 60_000).toISOString(), blocks: [{ t: 'text', text: `第 ${one} 句，关于退款任务为什么会重复执行` }] }))
    const about = { hostId, sourceId: `source ${at}`, title: `会话 ${at}`, project: 'web', remote: '', branch: 'main', commit: '', version: '1', state: 'closed' }
    long.shareSession(owner, about, { content: { items, currentFrom: 0 }, access: { visibility: 'team', role: 'view', grants: [] } })
  }
  const other = createApp({ store: long, setupCode: null })
  try {
    await new Promise((resolve) => other.server.listen(0, '127.0.0.1', resolve))
    const link = new ServerLink({ server: `http://127.0.0.1:${other.server.address().port}`, token: long.addToken(owner, 'app') })
    const times = []
    for (let round = 0; round < 3; round++) {
      const asked = performance.now()
      const found = await link.call('GET', `/api/sessions?limit=${SHOWN}&search=${encodeURIComponent('退款')}`)
      times.push(performance.now() - asked)
      assert.equal(found.length, SHOWN)
      assert.deepEqual([...new Set(found.map(({ excerpt }) => excerpt))], [`第 ${SAID - 1} 句，关于退款任务为什么会重复执行`], 'each with the last passage that has the word')
    }
    // It takes a tenth of a second. When the passage of each session was looked for by itself, among everything with the word, it took a second and a half.
    assert.ok(Math.min(...times) < 1_000, `${times.map(Math.round)} ms`)
  } finally {
    await other.stop()
  }
})
