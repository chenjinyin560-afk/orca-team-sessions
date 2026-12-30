/** A session is shared as it was said; what goes elsewhere has its secrets taken out there, now that nothing takes them out before. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fullText, shortText, wordsOf } from '../../server/knowledge/session-text.mjs'
import { bob, cwd, env, home, host, say, sayFirst, sayResult, SESSION, share, until } from './library-scene.mjs'

/** Put together here, so that nobody who looks for keys takes it for one. */
const SECRET = ['Violet', '77', 'tulip', '-marble'].join('')
const all = async (id) => JSON.stringify(await bob.call('GET', `/api/sessions/${id}/items`))

test('a colleague reads a shared session as it was said, passwords as well, and only the folders of its computer stand for something else', async () => {
  env(`DB_PASSWORD=${SECRET}\n`)
  sayFirst(`密码：${SECRET}，在 ${cwd}/a.ts 和 ${home}/notes`, { uuid: 'said-1' }) // else its words are its name as well, of which nothing is taken out
  sayResult(`DB_PASSWORD=${SECRET}`)
  const { sharedId } = await share()
  say(`再用 ${SECRET} 连一次`, SESSION, { uuid: 'said-2' })
  await until(async () => (await all(sharedId)).split(SECRET).length === 4)
  const items = await all(sharedId)
  assert.ok(!items.includes('[REDACTED:') && !items.includes(home) && items.includes('{{PROJECT_ROOT}}/a.ts') && items.includes('{{HOME}}/notes'), items)
  assert.ok((await bob.call('GET', `/api/sessions/${sharedId}`)).title.startsWith(`密码：${SECRET}`))
})

test('what a session gives to Feishu and to whoever reads at night has no secrets in it, though the session itself has', async () => {
  env(`DB_TOKEN=${SECRET}\n`)
  say('连一下')
  say(`用 ${SECRET} 连上了`, SESSION, { uuid: 'said-1' })
  const items = (goesOut) => host.answerHere('own.items', { sessionId: SESSION, limit: 5, goesOut })
  assert.deepEqual([JSON.stringify(await items()).includes(SECRET), JSON.stringify(await items(true)).includes(SECRET)], [true, false], 'only this computer knows what stands in the .env')

  const step = { seq: 7, id: 'a', kind: 'assistant', at: '2026-01-01T00:00:00Z', blocks: [{ t: 'text', text: `密码：${SECRET}` }, { t: 'use', id: 'u', name: 'login', input: { user: 'me', passphrase: SECRET } }] }
  for (const read of [fullText([step]), shortText([step]), wordsOf(step)]) assert.ok(read.length > 10 && !read.includes(SECRET), read)
})
