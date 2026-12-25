/** Where the agents wrote down which folder a session is about: files as each of them writes them, in a home folder made for the test. */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { traceOf } from './session-files'

const ID = '019f0000-1111-7222-8333-444444444444'
const RESUME = ['codex', '-c', 'tui.resume_cwd=current', 'resume', ID]
const DAY = ['sessions', '2026', '12', '20']
const ROLLOUT = `rollout-2026-12-20T09-15-48-${ID}.jsonl`
let home: string
let orca: string

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-sessions-files-'))
  orca = path.join(home, 'orca-data')
  process.env.HOME = process.env.USERPROFILE = home
  process.env.ORCA_USER_DATA_PATH = orca
  delete process.env.CLAUDE_CONFIG_DIR
})
afterEach(() => {
  rmSync(home, { recursive: true, force: true })
  delete process.env.ORCA_USER_DATA_PATH
})

/** @returns where the file is */
function put(way: string[], ...lines: unknown[]): string {
  const file = path.join(...way)
  const text = lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n') + '\n'
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, file.endsWith('.zst') ? zstdCompressSync(text) : text)
  return file
}
const began = (cwd: string, id = ID) => ({ timestamp: '2026-12-20T09:15:48Z', type: 'session_meta', payload: { id, cwd, source: 'vscode', history_mode: 'paginated' } })
const turnIn = (cwd: string) => ({ type: 'turn_context', payload: { cwd, model: 'gpt-6-astra' } })

test('a session of Codex’s is in the folder that its file says, on Windows as well, with blanks and Chinese letters', async () => {
  for (const folder of ['/home/安/web', 'C:\\Users\\陈 工\\Documents\\Codex\\2026-11-17\\ca']) {
    put([home, '.codex', ...DAY, ROLLOUT], began(folder), { type: 'response_item', payload: { type: 'message', role: 'user', content: '"cwd": "/not/this"' } })
    assert.deepEqual(await traceOf('codex', ID), { folder, words: RESUME })
  }
  assert.equal(await traceOf('codex', '019f0000-1111-7222-8333-000000000000'), null, 'one that is not here, as in WSL')
})

test('where a session of Codex’s went on in another folder, that one counts; not the folder of the session it branched off, nor one that only the text names', async () => {
  put([home, '.codex', ...DAY, ROLLOUT],
    began('/first'), began('/parent', 'another'), 'not JSON "cwd"', turnIn('/first'), turnIn('/second'),
    { type: 'event_msg', payload: { type: 'thread_settings_applied', thread_id: 'another', thread_settings: { cwd: '/parent' } } },
    { type: 'response_item', payload: { type: 'function_call_output', output: '{"cwd":"/printed"}' } })
  assert.equal((await traceOf('codex', ID))?.folder, '/second')
  put([home, '.codex', ...DAY, ROLLOUT], began('/first'), { type: 'event_msg', payload: { type: 'thread_settings_applied', thread_id: ID, thread_settings: { cwd: '/moved' } } })
  assert.equal((await traceOf('codex', ID))?.folder, '/moved')
})

test('Codex packs a session that was not used for a week; one that was used again is there unpacked, and that is the newer one', async () => {
  put([home, '.codex', ...DAY, `${ROLLOUT}.zst`], began('/packed'), 'x'.repeat(300_000), turnIn('/packed/later'))
  assert.equal((await traceOf('codex', ID))?.folder, '/packed/later')
  put([home, '.codex', ...DAY, ROLLOUT], began('/unpacked'))
  assert.equal((await traceOf('codex', ID))?.folder, '/unpacked')
  writeFileSync(path.join(home, '.codex', ...DAY, `${ROLLOUT.replace(ID, 'broken')}.zst`), 'not packed at all')
  await assert.rejects(traceOf('codex', 'broken'))
})

