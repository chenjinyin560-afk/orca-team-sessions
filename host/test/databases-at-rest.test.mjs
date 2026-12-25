/**
 * What an agent, or Orca, keeps in a database is read whether that has it open or not, and reading leaves nothing beside it: two
 * files, `-wal` and `-shm`, lay in Orca's own folder after each look while Orca was closed.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, afterEach, test } from 'node:test'
import { ALL } from '../../test/agent-own.mjs'
import { databaseIn } from '../../test/agent-databases.mjs'

const environment = { ...process.env }
// Orca's code asks once where the home folder is, when it is loaded.
const home = process.env.HOME = mkdtempSync(path.join(tmpdir(), 'at-rest-'))
for (const name of Object.keys(process.env)) if (/^(?:XDG_|ORCA_|OPENCODE_)|_HOME$/.test(name)) delete process.env[name]
const { describeSession, findSession, followSession } = await import('../sessions.mjs')
const { credentialsIn } = await import('../credential-table.mjs')
const cwd = path.join(home, 'shop')

afterEach(() => {
  rmSync(home, { recursive: true, force: true })
  mkdirSync(home)
})
after(() => {
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

/** Every file here, and all that is in it. */
const files = () => readdirSync(home, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => path.join(one.parentPath, one.name)).sort().map((file) => [file, readFileSync(file).toString('latin1')])
const databaseHere = () => files().find(([, text]) => text.startsWith('SQLite format 3'))[0]
async function said(id) {
  const session = await describeSession(await findSession(id))
  return (await followSession(session).read()).flatMap(({ change }) => change?.item?.blocks ?? []).map(({ text }) => text).filter(Boolean)
}

for (const [name, { isInDatabase, begin }] of Object.entries(ALL)) {
  if (!isInDatabase) continue
  test(`${name}: what is said is read while its program has the database open and once that has closed it, and nothing is left beside it then`, async () => {
    const session = begin({ home, cwd })
    session.person('第一问')
    session.agent('第一答')
    const was = files()
    assert.deepEqual(await said(session.id), ['第一问', '第一答'])
    assert.deepEqual(files(), was, 'closed')

    const program = new DatabaseSync(databaseHere())
    program.prepare('SELECT count(*) FROM sqlite_master').get()
    session.person('开着的时候问的')
    assert.ok(files().find(([file]) => file.endsWith('-wal'))[1].length > 0, 'it is not in the database itself yet')
    assert.deepEqual(await said(session.id), ['第一问', '第一答', '开着的时候问的'])
    program.close()

    session.agent('关了以后答的')
    const then = files()
    assert.deepEqual(then.map(([file]) => file), was.map(([file]) => file), 'its program took them away')
    assert.deepEqual(await said(session.id), ['第一问', '第一答', '开着的时候问的', '关了以后答的'])
    assert.deepEqual(files(), then, 'closed again')
  })
}

// Orca keeps this one open for some seconds, for the next look. Read as a file that does not change, it would go on to say what it said first.
test('antigravity: what it calls a session is what its database says now, however soon after the last look', async () => {
  const session = ALL.antigravity.begin({ home, cwd })
  session.person('第一问')
  session.agent('第一答')
  const { run } = databaseIn(path.join(home, '.gemini', 'antigravity-cli', 'conversation_summaries.db'), 'CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT)')
  run('INSERT INTO conversation_summaries VALUES (?, ?)', session.id.split(':')[1], '先叫这个')
  const titled = async () => (await describeSession(await findSession(session.id))).title
  assert.equal(await titled(), '先叫这个')
  run('UPDATE conversation_summaries SET title = ?', '后来叫这个')
  session.person('第二问')
  assert.equal(await titled(), '后来叫这个')
})

test('keys in a database are found the same way, in a folder whose name an address would write differently, and in a database of the kind that has nothing beside it', () => {
  const at = path.join(home, '小李 100% #1?', 'data.sqlite3')
  const { run } = databaseIn(at, 'CREATE TABLE credential (id TEXT, value TEXT)')
  run('INSERT INTO credential VALUES (?, ?)', 'a', 'made-up-1')
  const was = files()
  assert.match(credentialsIn(at), /made-up-1/)
  assert.deepEqual(files(), was)
  const plain = new DatabaseSync(at)
  plain.exec("PRAGMA journal_mode = DELETE; INSERT INTO credential VALUES ('b', 'made-up-2')")
  assert.match(credentialsIn(at), /made-up-1.*made-up-2/)
  plain.close()
  assert.throws(() => credentialsIn(path.join(home, 'none.db')), { errcode: 14 }, 'what SQLite says of one that is not there')
})
