/** The host program against a real team server, with a home folder of its own standing in for a computer. */
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createApp } from '../../server/app.mjs'
import { Store } from '../../server/store.mjs'
import { Host } from '../host.mjs'
import { ServerLink } from '../link.mjs'
import { Notes, readState, saveState } from '../state-file.mjs'

const SESSION = '11111111-2222-4333-8444-555555555555'
const environment = { ...process.env }
let home
let app
let ann
let statePath
let running = []
let logged

before(() => {
  delete process.env.CLAUDE_CONFIG_DIR
})
after(() => Object.assign(process.env, environment))

beforeEach(async () => {
  home = mkdtempSync(path.join(tmpdir(), 'team-host-'))
  process.env.HOME = home
  statePath = path.join(home, '.orca-team-sessions', 'desktop.json')
  logged = []
  app = createApp({ store: new Store(':memory:'), setupCode: 'setup' })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const server = `http://127.0.0.1:${app.server.address().port}`
  const { token } = await new ServerLink({ server }).call('POST', '/api/join', { name: '安', code: 'setup' })
  ann = new ServerLink({ server, token })
  say('一')
})

afterEach(async () => {
  for (const host of running) await host.stop()
  running = []
  await app.stop()
  rmSync(home, { recursive: true, force: true })
})

let last = null
/** Adds something that ann said to her session file. */
function say(words) {
  const folder = path.join(home, '.claude', 'projects', '-code-web')
  mkdirSync(folder, { recursive: true })
  const record = { type: 'user', uuid: words, parentUuid: words === '一' ? null : last, isSidechain: false, timestamp: new Date().toISOString(), cwd: '/code/web', sessionId: SESSION, version: '1', message: { role: 'user', content: words } }
  last = words
  appendFileSync(path.join(folder, `${SESSION}.jsonl`), `${JSON.stringify(record)}\n`)
}

/** Starts the host on this computer; returns once the server has its live connection. */
async function start() {
  const stop = new AbortController()
  const host = new Host({ link: ann, statePath, place: 'local', log: (line) => logged.push(line) })
  let failure
  const ended = host.run(stop.signal).catch((error) => {
    failure = error
  })
  const one = { host, stop: () => (stop.abort(), ended) }
  running.push(one)
  await until(async () => {
    if (failure) throw failure
    return (await hosts()).some(({ id, online }) => online && id === host.id)
  })
  return one
}
const hosts = () => ann.call('GET', '/api/hosts')
const share = async ({ host }) => (await ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'share', params: { sessionId: SESSION, access: { visibility: 'team', role: 'view' } } })).value.sharedId
const texts = async (id) => (await ann.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text)

async function until(check) {
  for (const end = Date.now() + 20_000; Date.now() < end; await sleep(50)) if (await check()) return
  throw new Error(`Did not happen: ${check}`)
}

const BROKEN = {
  'an empty file': '', 'half of a file': '{"server":"http://127.0', nothing: 'null', 'a list': '[]', zeros: '\0'.repeat(64)
}
for (const [what, content] of Object.entries(BROKEN)) {
  test(`connects and goes on with what was shared when its notes are ${what}`, async () => {
    const first = await start()
    const sharedId = await share(first)
    await first.stop()
    writeFileSync(statePath, content)
    say('二')
    await start()
    await until(async () => (await texts(sharedId)).join() === '一,二')
    assert.equal(readFileSync(`${statePath}.broken`, 'utf8'), content, 'it is kept, to find out what happened')
    assert.equal(logged.filter((line) => /desktop\.json.*坏了/.test(line)).length, 1)
    assert.equal((await ann.call('GET', '/api/sessions')).length, 1)
  })
}

test('is the same computer after a restart, and a new one once its notes are gone', async () => {
  const first = await start()
  const sharedId = await share(first)
  await first.stop()
  const second = await start()
  assert.equal(second.host.id, first.host.id)
  await second.stop()
  rmSync(statePath)
  say('二')
  assert.notEqual((await start()).host.id, first.host.id)
  await until(async () => (await texts(sharedId)).includes('二'))
  assert.deepEqual([existsSync(`${statePath}.broken`), logged.filter((line) => /坏了/.test(line))], [false, []], 'a missing file is nothing broken')
})