test('Codex is told which data folder has the session only where Orca’s accounts do not all have it', async () => {
  const account = (name: string) => path.join(orca, 'codex-accounts', name, 'home')
  // As Orca does it by default: the accounts share the sessions of ~/.codex.
  put([home, '.codex', ...DAY, ROLLOUT], began('/web'))
  mkdirSync(account('a'), { recursive: true })
  symlinkSync(path.join(home, '.codex', 'sessions'), path.join(account('a'), 'sessions'))
  mkdirSync(account('new'), { recursive: true }) // nothing was ever started with it
  assert.deepEqual(await traceOf('codex', ID), { folder: '/web', words: RESUME })
  mkdirSync(path.join(account('b'), 'sessions'), { recursive: true })
  assert.deepEqual(await traceOf('codex', ID), { folder: '/web', words: RESUME, codexHome: path.join(home, '.codex') })
  const other = ID.replace('019f', '019e')
  put([account('b'), ...DAY, ROLLOUT.replace(ID, other)], began('/b', other))
  assert.equal((await traceOf('codex', other))?.codexHome, account('b'))
  const old = ID.replace('019f', '019d')
  put([orca, 'codex-runtime-home', 'home', ...DAY, ROLLOUT.replace(ID, old)], began('/old', old))
  assert.equal((await traceOf('codex', old))?.codexHome, path.join(orca, 'codex-runtime-home', 'home'))
})

test('the folder that Windows writes the long way is one that PowerShell can go to', async () => {
  put([home, '.codex', ...DAY, ROLLOUT], began('\\\\?\\C:\\web'))
  assert.equal((await traceOf('codex', ID))?.folder, 'C:\\web')
})

test('the other agents’ sessions are in the folder where they began, each in its own kind of file; what is typed is what each of them goes on by', async () => {
  const inWeb = (more: object) => [{ type: 'mode', sessionId: ID }, { type: 'user', cwd: '/web', ...more }, { type: 'user', cwd: '/web/later', ...more }]
  put([home, '.claude', 'projects', '-web', `${ID}.jsonl`], ...inWeb({ sessionId: ID }))
  put([home, '.codebuddy', 'projects', 'web', `${ID}.jsonl`], ...inWeb({ sessionId: ID }))
  put([home, '.qoder', 'projects', '-web', `${ID}.jsonl`], { type: 'workspace-directories', directories: ['/web'] }, { type: 'user', cwd: '/later' })
  put([home, '.factory', 'sessions', '-web', `${ID}.jsonl`], { type: 'session_start', id: ID, cwd: '/web' }, { type: 'message' })
  put([home, '.copilot', 'session-state', ID, 'events.jsonl'], { type: 'session.start', data: { sessionId: ID, context: { cwd: '/web', branch: 'main' } } })
  const [pi, omp, prime] = [['.pi', 'agent'], ['.omp', 'agent'], ['.prime', 'agent']].map((way) => put([home, ...way, 'sessions', '--web--', `2026-12-20T09-15-48-000Z_${ID}.jsonl`], { type: 'session', id: ID, cwd: '/web' }))
  const typed = {
    claude: ['claude', '--resume', ID], codebuddy: ['codebuddy', '--resume', ID], qoder: ['qodercli', '--resume', ID], droid: ['droid', '--resume', ID],
    copilot: ['copilot', `--resume=${ID}`], pi: ['pi', '--session', pi], omp: ['omp', '--resume', omp], 'prime-agent': ['prime-agent', '--resume', prime]
  } as const
  for (const [kind, words] of Object.entries(typed)) assert.deepEqual(await traceOf(kind as keyof typeof typed, ID), { folder: '/web', words }, kind)
})

test('a file that names no folder is as good as none', async () => {
  put([home, '.codex', ...DAY, ROLLOUT], { type: 'session_meta', payload: { id: ID, cwd: 7 } }, { type: 'turn_context', payload: { cwd: '' } })
  put([home, '.claude', 'projects', '-web', `${ID}.jsonl`], { type: 'user', cwd: null })
  assert.deepEqual([await traceOf('codex', ID), await traceOf('claude', ID)], [null, null])
})
