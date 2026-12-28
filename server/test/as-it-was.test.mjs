/** What programs from before took out of a session, and left a marker for, comes back only once its owner shares it anew. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Store } from '../store.mjs'

const SECRET = ['Violet', '77', 'tulip', '-marble'].join('')
const MARKER = '[REDACTED:env:DB_PASSWORD]'
const item = (id, text, at = `2026-01-01T00:00:0${id}Z`) => ({ id: `i${id}`, kind: 'user', at, blocks: [{ t: 'text', text }] })
const ABOUT = { hostId: 'h', sourceId: 's', title: `用 ${MARKER} 连`, project: 'web', remote: '', branch: 'main', commit: '', version: '1', state: 'closed' }
const TEAM = { visibility: 'team', role: 'view', grants: [] }

test('a session that a program from before shared stays without the passwords that it took out, whatever is brought since, until it is shared anew', () => {
  const store = new Store(':memory:')
  const owner = store.addUser('小李', false)
  const texts = (id) => store.readItems(id, { limit: 9 }).map(({ blocks }) => blocks[0].text)
  const shared = (items) => store.shareSession(owner, ABOUT, { content: { items, currentFrom: 0 }, access: TEAM })
  const id = shared([item(1, '连一下'), item(2, `用 ${MARKER} 连`)])

  store.changeItems(id, [{ item: item(2, `用 ${SECRET} 连`), after: 'i1' }, { item: item(3, `又用 ${SECRET}`), after: 'i2' }])
  assert.deepEqual(texts(id), ['连一下', `用 ${MARKER} 连`, `又用 ${SECRET}`])
  // After a rewind it goes on in a file in which every item is called otherwise.
  store.replaceItems(id, [{ ...item(1, '连一下'), id: 'n1' }, { ...item(2, `用 ${SECRET} 连`), id: 'n2' }], 0)
  assert.deepEqual(texts(id), ['连一下', `用 ${MARKER} 连`])
  store.setState(id, { state: 'idle', title: `用 ${SECRET} 连`, branch: '', commit: '' })
  assert.equal(store.getSession(id).title, ABOUT.title)
  store.setState(id, { state: 'idle', title: '连数据库', branch: '', commit: '' })
  assert.equal(store.getSession(id).title, '连数据库')

  store.deleteSession(store.getSession(id))
  assert.deepEqual(texts(shared([item(1, '连一下'), item(2, `用 ${SECRET} 连`)])), ['连一下', `用 ${SECRET} 连`])
  store.close()
})