test('what older programs noted without saying for whom is judged note by note', async () => {
  const { server } = ann
  const folder = path.dirname(statePath)
  mkdirSync(folder)
  const { id: hers } = await ann.call('POST', '/api/hosts', { name: 'x', place: 'local' })
  const put = async (words) => {
    const { id } = await ann.call('POST', '/api/sessions', { hostId: hers, sourceId: crypto.randomUUID(), title: words, project: 'web', shared: true, access: { visibility: 'team' } })
    await ann.call('PUT', `/api/sessions/${id}/items`, { hostId: hers, items: [{ id: words, kind: 'user', at: '2026-01-01T00:00:00.000Z', blocks: [{ t: 'text', text: words }] }], currentFrom: 0 })
    return { [crypto.randomUUID()]: { sharedId: id, size: 1 } }
  }
  const [one, two] = [await put('甲'), await put('乙')]
  const foreign = { [crypto.randomUUID()]: { sharedId: crypto.randomUUID(), size: 1 } }
  const old = (known, hostId = crypto.randomUUID()) => ({ server, hostId, known })
  const cases = [
    ['only one of two has a session of hers', [old(one), old(foreign)], false],
    ['both have', [old(one), old(two)], true],
    ['her own, and one that has none of hers', [old(one, hers), old(foreign)], false],
    ['her own, and one that has', [old(one, hers), old(two)], true],
    ['her own, which a program judged that knew the other', [{ ...old(one, hers), userId: (await ann.call('GET', '/api/me')).id, since: 0 }, old(foreign)], true]
  ]
  for (const [what, [desktop, other], isHers] of cases) {
    writeFileSync(statePath, JSON.stringify(desktop))
    writeFileSync(path.join(folder, 'host.json'), JSON.stringify(other))
    const { host, stop } = await start()
    await sleep(500) // it hears at once what the server has
    await stop()
    const { since } = JSON.parse(readFileSync(statePath, 'utf8'))
    assert.equal(since === 0, isHers, what)
    if (host.id !== hers) await ann.call('DELETE', `/api/hosts/${host.id}`)
  }
})

test('two programs that save to the same file do not get in each other’s way', async () => {
  const saves = Array.from({ length: 60 }, (_, at) => saveState(statePath, { from: at, filler: 'x'.repeat(5_000) }))
  await Promise.all(saves)
  assert.equal((await readState(statePath, assert.fail)).filler.length, 5_000)
  assert.deepEqual(readdirSync(path.dirname(statePath)), ['desktop.json'])
})

test('notes that were closed have what was being saved, and are not written again by what ends later', async () => {
  const notes = new Notes(statePath, { server: 'x' })
  void notes.save({ known: 'first' })
  const second = notes.save({ repositories: 'on its way' })
  await notes.close()
  assert.deepEqual(await readState(statePath, assert.fail), { server: 'x', known: 'first', repositories: 'on its way' })
  await second
  // The next program has the file now; something of the one before ends late and notes it.
  writeFileSync(statePath, '{"server":"y"}')
  await notes.save({ known: 'late' })
  assert.deepEqual(await readState(statePath, assert.fail), { server: 'y' })
})

test('what several parts of the program note at the same time is all there afterwards', async () => {
  const notes = new Notes(statePath, { server: 'x' })
  await Promise.all(Array.from({ length: 30 }, async (_, at) => {
    await sleep(at % 7)
    await notes.save(at % 2 ? { known: at } : { repositories: at })
    const { known = -1, repositories = -1 } = await readState(statePath, assert.fail)
    assert.ok((at % 2 ? known : repositories) >= 0, 'once it says so, it is saved')
  }))
  await notes.save({ known: 'last', repositories: 'last' })
  assert.deepEqual(await readState(statePath, assert.fail), { server: 'x', known: 'last', repositories: 'last' })
  rmSync(path.dirname(statePath), { recursive: true })
  writeFileSync(path.dirname(statePath), 'a file where the folder should be')
  await assert.rejects(notes.save({ known: 'lost' }), /没能写入/)
  rmSync(path.dirname(statePath))
  await notes.save({ repositories: 'back' })
  assert.deepEqual(await readState(statePath, assert.fail), { server: 'x', known: 'lost', repositories: 'back' })
})

test('says in plain words why it cannot keep its notes', async () => {
  writeFileSync(path.join(home, '.orca-team-sessions'), 'a file where the folder should be')
  await assert.rejects(start(), /没能写入 .*\.orca-team-sessions.*请检查磁盘空间和文件夹权限/)
})

test('ends without an error when its login ended while it was not running, and says why', async () => {
  await ann.call('POST', '/api/logout')
  const problems = []
  const host = new Host({ link: ann, statePath, place: 'local', log: (line) => logged.push(line) })
  await host.run(new AbortController().signal, (problem) => problems.push(problem))
  assert.deepEqual([problems, host.online, existsSync(statePath)], [['登录已失效，需要重新加入'], false, false])
})
