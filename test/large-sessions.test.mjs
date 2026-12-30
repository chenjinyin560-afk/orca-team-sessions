/**
 * Sessions of dozens of megabytes, with a real program on the computer. This takes a good deal of memory, so it has a
 * file of its own, and its sessions are one after the other.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { appendFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { connectCommand } from '../host/connect-command.mjs'
import { ServerLink } from '../host/link.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'

const run = promisify(execFile)
const MB = 1024 * 1024
/** What a tool found, 150 KB of it: longer texts are cut before they are uploaded. */
const FOUND = 'src/login.ts:12:  const user = await findUser(name) // 登录时先查用户\n'.repeat(2_000)
const app = createApp({ store: new Store(':memory:'), setupCode: 'setup', log: console.error })
let root
let env
let ann
let hostId

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'team-large-'))
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const server = `http://127.0.0.1:${app.server.address().port}`
  ann = new ServerLink({ server, token: (await new ServerLink({ server }).call('POST', '/api/join', { name: 'ann', code: 'setup' })).token })
  env = { HOME: path.join(root, 'home'), PATH: process.env.PATH }
  await mkdir(path.join(env.HOME, '.claude', 'projects', '-web'), { recursive: true })
  await run('sh', ['-c', connectCommand(server, (await ann.call('POST', '/api/host-codes')).code, 'ssh:box')], { env })
  ;[{ id: hostId }] = await ann.call('GET', '/api/hosts')
})

after(async () => {
  const program = path.join(env.HOME, '.orca-team-sessions', 'host', 'main.mjs')
  await run(process.execPath, [program, '--stop'], { env }).catch(() => {})
  await until(() => run('pgrep', ['-f', program]).then(() => false, () => true)) // until then it can write to its folder
  await app.stop()
  await rm(root, { recursive: true, force: true })
})

/** A session file that grows by one search and what it found at a time. */
function session() {
  const id = crypto.randomUUID()
  const file = path.join(env.HOME, '.claude', 'projects', '-web', `${id}.jsonl`)
  let last = null
  let count = 0
  const line = (content) => {
    const parentUuid = last
    last = `${id} ${count++}`
    return `${JSON.stringify({ parentUuid, isSidechain: false, type: 'user', message: { role: 'user', content }, uuid: last, timestamp: new Date().toISOString(), cwd: root, sessionId: id, version: '1' })}\n`
  }
  return {
    id, file,
    get count() {
      return count
    },
    say: (words) => appendFile(file, line(words)),
    grow: async (megabytes) => {
      for (let size = 0; size < megabytes * MB;) {
        const text = line([{ type: 'tool_result', tool_use_id: 't', content: `${count} ${FOUND}` }])
        await appendFile(file, text)
        size += Buffer.byteLength(text)
      }
    }
  }
}

const share = async ({ id }) => (await ann.call('POST', `/api/hosts/${hostId}/call`, { method: 'share', params: { sessionId: id, access: { visibility: 'team', role: 'view' } } }, { timeout: 120_000 })).value.sharedId
const newest = async (id) => (await ann.call('GET', `/api/sessions/${id}/items?limit=1`))[0]?.blocks[0].text

async function until(check) {
  for (const end = Date.now() + 20_000; Date.now() < end; await sleep(100)) if (await check()) return
  throw new Error(`Did not happen: ${check}`)
}

test('a session of 60 MB is shared with all that is in it, and followed', async () => {
  const large = session()
  await large.say('找一下登录的代码')
  await large.grow(60)
  const id = await share(large)
  const seen = []
  for (let before = ''; ;) {
    const items = await ann.call('GET', `/api/sessions/${id}/items?limit=100${before}`)
    seen.unshift(...items.map((item) => item.id))
    if (items.length < 100) break
    before = `&before=${items[0].seq}`
  }
  assert.deepEqual(seen, Array.from({ length: large.count }, (_, at) => `${large.id} ${at}`))
  assert.equal(await newest(id), `${large.count - 1} ${FOUND}`, 'and nothing of it was cut')
  await large.say('就是这里')
  await until(async () => await newest(id) === '就是这里')
  await ann.call('DELETE', `/api/sessions/${id}`)
  await rm(large.file)
})

test('a session that is more than the server takes is not shared, its owner hears why, and the computer goes on', async () => {
  const [huge, small] = [session(), session()]
  await huge.say('太长的会话')
  await huge.grow(140)
  const error = await share(huge).catch((error) => error)
  assert.equal(error.message, '没有共享成功：这个会话太大了：服务器上一个会话最多存 128 MB')
  assert.deepEqual(await ann.call('GET', '/api/sessions'), [])
  await small.say('别的会话')
  const id = await share(small)
  await small.say('照常更新')
  await until(async () => await newest(id) === '照常更新')
})
