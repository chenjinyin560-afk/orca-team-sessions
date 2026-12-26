/**
 * A second copy of the plugin in the same Orca, which is asked over a socket and by its command, both for real; only who
 * answers is a stand-in. Guards: the owner's report of 12-24, that whoever installs it from its address beside the one from a
 * package is sent to an administrator though they are in the team already.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { orcaIn } from '../../test/stand-ins.mjs'
import { standInRuntime, type StandInOrca } from './testing'
import type { Answer } from '../protocol'
import type { Parts } from '../worker/parts'
import { answerCopies, copiesOf } from './index'

const [ADDRESS, FOLDER] = ['someone.team-sessions', 'local.team-sessions']
const environment = { ...process.env }
let root: string
let orca: StandInOrca
let command: Awaited<ReturnType<typeof orcaIn>>
/** Where Orca keeps the one that this is, installed from its address. */
let here: string

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'ts-copies-'))
  Object.assign(process.env, { HOME: root, USERPROFILE: root, ORCA_USER_DATA_PATH: path.join(root, 'orca'), ORCA_APP_RESOURCES_PATH: root })
  orca = await standInRuntime(path.join(root, 'orca'), {})
  command = await orcaIn(root, { ok: true, result: {} })
  here = pathToFileURL(path.join(root, 'orca', 'plugins', ADDRESS, '0f0f', 'src', 'two-copies', 'index.ts')).href
})
afterEach(() => {
  orca.end()
  for (const name of ['ORCA_USER_DATA_PATH', 'ORCA_APP_RESOURCES_PATH']) delete process.env[name]
  Object.assign(process.env, environment)
  rmSync(root, { recursive: true, force: true })
})

const plugin = (pluginKey: string, about: object = {}) => ({ pluginKey, version: '0.2.0', status: 'running', isDev: false, source: { kind: 'git' }, ...about })
const old = (about: object = {}) => plugin(FOLDER, { version: '0.1.0', source: { kind: 'local-path' }, ...about })
const has = (...plugins: unknown[]) => { orca.answers['plugins.list'] = () => plugins }
/** What Orca has written down for a copy: `login` as a value of its own, or sealed. */
function keeps(key: string, file: 'storage.json' | 'secrets.json.enc', content: object | string): void {
  const folder = path.join(root, 'orca', 'plugins-data', key)
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, file), typeof content === 'string' ? content : JSON.stringify(content))
}
async function ask<T>(name: string, input?: unknown, from = here): Promise<Answer<T>> {
  const handlers = new Map<string, (input: unknown) => Promise<unknown>>()
  answerCopies({ orca: { panels: { handle: (what: string, handler: (input: unknown) => Promise<unknown>) => void handlers.set(what, handler) }, log: () => {} } } as unknown as Parts, from)
  return await handlers.get(name)!(input) as Answer<T>
}
const other = async (from = here) => {
  const answer = await ask('copies.other', undefined, from)
  return answer.ok ? answer.value : answer.text
}

test('the one that was unpacked from a package is told with its version, and as connected where Orca keeps a login for it, sealed or not', async () => {
  has(plugin('acme.other-plugin'), old(), plugin(ADDRESS))
  assert.deepEqual(await other(), { version: '0.1.0', from: 'folder', isConnected: false })
  keeps(FOLDER, 'secrets.json.enc', { version: 1, format: 'electron-safe-storage-v1', ciphertexts: { login: 'c2VhbGVk' } })
  assert.deepEqual(await other(), { version: '0.1.0', from: 'folder', isConnected: true })
  rmSync(path.join(root, 'orca', 'plugins-data'), { recursive: true })
  keeps(FOLDER, 'storage.json', { login: '{"token":"NEVER-the-token"}', 'job 1': {} })
  const answer = JSON.stringify(await ask('copies.other'))
  assert.ok(answer.includes('"isConnected":true') && !answer.includes('NEVER'), answer)
})

test('who has left, or has broken files, is in no team there; who joined without connecting this computer is, and only reads', async () => {
  has(old(), plugin(ADDRESS))
  keeps(FOLDER, 'storage.json', { left: '[]', login2: '' })
  keeps(FOLDER, 'secrets.json.enc', '{ half')
  assert.deepEqual(await other(), { version: '0.1.0', from: 'folder', isConnected: false })
  // Guards: function review of 12-24, 待办和加入 15. It was said to be in no team, with a button that turns it off.
  keeps(FOLDER, 'storage.json', { unconnected: '{}' })
  assert.deepEqual(await other(), { version: '0.1.0', from: 'folder', isConnected: false, onlyReads: true })
  keeps(FOLDER, 'secrets.json.enc', { ciphertexts: { login: 'c2VhbGVk' } })
  assert.deepEqual(await other(), { version: '0.1.0', from: 'folder', isConnected: true })
})

test('nothing is said of one that is turned off, that somebody develops, or where Orca knows only this one', async () => {
  for (const all of [[], [old({ status: 'disabled' })], [old({ status: 'pending' })], [old({ isDev: true })], ['x', null, {}]]) {
    has(...all, plugin(ADDRESS))
    assert.equal(await other(), null, JSON.stringify(all))
  }
})

test('where it cannot be told which of them this one is, nobody is told that the other is another one', async () => {
  has(old(), plugin(ADDRESS))
  assert.equal(await copiesOf(pathToFileURL(path.join(root, 'work', 'src', 'two-copies', 'index.ts')).href), null, 'one that is being developed runs from its own folder')
  assert.deepEqual(orca.asked, [])
  has(old())
  assert.equal(await copiesOf(here), null, 'Orca does not list this one')
})

test('from the other side it is the same: the one from the package hears of the one from an address', async () => {
  has(old(), plugin(ADDRESS))
  assert.deepEqual(await other(here.replace(ADDRESS, FOLDER)), { version: '0.2.0', from: 'address', isConnected: false })
})

test('the other one is shown, and either is turned off by the name that Orca has for it', async () => {
  has(old(), plugin(ADDRESS))
  for (const [name, input] of [['copies.showOther'], ['copies.turnOff', { which: 'other' }], ['copies.turnOff', { which: 'this' }]] as [string, object?][]) assert.deepEqual(await ask(name, input), { ok: true, value: null })
  assert.deepEqual(await command.heard(), [['plugin', 'open', FOLDER, '--panel', 'sessions', '--json'], ['plugin', 'disable', FOLDER, '--json'], ['plugin', 'disable', ADDRESS, '--json']])
})

test('what Orca refuses is told as it says it, and nothing is turned off that is gone by then', async () => {
  has(old(), plugin(ADDRESS))
  command = await orcaIn(root, { ok: false, error: { code: 'managed', message: 'Your team requires this plugin' } })
  assert.deepEqual(await ask('copies.turnOff', { which: 'other' }), { ok: false, kind: 'failed', text: 'Your team requires this plugin' })
  has(plugin(ADDRESS))
  const before = (await command.heard()).length
  assert.deepEqual(await ask('copies.turnOff', { which: 'other' }), { ok: false, kind: 'failed', text: 'Orca 里现在没有另一份团队会话了' })
  assert.equal((await command.heard()).length, before)
})

test('an Orca that does not know the question is no trouble', async () => {
  const answer = await ask('copies.other')
  assert.equal(answer.ok, false)
})
