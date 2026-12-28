import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { Live } from '../live.mjs'

test('what was sent just before a connection is closed still arrives, and nothing after it', async () => {
  const live = new Live()
  const server = createServer((request, response) => live.open('user:a', response))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}`)
    live.send('user:a', 'notice', { text: '再见' })
    live.close('user:a')
    live.send('user:a', 'notice', { text: '太晚了' })
    const text = await response.text()
    assert.deepEqual([text.includes('再见'), text.includes('太晚了')], [true, false])
    assert.equal(live.isOpen('user:a'), false)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('what a computer did too late still counts for ten minutes after nobody waited for it any more, and once', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const live = new Live()
  const asked = []
  live.open('host:slow', Object.assign(new EventEmitter(), {
    writeHead: () => {},
    write: (text) => {
      const call = /^event: call\ndata: (.*)\n\n$/.exec(text)
      if (call) asked.push(JSON.parse(call[1]))
    }
  }))
  const [SECOND, MINUTE] = [1_000, 60_000]
  /** How often it counts that the computer did it, when it says so twice this long after the 50 seconds it had. */
  const countedWhenLateBy = async (time) => {
    let counted = 0
    const waiting = assert.rejects(live.call('host:slow', 'takeover', {}, { onLate: () => counted++ }), { code: 'timeout' })
    t.mock.timers.tick(50 * SECOND)
    await waiting
    const { callId } = asked.findLast(({ method }) => method === 'takeover')
    t.mock.timers.tick(time)
    for (let times = 0; times < 2; times++) live.answer(callId, { value: null })
    return counted
  }
  assert.equal(await countedWhenLateBy(10 * MINUTE - SECOND), 1)
  assert.equal(await countedWhenLateBy(10 * MINUTE + SECOND), 0)
})

test('whoever does not answer any more is known to be gone after 45 seconds, and nobody who does', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const live = new Live()
  /** One who listens. Nothing tells the server that they are gone. */
  const listener = (channel) => {
    const response = Object.assign(new EventEmitter(), {
      asked: [], writeHead: () => {}, socket: { resetAndDestroy: () => response.emit('close') },
      write: (text) => {
        const call = /^event: call\ndata: (.*)\n\n$/.exec(text)
        if (call) response.asked.push(JSON.parse(call[1]))
      }
    })
    live.open(channel, response)
    return response
  }
  const there = listener('host:there')
  const gone = listener('host:gone')
  const answer = (one) => {
    for (const { callId } of one.asked.splice(0)) live.answer(callId, { value: null })
  }
  const pass = async (seconds, ...answering) => {
    for (let at = 0; at < seconds; at++) {
      t.mock.timers.tick(1_000)
      answering.forEach(answer)
      await new Promise(setImmediate)
    }
  }
  await pass(300, there, gone)
  assert.deepEqual([live.isOpen('host:there'), live.isOpen('host:gone')], [true, true])
  await pass(44, there) // it had just answered
  assert.equal(live.isOpen('host:gone'), true, 'a slow line has 25 seconds')
  await pass(1, there)
  assert.deepEqual([live.isOpen('host:there'), live.isOpen('host:gone')], [true, false])
})
