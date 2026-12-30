/** Sessions from before a moment, batch by batch: as the program on a computer answers for them. The batches are put together for the panel in `src/own-list.ts`. */
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import zlib from 'node:zlib'
import { appendLines, codexFile, codexWriter } from '../../test/codex-sessions.mjs'
import { Host } from '../host.mjs'
import { listNewest, listOlder } from '../sessions.mjs'

const environment = { ...process.env }
const BOTH = ['claude', 'codex']
const HOUR = 3_600_000
/** When the newest of the made-up sessions was used. */
const LATEST = Date.parse('2026-12-20T08:00:00.000Z')
let home
let cwd

beforeEach(async () => {
  await listOlder([], Infinity, 1) // begins anew: what was found for the test before is not gone on with
  home = mkdtempSync(path.join(tmpdir(), 'team-older-'))
  cwd = path.join(home, 'shop')
  mkdirSync(cwd)
  for (const name of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'ORCA_USER_DATA_PATH', 'XDG_CONFIG_HOME']) delete process.env[name]
  process.env.HOME = home
})
afterEach(() => {
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

const usedAt = (file, at) => utimesSync(file, at / 1_000, at / 1_000)
const nameOf = (nth) => `00000000-0000-4000-8000-${String(nth).padStart(12, '0')}`
/** A session of Claude's in which something was asked, last used `at`. @returns its file */
function claudes(nth, at, words = `问 ${nth}`, { fields = {}, project = '-shop', size = 0 } = {}) {
  const folder = path.join(home, '.claude', 'projects', project)
  mkdirSync(folder, { recursive: true })
  const file = path.join(folder, `${nameOf(nth)}.jsonl`)
  const says = (type, uuid, message, parentUuid = null) => `${JSON.stringify({ type, uuid, parentUuid, isSidechain: false, timestamp: '2026-01-01T00:00:00.000Z', cwd, sessionId: nameOf(nth), version: '1', message, ...fields })}\n`
  writeFileSync(file, says('user', 'u', { role: 'user', content: words }) + says('assistant', 'a', { id: 'm', role: 'assistant', model: 'claude-opus', content: [{ type: 'text', text: `答 ${nth}${'。'.repeat(size)}` }] }, 'u'))
  usedAt(file, at)
  return file
}
/** One of Codex's. The day in its name, when it began, is the same for all. */
function codexs(nth, at, words = `问 ${nth}`, fields = {}) {
  const [file, w] = [codexFile(path.join(home, '.codex'), nameOf(nth)), codexWriter({ thread: nameOf(nth), cwd })]
  appendLines(file, w.begins(fields), w.starts(), w.turn(), w.says('u1', words), w.replies('a1', `答 ${nth}`), w.ends())
  usedAt(file, at)
  return file
}
/** All there are before a moment, in batches of so many; each goes on after the last one that was given. */
async function throughAll(limit, before = Infinity, between = (_batch) => {}) {
  const all = []
  for (let from = before, nth = 0; ; nth++) {
    const batch = await listOlder(BOTH, from, limit)
    all.push(...batch)
    if (batch.length < limit) return all
    from = batch.at(-1).usedAt
    between(nth)
  }
}
const titles = (sessions) => sessions.map(({ title }) => title)

test('goes back batch by batch through Claude’s and Codex’s together, by when their files changed; what programs ran is there and says so, and what another agent had is not', async () => {
  const kinds = [
    (nth, at) => claudes(nth, at), (nth, at) => codexs(nth, at),
    (nth, at) => codexs(nth, at, `问 ${nth}`, { source: 'exec', originator: 'codex_exec' }), (nth, at) => claudes(nth, at, `问 ${nth}`, { fields: { entrypoint: 'sdk-cli' } })
  ]
  for (let nth = 0; nth < 23; nth++) kinds[nth % 4](nth, LATEST - nth * HOUR)
  codexs(90, LATEST - 3.5 * HOUR, '子智能体的', { source: { subagent: 'review' }, thread_source: 'subagent' })
  const all = await throughAll(5)
  assert.deepEqual(titles(all), Array.from({ length: 23 }, (_, nth) => `问 ${nth}`))
  assert.deepEqual(all.map(({ byProgram }) => byProgram), Array.from({ length: 23 }, (_, nth) => nth % 4 > 1))
  assert.deepEqual(titles(await listOlder(BOTH, LATEST - 20 * HOUR, 50)), ['问 21', '问 22'], 'what was used at that very moment was given before')
  assert.deepEqual(titles(await listOlder(['claude'], Infinity, 3)), ['问 0', '问 3', '问 4'], 'where the server takes none of Codex’s')
})

test('sessions that were all used in the same millisecond are each given once, in the same order each time', async () => {
  for (let nth = 0; nth < 40; nth++) (nth % 2 ? claudes : codexs)(nth, LATEST)
  const all = await throughAll(7)
  assert.deepEqual(titles(all).sort(), Array.from({ length: 40 }, (_, nth) => `问 ${nth}`).sort())
  assert.deepEqual(titles(await throughAll(50)), titles(all))
  assert.ok(all.every(({ usedAt: at }) => Math.floor(at) === LATEST), 'and it still is that millisecond')
})

test('what is begun, used again or deleted while one goes back brings no session twice and hides none', async () => {
  const files = Array.from({ length: 30 }, (_, nth) => (nth % 2 ? claudes : codexs)(nth, LATEST - nth * HOUR))
  const all = await throughAll(5, LATEST + 1, (nth) => {
    claudes(100 + nth, Date.now()) // a new one
    usedAt(files[nth * 5], Date.now()) // one that was given is used again
    rmSync(files[nth * 5 + 1])
    if (nth === 1) usedAt(files[22], Date.now()) // one that was not given yet is used again: it is given where it was, and is among the newest as well
    if (nth === 2) rmSync(files[25])
  })
  assert.deepEqual(titles(all), Array.from({ length: 30 }, (_, nth) => `问 ${nth}`).filter((title) => title !== '问 25'))
})

test('where only some of them count, a batch has as many of those as were asked for, however many others stand in between (V7: it was cut first, and the list ended there)', async () => {
  for (let nth = 0; nth < 40; nth++) (nth % 2 ? claudes : codexs)(nth, LATEST - nth * HOUR)
  const isWanted = ({ id }) => Number(id.slice(-12)) % 10 === 9
  const batch = await listOlder(BOTH, Infinity, 3, { isWanted })
  assert.deepEqual(titles(batch), ['问 9', '问 19', '问 29'])
  assert.deepEqual(titles(await listOlder(BOTH, batch.at(-1).usedAt, 3, { isWanted })), ['问 39'])
})

test('a clock that jumped: files from the future are the first, those from 1970 the last, and each is given once', async () => {
  claudes(1, Date.parse('2099-01-01T00:00:00.000Z'), '以后的')
  codexs(2, LATEST, '现在的')
  codexs(3, 1_000, '一九七零年的')
  claudes(4, 0, '最早的')
  assert.deepEqual(titles(await throughAll(1)), ['以后的', '现在的', '一九七零年的', '最早的'])
})

test('a file that is being written, one in which nobody said a word, one that is no session, and a folder and a file that may not be read hide none of the others', { skip: process.getuid?.() === 0 }, async () => {
  const at = (nth) => LATEST - nth * HOUR
  claudes(1, at(1))
  const written = claudes(2, at(2), '写到一半的')
  writeFileSync(written, readFileSync(written).subarray(0, -30)) // its last line has no end yet
  usedAt(written, at(2))
  const begun = codexs(3, at(3))
  writeFileSync(begun, readFileSync(begun).subarray(0, 200)) // not even its first line has
  usedAt(begun, at(3))
  const silent = claudes(4, at(4), '')
  writeFileSync(silent, `${JSON.stringify({ type: 'mode', uuid: 'x', cwd, sessionId: nameOf(4) })}\n`)
  usedAt(silent, at(4))
  const garbled = claudes(5, at(5))
  writeFileSync(garbled, Buffer.from([0xff, 0x00, 0x7b, 0x0a, 0x7b, 0x22, 0x0a]))
  usedAt(garbled, at(5))
  const closedFile = codexs(6, at(6))
  claudes(7, at(7), '不让读的项目', { project: '-closed' })
  const closed = path.join(home, '.claude', 'projects', '-closed')
  codexs(8, at(8))
  chmodSync(closedFile, 0)
  chmodSync(closed, 0)
  try {
    assert.deepEqual(titles(await throughAll(2)), ['问 1', '写到一半的', '问 8'])
  } finally {
    chmodSync(closed, 0o700)
  }
})

test('one that Codex has compressed is given like any other where Node can read it', { skip: zlib.zstdCompressSync ? false : 'this Node cannot compress with zstd' }, async () => {
  const file = codexs(1, LATEST)
  writeFileSync(`${file}.zst`, zlib.zstdCompressSync(readFileSync(file)))
  rmSync(file)
  usedAt(`${file}.zst`, LATEST - HOUR)
  codexs(2, LATEST - 2 * HOUR)
  assert.deepEqual(titles(await throughAll(1)), ['问 1', '问 2'])
})

/** Asks the program the way the server does. `features`: what the server says that it can do. */
async function ask(params, features = ['codex']) {
  const stop = new AbortController()
  let answer
  const link = {
    server: 'http://team',
    callUntilReached: async () => ({ id: 'host' }),
    listen: async (address, onEvent) => onEvent({ type: 'call', data: { callId: 'c', method: 'sessions.list', params } }),
    call: async (method, address, body) => {
      if (address === '/api/features') return { features }
      answer = body
      stop.abort()
    }
  }
  await new Host({ link, statePath: path.join(home, 'state.json'), place: 'local', log: () => {} }).run(stop.signal)
  for (let i = 0; !answer && i < 500; i++) await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(answer?.error, undefined)
  return answer.value
}

test('what the program answers is cut like its first list, and says when each was used by its file, whatever its words say', async () => {
  const secret = 'hunter2hunter2xyz'
  writeFileSync(path.join(cwd, '.env'), `DB_PASSWORD=${secret}\n`)
  const long = `他说：“把 \`a "b" 'c'\` 换掉”\n第二行 ${secret} ${'很长'.repeat(80)}`
  claudes(1, LATEST, long)
  codexs(2, LATEST - HOUR, long, { source: 'exec' })
  const { older, agents } = await ask({ everyAgent: true, before: LATEST + 1, limit: 50 })
  assert.deepEqual(agents, BOTH)
  assert.deepEqual(older.map(({ id, updatedAt, byProgram, project, model }) => [id, Math.floor(updatedAt), byProgram, project, model]), [
    [nameOf(1), LATEST, undefined, 'shop', 'claude-opus'], [`codex:${nameOf(2)}`, LATEST - HOUR, true, 'shop', 'gpt-6']
  ])
  for (const { title } of older) assert.match(title, /^他说：“把 `a "b" 'c'` 换掉” 第二行 hunter2/)
  assert.ok(older.every(({ title }) => title.length === 60))
  assert.deepEqual((await ask({ everyAgent: true, before: LATEST + 1, limit: 50 }, [])).agents, ['claude'], 'a server that takes none of Codex’s is told of none')
})

test('the first list is the newest of all agents together, with what programs ran among them, and says since when it has all: the older ones that follow leave no gap', async () => {
  const add = (nth) => (nth % 2 ? claudes(nth, LATEST - nth * HOUR) : codexs(nth, LATEST - nth * HOUR, `问 ${nth}`, nth % 4 ? { source: 'exec' } : {}))
  for (let nth = 0; nth < 204; nth++) add(nth)
  const { sessions, allSince } = await ask({ everyAgent: true })
  const until = (end) => Array.from({ length: end }, (_, nth) => nth)
  assert.deepEqual(titles(sessions), until(200).map((nth) => `问 ${nth}`))
  assert.deepEqual(sessions.flatMap(({ byProgram }, nth) => (byProgram ? [nth] : [])), until(200).filter((nth) => nth % 4 === 2), 'each says so')
  const { older } = await ask({ everyAgent: true, before: allSince, limit: 50 })
  assert.deepEqual(titles(older), ['问 199', '问 200', '问 201', '问 202', '问 203'], 'the last one that was listed comes again')
  for (const nth of [193, 195, 197, 199, 201]) rmSync(path.join(home, '.claude', 'projects', '-shop', `${nameOf(nth)}.jsonl`))
  assert.equal((await ask({ everyAgent: true })).allSince, undefined, 'nothing is older')
  assert.ok((await ask()).every(({ byProgram, id }) => !byProgram && !id.includes(':')), 'a plugin from before is told of what people had with Claude')
})

test('the batches that follow on each other are of the files as they were found for the first of them; who begins anew is told of all there is now', async () => {
  for (const nth of [0, 1, 2, 4]) claudes(nth, LATEST - nth * HOUR)
  const [first] = await listOlder(BOTH, Infinity, 1)
  claudes(3, LATEST - 3 * HOUR)
  rmSync(path.join(home, '.claude', 'projects', '-shop', `${nameOf(2)}.jsonl`))
  assert.deepEqual(titles(await listOlder(BOTH, first.usedAt, 9)), ['问 1', '问 2', '问 4'], 'also one that is gone since: what was read of it is not looked for again within these seconds')
  assert.deepEqual(titles(await listOlder(BOTH, first.usedAt, 9)), ['问 1', '问 3', '问 4'])
})

// Against: a new colleague's panel asked six times for the first list of a computer with 350 sessions, each read all of them, and it took over two minutes.
test('two lists that are asked for at once read each file once between them; one that changed meanwhile is read again', async () => {
  for (let nth = 0; nth < 12; nth++) (nth % 2 ? claudes : codexs)(nth, LATEST - nth * HOUR)
  const [one, other] = await Promise.all([listNewest(BOTH, 20), listNewest(BOTH, 20)])
  assert.deepEqual([one.took.anew + other.took.anew, titles(other.sessions)], [12, titles(one.sessions)])
  const { slowest } = one.took.slowest ? one.took : other.took
  assert.ok(BOTH.includes(slowest.kind) && slowest.size > 0 && !JSON.stringify(slowest).includes(home))
  claudes(3, LATEST + HOUR, '改过的')
  const again = await Promise.all([listNewest(BOTH, 20), listNewest(BOTH, 20)])
  assert.deepEqual([again[0].took.anew + again[1].took.anew, again.map(({ sessions }) => sessions[0].title)], [1, ['改过的', '改过的']])
})

test('with 5,000 files a batch is there within a second or two, the tenth as the first', async (t) => {
  for (let nth = 0; nth < 5_000; nth++) (nth % 2 ? claudes : codexs)(nth, LATEST - nth * 60_000, `问 ${nth}`, nth % 2 ? { size: nth < 600 ? 100_000 : 0 } : nth % 8 ? { source: 'exec' } : {})
  const took = []
  let before = Infinity
  for (let nth = 0; nth < 10; nth++) {
    const from = performance.now()
    const batch = await listOlder(BOTH, before, 51)
    took.push(Math.round(performance.now() - from))
    assert.equal(batch.length, 51)
    before = batch[49].usedAt
  }
  t.diagnostic(`first batch ${took[0]} ms, tenth ${took[9]} ms (all: ${took.join(', ')})`)
  // Not the longest of them: the machine that this runs on has other work as well.
  assert.ok(took.toSorted((a, b) => a - b)[5] < 2_000, `it took ${took.join(', ')} ms`)
})
