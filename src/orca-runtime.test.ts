/** What is asked of the Orca on this computer directly: over a socket, for real; only who listens there is a stand-in. */
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { OrcaChats } from './orca-chats'
import type { OrcaCommandError } from './orca-command'
import { askRuntime } from './orca-runtime'

const KEY = 'a key that is for Orca alone'
let folder: string
/** Ends all that listens. */
let hangUp: (() => void)[] = []
const before = process.env.ORCA_USER_DATA_PATH
beforeEach(() => {
  folder = process.env.ORCA_USER_DATA_PATH = mkdtempSync(path.join(tmpdir(), 'ts runtime '))
  hangUp = []
})
afterEach(() => {
  if (before === undefined) delete process.env.ORCA_USER_DATA_PATH
  else process.env.ORCA_USER_DATA_PATH = before
  for (const end of hangUp) end()
  rmSync(folder, { recursive: true, force: true })
})

type Heard = { id: string; authToken: string; method: string; params?: Record<string, unknown> }
/** Somebody listens where Orca does; `answer` does what it likes with each line. @returns the lines so far */
async function listens(answer: (heard: Heard, socket: Socket) => void): Promise<Heard[]> {
  const heard: Heard[] = []
  const endpoint = path.join(folder, `${hangUp.length}.sock`)
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    let text = ''
    socket.setEncoding('utf8').on('error', () => {}).on('data', (piece) => {
      text += piece
      if (!text.endsWith('\n')) return
      heard.push(JSON.parse(text) as Heard)
      answer(heard.at(-1)!, socket)
    })
  })
  hangUp.push(() => { server.close(); for (const socket of sockets) socket.destroy() })
  await new Promise<void>((resolve) => server.listen(endpoint, resolve))
  writeFileSync(path.join(folder, 'orca-runtime.json'), JSON.stringify({ runtimeId: 'r', pid: 1, authToken: KEY, transports: [{ kind: 'websocket', endpoint: 'ws://nowhere' }, { kind: 'unix', endpoint }] }))
  return heard
}
const failed = (work: Promise<unknown>) => work.then(() => null, ({ code, message, data }: OrcaCommandError) => ({ code, message, data }))

test('asks one line with the key and gives the result, in however many pieces it comes, and however often Orca says that it is still at it', async () => {
  const words = '第一句 “引号” 🚀'.repeat(20_000)
  const heard = await listens(({ id }, socket) => {
    const line = Buffer.from(`{"_keepalive":true}\n${JSON.stringify({ id, ok: true, result: { words }, _meta: { runtimeId: 'r' } })}\n`)
    socket.write(line.subarray(0, 70_001)) // in the middle of a sign
    setTimeout(() => socket.write(line.subarray(70_001)), 30)
  })
  assert.deepEqual(await askRuntime('agentSession.create', { a: 1 }, 5_000), { words })
  assert.deepEqual(heard.map(({ authToken, method, params }) => ({ authToken, method, params })), [{ authToken: KEY, method: 'agentSession.create', params: { a: 1 } }])
})

test('what Orca refuses has its code and what it says besides', async () => {
  await listens(({ id }, socket) => socket.write(`${JSON.stringify({ id, ok: false, error: { code: 'method_not_found', message: 'Unknown method: x', data: { a: 1 } } })}\n`))
  assert.deepEqual(await failed(askRuntime('x', undefined, 5_000)), { code: 'method_not_found', message: 'Unknown method: x', data: { a: 1 } })
})

test('it is told apart whether nothing was sent, or something was and nobody answered; the key is in no error', async () => {
  const nobody = await failed(askRuntime('x', undefined, 5_000))
  assert.equal(nobody?.code, 'not_running')
  await listens((_, socket) => socket.destroy())
  const closed = await failed(askRuntime('x', undefined, 5_000))
  await listens((_, socket) => socket.write('no answer\n'))
  const nonsense = await failed(askRuntime('x', undefined, 5_000))
  await listens(() => {})
  const silent = await failed(askRuntime('x', undefined, 200))
  hangUp.at(-1)!()
  const gone = await failed(askRuntime('x', undefined, 5_000))
  assert.deepEqual([closed?.code, nonsense?.code, silent?.code, gone?.code], ['cut_off', 'cut_off', 'cut_off', 'not_running'])
  for (const one of [nobody, closed, gone, nonsense, silent]) assert.ok(!JSON.stringify(one).includes(KEY))
  writeFileSync(path.join(folder, 'orca-runtime.json'), '{ half')
  assert.equal((await failed(askRuntime('x', undefined, 5_000)))?.code, 'not_running')
})

test('a chat is asked for with a mark over all that was asked for, as Orca counts it', async () => {
  const heard = await listens(({ id, method }, socket) => socket.write(`${JSON.stringify({ id, ok: true, result: method === 'status.get' ? { capabilities: ['agent-session.structured.resume-history.v1'] } : { ok: true } })}\n`))
  const chats = new OrcaChats({ askOrca: () => Promise.reject(new Error('is not asked')), askRuntime }, () => {})
  const { id } = await chats.open('claude', 'the-session-1', 'repo::D:\\我的 项目')
  const { envelope, ...asked } = heard.at(-1)!.params as { envelope: { sessionId: string; clientOperationId: string; expectedRuntimeFence: null; payloadFingerprint: string } }
  assert.deepEqual([envelope.sessionId, envelope.expectedRuntimeFence, asked], [id, null, { worktree: 'id:repo::D:\\我的 项目', agent: 'claude', resumeFrom: { providerSessionId: 'the-session-1' } }])
  assert.match(envelope.clientOperationId, /^\d{13}-[0-9a-f]{32}$/)
  const counted = `{"fields":{"agent":"claude","resumeFrom":{"providerSessionId":"the-session-1"},"worktree":"id:repo::D:\\\\我的 项目"},"method":"agentSession.create","sessionId":"${id}"}`
  assert.equal(envelope.payloadFingerprint, createHash('sha256').update(counted).digest('hex'))
})

test('of a request that brings what a person wrote, or keys, only Orca’s code is told: its words can have those in them (W7)', async () => {
  await listens(({ id, method }, socket) => socket.write(`${JSON.stringify({ id, ok: false, error: { code: 'invalid_params', message: `${method} does not take zebrawords` } })}\n`))
  for (const method of ['agentSession.queuedMessageUpdate', 'mcpServers.add', 'mcpServers.update']) {
    assert.deepEqual(await failed(askRuntime(method, { text: 'zebrawords' }, 5_000)), { code: 'invalid_params', message: `${method}：invalid_params`, data: undefined })
  }
})
