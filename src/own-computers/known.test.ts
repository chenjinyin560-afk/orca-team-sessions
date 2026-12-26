/** The computers that Orca knows, also without a folder open there. What to test, accounts: adding a computer, rows 1 and 2. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { standInRuntime, type StandInOrca } from '../two-copies/testing'
import { knownToOrca } from './known'

const { platform } = process
let folder: string
let orca: StandInOrca
let logged: string[]

beforeEach(async () => {
  folder = process.env.ORCA_USER_DATA_PATH = mkdtempSync(path.join(tmpdir(), 'ts-known-'))
  orca = await standInRuntime(folder, {})
  logged = []
})
afterEach(() => {
  orca.end()
  delete process.env.ORCA_USER_DATA_PATH
  isOn(platform)
  rmSync(folder, { recursive: true, force: true })
})
const isOn = (value: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value })
const known = async () => (await knownToOrca((line) => logged.push(line))).map(({ place, name, kind }) => [place, name, kind])

test('SSH hosts go by the place that Orca gives the workspaces there, and by the name that Orca shows', async () => {
  isOn('linux')
  orca.answers['ssh.listTargets'] = () => ({ targets: [{ id: 'me@box:22', label: '开发机' }, { id: 'lab' }, { id: 'cloud', label: '云上的', managedServer: true }, { label: 'without an id' }, null] })
  assert.deepEqual(await known(), [['ssh:me%40box%3A22', '开发机', 'ssh'], ['ssh:lab', 'lab', 'ssh']])
  assert.deepEqual(orca.asked.map(([method]) => method), ['ssh.listTargets'], 'nobody is asked for a WSL where there can be none')
})

test('on Windows, the WSL of this computer come with them, but for those of Docker, in which nobody works', async () => {
  isOn('win32')
  orca.answers['ssh.listTargets'] = () => ({ targets: [] })
  orca.answers['host.wsl.listDistros'] = () => ['Ubuntu', 'docker-desktop', 'docker-desktop-data', '', 7]
  assert.deepEqual(await known(), [['wsl:Ubuntu', 'WSL Ubuntu', 'wsl']])
})

test('an Orca that does not know the question, or answers something else, just has none to offer', async () => {
  isOn('win32')
  assert.deepEqual(await known(), [])
  assert.equal(logged.length, 2)
  orca.answers['ssh.listTargets'] = () => ['box']
  orca.answers['host.wsl.listDistros'] = () => ({ distros: ['Ubuntu'] })
  assert.deepEqual(await known(), [])
})
