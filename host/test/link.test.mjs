/** How a computer comes back to the team server. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createApp } from '../../server/app.mjs'
import { Store } from '../../server/store.mjs'
import { startLine, startProxy } from '../../test/stand-ins.mjs'
import { ServerLink } from '../link.mjs'

test('is back within seconds, however long the server was away, and not in step with all the others', async () => {
  const app = createApp({ store: new Store(':memory:'), setupCode: 'setup' })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const proxy = await startProxy(`http://127.0.0.1:${app.server.address().port}`)
  const stop = new AbortController()
  try {
    const { token } = await new ServerLink({ server: proxy.server }).call('POST', '/api/join', { name: '安', code: 'setup' })
    proxy.treat = () => 502
    const back = []
    const computers = Array.from({ length: 8 }, () => new ServerLink({ server: proxy.server, token }).listen('/api/events', ({ type }) => type === 'connected' && back.push(Date.now()), stop.signal))
    await sleep(9_000) // by now the pauses between two tries are as long as they get
    assert.equal(back.length, 0)
    proxy.treat = () => null
    const since = Date.now()
    while (back.length < 8 && Date.now() - since < 20_000) await sleep(20)
    assert.ok(back.length === 8 && back.at(-1) - since < 6_000, `after ${back.map((at) => at - since)} ms`)
    assert.ok(back.at(-1) - back[0] > 200, 'spread out')
    stop.abort()
    await Promise.all(computers)
  } finally {
    stop.abort()
    proxy.end()
    await app.stop()
  }
})

test('a connection on which nothing arrives any more is given up, and made anew', async () => {
  const app = createApp({ store: new Store(':memory:'), setupCode: 'setup', times: { ping: 100 } })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const line = await startLine(`http://127.0.0.1:${app.server.address().port}`)
  const stop = new AbortController()
  const heard = []
  let listening
  try {
    const { token } = await new ServerLink({ server: line.server }).call('POST', '/api/join', { name: '安', code: 'setup' })
    listening = new ServerLink({ server: line.server, token, silence: 600 }).listen('/api/events', ({ type }) => type !== 'call' && heard.push(type), stop.signal)
    await sleep(1_500)
    assert.deepEqual(heard, ['connected'], 'as long as the server says something, it stays')
    line.cut()
    await sleep(300)
    assert.deepEqual(heard, ['connected'], 'a short pause is none')
    await sleep(700)
    assert.deepEqual(heard, ['connected', 'disconnected'])
    line.restore()
    for (const end = Date.now() + 8_000; heard.at(-1) !== 'connected' && Date.now() < end;) await sleep(20)
    assert.equal(heard.at(-1), 'connected')
  } finally {
    stop.abort()
    await listening
    line.end()
    await app.stop()
  }
})
