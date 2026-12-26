/** Where Orca says that a session is, and when that is no answer. */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { installOrca } from '../test/windows-orca.mjs'
import { OrcaAgents } from './orca-agents'

const LOGIN = '11111111-2222-4333-8444-555555555555'
const OTHER = '99999999-2222-4333-8444-555555555555'
type Agent = { terminalId: string | null; sessionId: string | null }

let root: string
let orca: ReturnType<typeof installOrca>
/** The agents in each workspace; an error for one that cannot be asked. */
let agents: Record<string, Agent[] | Error>
let asked: string[]
/** Whether Orca says that it left out workspaces. */
let isCut: boolean

const WORKSPACES = [
  { id: 'selected', path: 'C:/code/web', hostId: 'local' }, { id: 'behind', path: 'D:/code/api', hostId: null },
  { id: 'wsl', path: '\\\\wsl.localhost\\Ubuntu\\home\\ann\\web', hostId: 'local' }, { id: 'far', path: '/srv/web', hostId: 'ssh:box' }
]
const known = () => new OrcaAgents({
  host: {
    call: async (method: string, params?: { workspaceId: string }) => {
      if (method === 'workspace.list') return { workspaces: WORKSPACES, truncated: isCut }
      asked.push(params!.workspaceId)
      const there = agents[params!.workspaceId] ?? []
      if (there instanceof Error) throw there
      return { agents: there.map((one) => ({ title: null, agent: 'claude', state: 'done', stateStartedAt: 1, ...one })) }
    }
  }
} as unknown as OrcaWorkerApi)

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'team-orca-'))
  orca = installOrca(root)
  process.env.ORCA_APP_RESOURCES_PATH = orca.resources
  process.env.ORCA_PANE_KEY = 'of a terminal that is long gone'
  asked = []
  isCut = false
  agents = { selected: [{ terminalId: 't1', sessionId: OTHER }], behind: [{ terminalId: 't2', sessionId: LOGIN }, { terminalId: 't3', sessionId: null }] }
})
afterEach(() => {
  for (const name of ['ORCA_APP_RESOURCES_PATH', 'ORCA_PANE_KEY', 'ORCA_USER_DATA_PATH', 'APPDATA']) delete process.env[name]
  rmSync(root, { recursive: true, force: true })
})

test('a session is found in whichever workspace of this computer it is open, not only in the one that is selected', async () => {
  const { terminal, chat, isSeveral, orca: program } = await known().whereIs(LOGIN)
  assert.deepEqual([terminal, chat, isSeveral, program], ['t2', undefined, undefined, orca.program], 'and Orca’s command where the app is, though the folder’s name has a space')
  assert.deepEqual(asked.sort(), ['behind', 'selected'], 'the others are other computers, with programs of their own')
})

test('Orca’s command is found beside the program that runs the plugin, too, and nowhere else: not by its name on the PATH', async () => {
  const { execPath, env: { PATH } } = process
  delete process.env.ORCA_APP_RESOURCES_PATH
  const byName = path.join(root, 'bin')
  mkdirSync(byName)
  copyFileSync(orca.program, path.join(byName, 'orca'))
  process.env.PATH = `${byName}:${PATH}`
  try {
    assert.deepEqual(await known().whereIs(LOGIN), {}, 'nothing is typed with that one')
    process.execPath = path.join(path.dirname(orca.resources), 'Orca.exe')
    assert.deepEqual((({ orca: program, terminal }) => [program, terminal])(await known().whereIs(LOGIN)), [orca.program, 't2'])
  } finally {
    Object.assign(process, { execPath })
    process.env.PATH = PATH
  }
})

test('another session in the terminal where it was open: the terminal is that one’s now', async () => {
  agents.behind = [{ terminalId: 't2', sessionId: OTHER }]
  const now = Date.now
  const asking = known().whereIs(LOGIN)
  setTimeout(() => {
    Date.now = () => now() + 6_000 // nobody has to wait for that long here
  }, 100)
  try {
    assert.deepEqual((({ terminal, chat, isSeveral }) => [terminal, chat, isSeveral])(await asking), [undefined, undefined, false])
  } finally {
    Date.now = now
  }
})

