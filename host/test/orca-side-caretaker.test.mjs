/** The plugin has ended: whether its machine on the left stays, by what Orca says of the plugin afterwards. Orca's command is a stand-in. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { promisify } from 'node:util'

const root = mkdtempSync(path.join(tmpdir(), 'team-sessions-caretaker-'))
after(() => rmSync(root, { recursive: true, force: true }))
const CARE = readFileSync(new URL('../orca-side/caretaker.cjs', import.meta.url), 'utf8')

/**
 * @param {object[]} states of Orca, one after the other with each `plugin list`, the last one from then on: see orca-command.mjs. `isBusy`: it gives no answer in time
 * @param {string} [begunIn] the Orca that the plugin ran in
 * @returns what was asked besides, and what was noted
 */
async function afterwards(states, begunIn = 'r1') {
  const folder = mkdtempSync(path.join(root, 'one-'))
  const [program, said, note, now] = ['orca', 'said', 'notes/left-is-off', 'states.json'].map((one) => path.join(folder, one))
  writeFileSync(now, JSON.stringify(states))
  writeFileSync(program, `#!${process.execPath}
const fs = require('node:fs')
const words = process.argv.slice(2).filter((one) => one !== '--json')
const [state, ...next] = JSON.parse(fs.readFileSync(${JSON.stringify(now)}, 'utf8'))
const isLast = state.isBusy || words[0] === 'plugin'
if (isLast && next.length > 0) fs.writeFileSync(${JSON.stringify(now)}, JSON.stringify(next))
if (words[0] === 'environment' && state.isStuck) { fs.writeFileSync(${JSON.stringify(now)}, JSON.stringify(next.length > 0 ? next : [state])); process.exit(1) }
if (words[0] === 'environment') fs.appendFileSync(${JSON.stringify(said)}, words.join(' ') + '\\n')
if (!state.isBusy) import(${JSON.stringify(new URL('orca-command.mjs', import.meta.url).href)}).then(({ printed }) => {
  const { code, answer } = printed({ environments: [{ id: 'e1', name: '团队会话' }], ...state }, words)
  console.log(JSON.stringify(answer))
  process.exitCode = code
})
`, { mode: 0o755 })
  await promisify(execFile)(process.execPath, ['-e', CARE, program, 'e1', begunIn, note, '5'], { timeout: 60_000 })
  return { asked: existsSync(said) ? readFileSync(said, 'utf8').trim() : '', noted: existsSync(note) ? readFileSync(note, 'utf8') : '' }
}
const list = (status, runtimeId = 'r1') => ({ runtimeId, plugins: [{ pluginKey: 'somebody.else', status: 'running' }, ...(status ? [{ pluginKey: 'chen.team-sessions', status }] : [])] })
const CLOSED = { runtimeId: null }
const GONE = 'environment rm --environment e1'

test('14 号: uninstalled, it is taken away, and nothing is noted', async () => {
  assert.deepEqual(await afterwards([list('idle'), list(null)]), { asked: GONE, noted: '' })
})

test('14 号: turned off before it had heard from Orca which one that is, it is taken away as well', async () => {
  assert.deepEqual(await afterwards([list('disabled')], ''), { asked: GONE, noted: 'e1' })
  assert.deepEqual(await afterwards([list('running'), list(null, 'r2')], ''), { asked: '', noted: '' })
})

test('14 号: turned off, or waiting to be approved, it is taken away, and that is noted for when it is turned on again', async () => {
  for (const status of ['disabled', 'pending']) assert.deepEqual(await afterwards([list(status)]), { asked: GONE, noted: 'e1' }, status)
})

test('14 号: updated or started again, it stays', async () => {
  assert.deepEqual(await afterwards([list('idle'), list(null), list('restarting'), list('running')]), { asked: '', noted: '' })
})

test('14 号: with Orca closed, or another one begun meanwhile, it stays', async () => {
  assert.deepEqual(await afterwards([list('running'), CLOSED]), { asked: '', noted: '' })
  assert.deepEqual(await afterwards([list(null, 'r2')]), { asked: '', noted: '' })
})

test('14 号: an Orca that is too busy to answer is asked again, and does not count as closed', async () => {
  assert.deepEqual(await afterwards([{ isBusy: true }, { isBusy: true }, list(null)]), { asked: GONE, noted: '' })
})

test('14 号: what Orca does not take away at once it is asked for again; not when the plugin is back by then', async () => {
  const stuck = { ...list(null), isStuck: true }
  assert.deepEqual(await afterwards([list(null), list(null), stuck, stuck, list(null)]), { asked: GONE, noted: '' })
  assert.deepEqual(await afterwards([list(null), list(null), stuck, stuck, list('running')]), { asked: '', noted: '' })
})
