/** What an agent serves on ann's computer, opened by a colleague: from a browser's connection, through a real team server, to a program there. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { joinPipe } from '../side-acts/pipe.mjs'
import { ann, bob, say, share, TEAM, texts, until } from './library-scene.mjs'

/** A program that listens there, and says how much it was sent. */
async function served() {
  const server = createServer(async (request, response) => {
    let bytes = 0
    for await (const piece of request) bytes += piece.length
    response.end(`${request.url} ${bytes} ${'x'.repeat(700_000)}`)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { port: server.address().port, end: () => { server.closeAllConnections(); server.close() } }
}

/** One connection of a browser, as the Orca of whoever looks at it has it. */
async function connects(link, sharedId, port) {
  const { key } = await link.call('POST', `/api/side-acts/${sharedId}/previews`, { port })
  const one = { said: '', isOver: false }
  one.pipe = joinPipe({ link, key, onData: (bytes) => { one.said += bytes.toString() }, onEnd() {}, onClose() { one.isOver = true } })
  return one
}

test('whoever may write there gets to the port that the conversation speaks of, to no other one, and only for as long as they may', async (t) => {
  const [preview, other] = [await served(), await served()]
  t.after(() => { preview.end(); other.end() })
  say(`预览开好了：http://localhost:${preview.port}/`)
  const { sharedId } = await share({ ...TEAM, role: 'edit' })
  await until(async () => (await texts(bob, sharedId)).includes('预览开好了'))

  const page = await connects(bob, sharedId, preview.port)
  const body = 'y'.repeat(600_000)
  await page.pipe.write(Buffer.from(`POST /shop HTTP/1.1\r\nHost: localhost\r\nContent-Length: ${body.length}\r\n\r\n${body}`))
  await until(() => page.said.includes('/shop 600000') && page.said.length > 700_000)

  const isRefused = (code) => (error) => error.code === code
  await assert.rejects(connects(bob, sharedId, other.port), isRefused('not_said'))
  await bob.call('POST', `/api/sessions/${sharedId}/messages`, { text: `localhost:${other.port}`, messageId: 'm-1' }).catch(() => {}) // it need not get in anywhere
  await assert.rejects(connects(bob, sharedId, other.port), isRefused('not_said'), 'and what a colleague writes names no port')

  await ann.call('PATCH', `/api/sessions/${sharedId}`, TEAM)
  await until(() => page.isOver)
  await assert.rejects(connects(bob, sharedId, preview.port), isRefused('forbidden'))
  await ann.call('PATCH', `/api/sessions/${sharedId}`, { ...TEAM, role: 'edit' })
  preview.end()
  await assert.rejects(connects(bob, sharedId, preview.port), isRefused('not_running'))
})
