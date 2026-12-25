/**
 * A Codex session that was rewound is several files, and each says itself how it is to be read. Reviews: Gemini, all agents, 8
 * (an older file that is packed took the session out of the list without a word) and 10 (what was said after an update of
 * Codex, or in another folder, was missed).
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { promisify } from 'node:util'
import zlib from 'node:zlib'
import { appendLines, codexFile, codexWriter, THREAD } from '../../test/codex-sessions.mjs'
import { CodexTranscript, findSession } from '../codex-files.mjs'

const canPack = { skip: zlib.zstdCompressSync ? false : 'this Node cannot compress with zstd' }
const PART = '01a00001-0000-7222-8333-444444444444'
const environment = { ...process.env }
let home
let codex

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-codex-parts-'))
  codex = path.join(home, '.codex')
  for (const name of ['CODEX_HOME', 'ORCA_USER_DATA_PATH', 'XDG_CONFIG_HOME']) delete process.env[name]
  process.env.HOME = home
})
afterEach(() => {
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

/** A chat with a question and an answer that stay, and then two more things that were taken back; it goes on in a file of its own. `first`, `then`: how each file is written. */
function rewound({ first = {}, then = {}, fields = {} } = {}) {
  const file = codexFile(codex)
  const w = codexWriter({ cwd: path.join(home, 'shop'), begun: Date.now() - 60_000, ...first })
  const says = (writer, id, words, isPaginated) => (isPaginated === false ? writer.event({ type: 'user_message', message: words }) : writer.says(id, words))
  appendLines(file, w.begins(), w.starts(), w.turn(), says(w, 'u1', '第一问', first.isPaginated))
  const kept = readFileSync(file, 'utf8')
  appendLines(file, says(w, 'u2', '收回的', first.isPaginated))
  const lines = kept.split('\n').length - 1
  const next = codexWriter({ cwd: path.join(home, 'shop'), from: lines, begun: Date.now() - 30_000, ...then })
  appendLines(codexFile(codex, THREAD, PART), next.begins({ history_base: { thread_id: THREAD, end_ordinal_exclusive: lines, end_byte_offset: Buffer.byteLength(kept) }, ...fields }), next.starts(), says(next, 'u3', '换个问法', then.isPaginated))
  return { file, next }
}

/** All that whoever follows it is told, in the order that it comes. */
async function followed() {
  const transcript = new CodexTranscript(await findSession(`codex:${THREAD}`))
  const parts = []
  do parts.push(...await transcript.read()); while (transcript.behind)
  return { texts: parts.flatMap(({ change }) => change?.item.blocks[0].text ?? []), folders: parts.flatMap(({ cwd }) => cwd ?? []) }
}

for (const [when, isPaginated] of [['after an update of Codex', [false, true]], ['after an update was taken back', [true, false]]]) {
  test(`each file is read by its own way of writing, ${when}`, async () => {
    rewound({ first: { isPaginated: isPaginated[0] }, then: { isPaginated: isPaginated[1] } })
    assert.deepEqual((await followed()).texts, ['第一问', '换个问法'])
  })
}

test('the folder of a later file is one that the session has been in: the passwords there are looked for as well', async () => {
  const pay = path.join(home, 'pay')
  mkdirSync(pay)
  rewound({ fields: { cwd: pay } })
  assert.deepEqual((await followed()).folders, [path.join(home, 'shop'), pay])
})

test('a step that was open where the chat was taken back gets no result of a later one', async () => {
  const file = codexFile(codex)
  const w = codexWriter({ cwd: path.join(home, 'shop'), begun: Date.now() - 60_000 })
  appendLines(file, w.begins(), w.starts(), w.turn(), w.says('u1', '第一问'), w.calls('c1', 'exec', 'sleep'))
  const kept = readFileSync(file, 'utf8')
  const lines = kept.split('\n').length - 1
  const next = codexWriter({ cwd: path.join(home, 'shop'), from: lines, begun: Date.now() - 30_000 })
  appendLines(codexFile(codex, THREAD, PART), next.begins({ history_base: { thread_id: THREAD, end_ordinal_exclusive: lines, end_byte_offset: Buffer.byteLength(kept) } }), next.starts(), next.says('u2', '换'), next.ran('e1', 'npm test', 'ok'))
  const transcript = new CodexTranscript(await findSession(`codex:${THREAD}`))
  const items = new Map()
  do for (const { change } of await transcript.read()) if (change) items.set(change.item.id, change.item); while (transcript.behind)
  assert.deepEqual(items.get('ctc_c1').blocks.map(({ t, input }) => [t, input.input ?? input.command]), [['use', 'sleep']])
  assert.deepEqual(items.get('e1').blocks.map(({ input }) => input.command), ['npm test'], 'it is a step of its own')
})

test('with an older file packed, a Node that cannot unpack counts the session as one that it cannot read, and whoever asks for it hears why', canPack, async () => {
  const { file } = rewound()
  writeFileSync(`${file}.zst`, zlib.zstdCompressSync(readFileSync(file)))
  rmSync(file)
  assert.deepEqual((await followed()).texts, ['第一问', '换个问法'], 'one that can reads it')
  const script = `
    import zlib from 'node:zlib'
    delete zlib.zstdDecompress
    const { listNewest } = await import(${JSON.stringify(new URL('../sessions.mjs', import.meta.url).href)})
    const { sessions, counted } = await listNewest(['codex'], 10)
    console.log(JSON.stringify([sessions.length, counted.codex.unreadable]))`
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { env: { PATH: process.env.PATH, HOME: home } })
  assert.deepEqual(JSON.parse(stdout), [0, 1])
})

test('an older file of which not even the first line is there says so, and breaks nothing else', async () => {
  const { file } = rewound()
  writeFileSync(file, '{"timestamp"')
  await assert.rejects(findSession(`codex:${THREAD}`), /这个会话回退过，回退以前的文件现在读不出来/)
})
