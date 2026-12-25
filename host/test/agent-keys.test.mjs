/**
 * The keys that the 26 agents keep on a computer are left out of what is shared, wherever each keeps them. Reviews: Gemini,
 * all agents, 3 (places that were not looked at, a database read as a text); Codex, all agents, 6, and fix, 9 (a title went to
 * the server before they were known); the first check of sharing, 4 (a file that cannot be read said nothing).
 */
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, test } from 'node:test'
import { KEYS, UNSHARED } from '../../test/agent-keys.mjs'
import { put } from '../../test/agent-sample.mjs'
import { accountOf, SignIns } from '../account-files.mjs'
import { AGENT_ACCOUNT, createCleaner } from '../clean.mjs'
import { OTHERS } from '../agents.mjs'

const environment = { ...process.env }
let home

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-keys-'))
  for (const name of Object.keys(process.env)) if (/^(?:XDG_|ORCA_|OPENCODE_|PI_|APPDATA|LOCALAPPDATA)|_(?:HOME|DIR|CONFIG_DIR|HOME_OVERRIDE|CONFIG_FILE)$/.test(name)) delete process.env[name]
  process.env.HOME = home
  // Of Claude's folders only those count in which there can be sessions.
  for (const folder of ['.claude', path.join('.claude-accounts', 'second'), 'elsewhere']) mkdirSync(path.join(home, folder, 'projects'), { recursive: true })
})
afterEach(() => {
  for (const name of Object.keys(process.env)) if (!(name in environment)) delete process.env[name]
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

/** What others see of these words, said in a session of this agent. */
async function shown(kind, words) {
  const cleaner = await createCleaner({ projectRoot: home, home })
  cleaner.learn(await accountOf(kind))
  return cleaner.clean({ id: 'a', kind: 'user', blocks: [{ t: 'text', text: words }] }).item.blocks[0].text
}

test('there is a place for each of the 26, and none of these keys is known by its shape', async () => {
  assert.deepEqual([...new Set(KEYS.map(({ agent }) => agent))].sort(), ['claude', ...OTHERS].sort())
  const words = KEYS.map(({ key }) => key).join(' 和 ')
  for (const kind of ['claude', ...OTHERS]) assert.equal(await shown(kind, words), words, `${kind}: with none of the files there, nothing is left out`)
})

for (const { agent, at, key, isGuess, write, env } of KEYS) {
  test(`${agent}: the key in ${at} is left out where it stands alone${isGuess ? ' (whether it is really there is a guess)' : ''}`, async () => {
    write(home)
    Object.assign(process.env, env(home))
    assert.doesNotMatch(await shown(agent, `输出里只有这一个 ${key}，前后没说是什么`), /Rt7-Qx81/)
    const { isUnread } = await accountOf(agent)
    assert.equal(isUnread, false)
  })
}

test('of a database only the tables with logins are read: nothing that was said in a session that nobody shared, and no key from there', async () => {
  const databases = KEYS.filter(({ at }, nth) => /\.(?:db|sqlite3|vscdb)|db\/mine/.test(at) && KEYS.findIndex((one) => one.at === at) === nth)
  assert.ok(databases.length >= 8)
  for (const { agent, at, write, env } of databases) {
    write(home)
    Object.assign(process.env, env(home))
    const account = JSON.stringify(await accountOf(agent))
    assert.deepEqual([account.includes(UNSHARED), account.includes('Other')], [false, false], `${agent}: ${at}`)
    for (const name of Object.keys(env(home))) delete process.env[name]
  }
})

test('on a Node that reads no databases, one with keys in it counts as a file that cannot be read, so that its owner is asked before anything is shared', async (t) => {
  KEYS.find(({ at }) => at.endsWith('state.vscdb')).write(home)
  t.mock.method(process, 'getBuiltinModule', () => undefined)
  assert.equal((await accountOf('cursor')).isUnread, true)
  assert.equal((await accountOf('gemini')).isUnread, false)
})

test('of Claude’s own notes only the login and its servers are read, and not what somebody asked once; while they are just being written, what was there before counts', async () => {
  const file = path.join(home, '.claude.json')
  const said = 'bob.elsewhere@example.org 说的 Rt7-Qx81-Lm44-Zp90-Asked'
  const note = (key) => ({ primaryApiKey: key, projects: { '/x': { history: [{ display: said }] } } })
  put(file, JSON.stringify(note('Rt7-Qx81-Lm44-Zp90-Own01')))
  assert.equal(await shown('claude', said), said)
  assert.doesNotMatch(await shown('claude', 'Rt7-Qx81-Lm44-Zp90-Own01'), /Own01/)
  writeFileSync(file, '{ "primaryApiKey": "Rt7-Qx81')
  assert.doesNotMatch(await shown('claude', 'Rt7-Qx81-Lm44-Zp90-Own01'), /Own01/)
  assert.equal((await accountOf('claude')).isUnread, false)
})

test('the address of a repository is nobody’s, though it looks like that of a person', async () => {
  put(path.join(home, '.codex', 'config.toml'), 'marketplace = "git@github.com:acme/tools.git"\nemail = "ann@example.com"\n')
  assert.equal(await shown('codex', 'git@github.com:ann/web 是谁的？问 ann@example.com'), 'git@github.com:ann/web 是谁的？问 [REDACTED:account-email]')
})

test('whoever follows a session hears of another login once, and not each time that it looks', async () => {
  const file = path.join(home, '.gemini', 'oauth_creds.json')
  put(file, JSON.stringify({ access_token: 'Rt7-Qx81-Lm44-Zp90-First1' }))
  const signIns = new SignIns('gemini')
  const heard = async () => (await signIns.news()).map(({ record }) => [record.type, record.keys.map(({ value }) => value)])
  assert.deepEqual(await heard(), [[AGENT_ACCOUNT, ['Rt7-Qx81-Lm44-Zp90-First1']]])
  assert.deepEqual(await heard(), [])
  put(file, JSON.stringify({ access_token: 'Rt7-Qx81-Lm44-Zp90-Second2' }))
  assert.deepEqual(await heard(), [[AGENT_ACCOUNT, ['Rt7-Qx81-Lm44-Zp90-Second2']]])
})

test('what was written last into a database, and still stands beside it, counts as well', async () => {
  const file = path.join(home, '.local', 'share', 'opencode', 'opencode.db')
  mkdirSync(path.dirname(file), { recursive: true })
  const database = new DatabaseSync(file)
  try {
    database.exec('PRAGMA journal_mode = WAL; CREATE TABLE credential (id TEXT, value TEXT)')
    await shown('opencode', '先读过一次')
    database.prepare('INSERT INTO credential VALUES (?, ?)').run('c', JSON.stringify({ type: 'api', key: 'Rt7-Qx81-Lm44-Zp90-Beside' }))
    assert.doesNotMatch(await shown('opencode', 'Rt7-Qx81-Lm44-Zp90-Beside'), /Beside/)
  } finally {
    database.close()
  }
  appendFileSync(path.join(path.dirname(file), 'opencode.log'), 'Rt7-Qx81-Lm44-Zp90-InALog\n')
  assert.match(await shown('opencode', 'Rt7-Qx81-Lm44-Zp90-InALog'), /InALog/, 'a log is no place for a login, and is not read')
})