test('a session that was just opened is waited for, until Orca has heard of it', async () => {
  agents.behind = []
  setTimeout(() => {
    agents.behind = [{ terminalId: 't4', sessionId: LOGIN }]
  }, 300)
  assert.equal((await known().whereIs(LOGIN)).terminal, 't4')
})

test('in two terminals at once, neither is named: nobody can tell which of them is meant', async () => {
  agents.selected = [{ terminalId: 't1', sessionId: LOGIN }]
  const { terminal, isSeveral } = await known().whereIs(LOGIN)
  assert.deepEqual([terminal, isSeveral], [undefined, true])
  agents.behind = [{ terminalId: 't1', sessionId: LOGIN }]
  assert.equal((await known().whereIs(LOGIN)).terminal, 't1', 'the same one said twice is one')
})

test('a session without a terminal is a chat, if Orca’s command says under which id; or else it is nowhere', async () => {
  agents.behind = [{ terminalId: null, sessionId: LOGIN }]
  orca.chat(LOGIN, 'chat-7')
  process.env.ORCA_USER_DATA_PATH = 'C:\\Users\\ann\\AppData\\Roaming\\orca'
  const { terminal, chat } = await known().whereIs(LOGIN)
  assert.deepEqual([terminal, chat], [undefined, 'chat-7'])
  assert.deepEqual(orca.look().told, { APPDATA: path.join(homedir(), 'AppData', 'Roaming'), ORCA_USER_DATA_PATH: 'C:\\Users\\ann\\AppData\\Roaming\\orca', ORCA_PANE_KEY: null }, 'the command finds the Orca that runs this plugin, also where that did not hand on the folder')
  orca.chat(LOGIN)
  assert.deepEqual((({ terminal, chat }) => [terminal, chat])(await known().whereIs(LOGIN)), [undefined, undefined])
})

test('says which open sessions Orca has nowhere, or twice, and only what it knows for sure', async () => {
  const here = known()
  const open = (id: string, state: 'idle' | 'waiting' | 'closed' | 'starting' = 'idle') => ({ id, state })
  assert.deepEqual([...await here.unreachable([open(LOGIN), open('outside'), open('gone', 'closed'), open('new', 'starting')])], [['outside', 'outside']], 'what is closed can be opened, and of what starts it hears in a moment')
  asked = []
  assert.deepEqual([...await here.unreachable([open(LOGIN), open(OTHER, 'waiting')])], [])
  assert.deepEqual([...await here.unreachable([open('gone', 'closed')])], [])
  assert.deepEqual(asked, [], 'those were there a moment ago')

  agents.selected = [{ terminalId: 't1', sessionId: 'outside' }]
  const both = await Promise.all([here.unreachable([open('outside')]), here.unreachable([open('outside'), open(OTHER)])])
  assert.deepEqual([both.map((some) => [...some]), asked.length], [[[], [[OTHER, 'outside']]], 2], 'one that was missing is looked for anew, once for all who ask at the same time')

  agents.selected = [{ terminalId: 't1', sessionId: LOGIN }]
  assert.deepEqual([...await known().unreachable([open(LOGIN)])], [[LOGIN, 'several']])
})

test('a session that no list has is not said to be outside Orca while one of the lists may be cut short', async () => {
  const elsewhere = () => known().unreachable([{ id: 'elsewhere', state: 'idle' }]).then((found) => [...found.keys()])
  const many = (count: number): Agent[] => Array.from({ length: count }, (_, at) => ({ terminalId: `t${at}`, sessionId: `s${at}` }))
  agents.selected = many(49)
  assert.deepEqual(await elsewhere(), ['elsewhere'])
  agents.selected = many(50)
  assert.deepEqual(await elsewhere(), [], 'as many as Orca gives of a workspace, which may have more')
  agents.selected = new Error('no workspace has this id')
  assert.deepEqual(await elsewhere(), [], 'it may be in the one that did not answer')
  agents.selected = []
  isCut = true
  assert.deepEqual(await elsewhere(), [], 'it may be in a workspace that was left out')
})
