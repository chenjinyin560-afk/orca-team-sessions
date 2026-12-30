/**
 * Orca's own folders are read and never written: whatever is done here with an MCP server, a skill or a session, all
 * that is in them is compared as it lies on the disk, before and after.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test as begin } from 'node:test'
import { pathToFileURL } from 'node:url'
import { databaseIn } from '../../test/agent-databases.mjs'
import { ALL } from '../../test/agent-own.mjs'
import { fakePrograms } from '../../test/fake-mcp.mjs'
import { filesOf, KEY, main, writeSkill } from '../../test/skills-play.mjs'
import { accountOf } from '../account-files.mjs'
import { CLAUDE, OTHERS, sourceIdOf } from '../agents.mjs'
import { CODEX } from '../codex-files.mjs'
import { cardOf, markOfCard } from '../mcp/card.mjs'
import { goneWords } from '../mcp/gone-words.mjs'
import { writeMoved } from '../moved-copy.mjs'
import { describeSession, findSession, followSession, sessionFiles } from '../sessions.mjs'
import { SkillsComputer } from '../skills/computer.mjs'
import { fingerprintOf, packed } from '../skills/package.mjs'
import { writerFor } from '../written-copy.mjs'

/** None of these takes long: one that waits for ever would keep the whole run from ending. */
const test = (name, run) => begin(name, { timeout: 60_000 }, run)
const before = Object.fromEntries(['PATH', 'HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'ORCA_USER_DATA_PATH'].map((name) => [name, process.env[name]]))
const EVERYWHERE = { agents: ['claude'], where: 'everywhere' }
const MINE = { command: 'npx', args: ['-y', 'my-logs@3.0.0'], env: { MY_TOKEN: 'only-mine-1' } }
let home
/** @type {SkillsComputer} */
let computer

beforeEach(() => {
  home = process.env.HOME = mkdtempSync(path.join(tmpdir(), 'orcas-own-'))
  for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'ORCA_USER_DATA_PATH']) delete process.env[name]
  process.env.PATH = `${fakePrograms(at('fake')).path}${path.delimiter}${before.PATH}`
  computer = new SkillsComputer({ folder: at('.orca-team-sessions'), log: () => {}, fetch: async () => ({ files: [] }) })
})
afterEach(() => {
  for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value
  rmSync(home, { recursive: true, force: true })
})

const at = (...names) => path.join(home, ...names)
const inClaude = () => JSON.parse(readFileSync(at('.claude.json'), 'utf8')).mcpServers
const adds = (more = {}) => {
  const { card } = cardOf({ command: 'npx', args: ['-y', 'log-search@1.0.0'], env: { LOG_TOKEN: 'x' } })
  return computer.installServer({ skill: { id: 'm1', server: 'https://team.example.com', name: 'logs', by: { id: 'u1', name: '安' }, version: 1, shared: markOfCard(card) }, card, name: 'logs', how: EVERYWHERE, values: { LOG_TOKEN: KEY }, ...more })
}
/** The settings of one of Orca's accounts, in one of the folders that Orca has. @returns {string} the folder of that account */
function account(name, settings, orca = ['.orca']) {
  const folder = at(...orca, 'claude-profiles', name, 'home')
  mkdirSync(path.join(folder, 'projects'), { recursive: true })
  writeFileSync(path.join(folder, '.claude.json'), JSON.stringify(settings, null, 2))
  return folder
}
/** Every file and folder in Orca's folders, with all that it says. */
const orcas = () => ['.orca', path.join('.config', 'orca')].filter((name) => existsSync(at(name))).flatMap((name) => readdirSync(at(name), { recursive: true, withFileTypes: true }))
  .map((one) => [path.join(one.parentPath, one.name), one.isFile() ? readFileSync(path.join(one.parentPath, one.name), 'utf8') : 'no file']).sort()

// Against: 换掉 took what this person had under that name out of the settings of Orca's accounts as well.
test('换掉我原来的，再换回来: not a letter of Orca’s files changes, and it is said that two accounts have one of that name', async () => {
  writeFileSync(at('.claude.json'), JSON.stringify({ mcpServers: { logs: MINE } }))
  account('b', { theme: 'dark', mcpServers: { logs: MINE } })
  account('c', { mcpServers: { logs: MINE } }, ['.config', 'orca'])
  account('d', { mcpServers: {}, projects: { [at('web')]: { mcpServers: { logs: MINE } } } })
  const was = orcas()
  const { written, inAccounts } = await adds({ replaces: true })
  assert.deepEqual([written, inAccounts, inClaude().logs.args.at(-1)], [['claude'], 2, 'log-search@1.0.0'])
  assert.deepEqual(orcas(), was)
  const [{ aside }] = (await computer.notes.read()).servers
  assert.deepEqual([await computer.putServerBack({ id: 'm1', aside }), inClaude()], [{ left: [] }, { logs: MINE }])
  assert.deepEqual(orcas(), was)
})

test('添加、移除: nothing of Orca’s changes, and what only an account of Orca’s has is in nobody’s way', async () => {
  writeFileSync(at('.claude.json'), '{}')
  account('b', { mcpServers: { logs: MINE } })
  const was = orcas()
  assert.deepEqual(await computer.namesTaken({ id: 'm1', names: ['logs'], how: EVERYWHERE }), [])
  assert.deepEqual([(await adds()).written, (await computer.takeAwayServer({ id: 'm1' })).others, inClaude()], [['claude'], [], {}])
  assert.deepEqual(orcas(), was)
})

// Against: on a computer where Claude had never been opened it went into .claude/.claude.json, which Claude does not read, and the panel said that it was in Claude's settings.
test('Claude 从没开过的电脑: it goes into the file that Claude reads', async () => {
  mkdirSync(at('.claude', 'projects'), { recursive: true })
  assert.deepEqual([(await adds()).written, Object.keys(inClaude()), existsSync(at('.claude', '.claude.json'))], [['claude'], ['logs'], false])
})

test('where CLAUDE_CONFIG_DIR says where Claude has its things, it goes there, as Claude reads nothing else', async () => {
  process.env.CLAUDE_CONFIG_DIR = at('elsewhere')
  mkdirSync(at('elsewhere'))
  writeFileSync(at('.claude.json'), '{}')
  await adds()
  assert.deepEqual([Object.keys(JSON.parse(readFileSync(at('elsewhere', '.claude.json'), 'utf8')).mcpServers), inClaude()], [['logs'], undefined])
})

test('where CLAUDE_CONFIG_DIR leads into an account of Orca’s, it goes into this person’s own settings: from there Orca brings it to that account', async () => {
  mkdirSync(at('.claude', 'projects'), { recursive: true })
  process.env.CLAUDE_CONFIG_DIR = account('b', { mcpServers: {} })
  const was = orcas()
  assert.deepEqual([(await adds()).written, Object.keys(inClaude()), existsSync(at('.claude', '.claude.json'))], [['claude'], ['logs'], false])
  assert.deepEqual(orcas(), was)
})

test('where Claude has nothing here but in an account of Orca’s, nothing is written there: also where CLAUDE_CONFIG_DIR leads into it', async () => {
  process.env.CLAUDE_CONFIG_DIR = account('b', { mcpServers: {} })
  const was = orcas()
  assert.deepEqual([(await adds()).written, (await computer.about()).withServers.includes('claude')], [[], false])
  assert.deepEqual(orcas(), was)
})

// Against: where Orca had a second account of Claude, a server that was taken off was there still, with its key, and the panel said that the key was deleted.
test('移除以后，Orca 的别的账号里还有: it is said in how many, wherever Orca has them; what is there under that name and is another one does not count, nor what Orca takes out by itself', async () => {
  writeFileSync(at('.claude.json'), '{}')
  await adds()
  const mcpServers = inClaude()
  account('b', { mcpServers })
  account('c', { theme: 'dark', mcpServers }, ['.config', 'orca'])
  account('d', { mcpServers: { logs: MINE } })
  account('e', { mcpServers: {}, projects: { [at('web')]: { mcpServers } } })
  const was = orcas()
  assert.deepEqual((await computer.takeAwayServer({ id: 'm1' })).accounts, ['logs', 'logs'])
  assert.deepEqual(orcas(), was)
})

test('别的账号里也有，说的话: how many, which command, how often, and that a key is to be changed only where there was one', () => {
  const here = { name: '这台电脑', keys: { from: 'files', left: [], elsewhere: [] }, accounts: ['logs-2'] }
  const tail = '不想留的话，在 Orca 里换到那个账号，开一个新终端，运行 claude mcp remove --scope user logs-2'
  assert.deepEqual(goneWords('logs', true, [here]), {
    text: `logs 移除了。密钥已经从配置和插件的备份里删掉。Orca 里另外 1 个 Claude 账号也有一份，我们不动 Orca 的文件。${tail}，要紧的密钥请换一个。`, isAllGone: false, command: 'claude mcp remove --scope user logs-2'
  })
  assert.equal(goneWords('logs', false, [{ ...here, accounts: ['logs-2', 'logs-2'] }]).text, `logs 移除了。Orca 里另外 2 个 Claude 账号也有一份，我们不动 Orca 的文件。${tail}，每个账号各做一次。`)
  assert.match(goneWords('logs', true, [{ ...here, accounts: [] }, { ...here, name: 'box' }]).text, /。box 的 Orca 里另外 1 个 Claude 账号也有一份/)
  const besides = goneWords('logs', true, [{ ...here, keys: { from: 'files', left: [], elsewhere: ['/home/li/.claude/backups/.claude.json.backup.1'] } }]).text
  assert.ok(besides.includes('Claude 自己也会留备份，我们删不了。Orca 里另外') && besides.split('请换一个').length === 2, besides)
  assert.match(goneWords('logs', true, [{ name: '这台电脑', keys: { from: 'files', left: ['/a/b.json'], elsewhere: [] } }]).text, /请自己删掉它：\/a\/b\.json。要紧的密钥请换一个。$/)
})

// A beta of before put by what it took out of Orca's files too.
test('换回 what an earlier version had taken out of Orca’s files: they stay as they are, and it is said that it is not back there', async () => {
  writeFileSync(at('.claude.json'), JSON.stringify({ mcpServers: { logs: MINE } }))
  const folder = account('b', { mcpServers: {} })
  await adds({ replaces: true })
  const [{ aside }] = (await computer.notes.read()).servers
  const kept = JSON.parse(readFileSync(aside, 'utf8'))
  writeFileSync(aside, JSON.stringify({ ...kept, entries: [...kept.entries, { file: { ...kept.entries[0].file, file: path.join(folder, '.claude.json') }, entry: MINE }] }))
  const was = orcas()
  assert.deepEqual([await computer.putServerBack({ id: 'm1', aside }), inClaude(), existsSync(aside)], [{ left: ['claude'] }, { logs: MINE }, true])
  assert.deepEqual(orcas(), was)
})

const SESSION = '11111111-1111-4111-8111-111111111111'
const TALK = [{ id: '1', kind: 'user', at: '2026-12-24T01:00:00.000Z', blocks: [{ t: 'text', text: '在吗' }] }]
/** Has a session of this agent written that goes on here, as after 接管, and then has it go on in another folder. @returns {Promise<string[]>} the files of the two */
async function goesOn(agent, folder, other) {
  await writerFor(agent)(TALK, { sessionId: SESSION, cwd: folder, branch: '', version: '', title: '接自 小李：修登录', note: '（这个会话接自 小李。）' })
  const first = await findSession(sourceIdOf(agent, SESSION))
  const second = await findSession((await writeMoved(first, other, path.basename(other))).goesOnIn)
  assert.deepEqual([first.cwd, second.cwd], [folder, other])
  return [first.file, second.file]
}

// Against: a session that somebody took over, or that went on in another folder, was put into each of Orca's accounts that had a folder of its own for them.
test('接管、换文件夹接着用: the session is in Claude’s and Codex’s usual folder, and an account of Orca’s has it only where that leads there', async () => {
  const folders = ['web', 'shop'].map((name) => at(name))
  for (const folder of [...folders, at('.claude', 'projects'), at('.codex')]) mkdirSync(folder, { recursive: true })
  const apart = account('b', {})
  const led = at('.orca', 'claude-profiles', 'c', 'home')
  mkdirSync(led, { recursive: true })
  symlinkSync(at('.claude', 'projects'), path.join(led, 'projects'))
  const own = at('.config', 'orca', 'codex-runtime-home', 'home')
  mkdirSync(own, { recursive: true })
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: apart, CODEX_HOME: own }) // as from a terminal in which Orca had these chosen
  const isLed = ([file]) => file.startsWith(path.join(led, 'projects'))
  const was = orcas()
  const ofClaude = await goesOn(CLAUDE, ...folders)
  const ofCodex = await goesOn(CODEX, ...folders)
  const names = ofClaude.map((file) => file.split(`${path.sep}projects${path.sep}`)[1])
  assert.deepEqual(names.map((name) => [at('.claude'), led, apart].map((home) => existsSync(path.join(home, 'projects', name)))), [[true, true, false], [true, true, false]])
  assert.ok(ofCodex.every((file) => file.startsWith(at('.codex', 'sessions'))), String(ofCodex))
  assert.deepEqual(orcas().filter((one) => !isLed(one)), was.filter((one) => !isLed(one)))
})

// Against: with Codex in Orca's folder alone, a session of Codex's was not brought over as it is, but as a record to read first.
test('where Codex has only run in Orca’s folder, a session goes on as it is in this person’s own, through whom Orca’s reaches its model', async () => {
  const folders = ['web', 'shop'].map((name) => at(name))
  for (const folder of folders) mkdirSync(folder)
  assert.equal(writerFor(CODEX), null, 'where it never ran, there is nobody to write for')
  const own = at('.config', 'orca', 'codex-runtime-home', 'home')
  mkdirSync(own, { recursive: true })
  writeFileSync(path.join(own, 'config.toml'), 'model_provider = "relay"\n')
  const was = orcas()
  const files = await goesOn(CODEX, ...folders)
  assert.ok(files.every((file) => file.startsWith(at('.codex', 'sessions'))), String(files))
  assert.deepEqual(files.map((file) => JSON.parse(readFileSync(file, 'utf8').split('\n')[0]).payload.model_provider), ['relay', 'relay'])
  assert.deepEqual(orcas(), was)
})

test('where only Orca has a folder of Claude’s, none is written', async () => {
  const folder = account('b', {})
  writeFileSync(path.join(folder, 'projects', 'any'), '')
  const was = orcas()
  assert.equal(writerFor(CLAUDE), null)
  await assert.rejects(writeMoved({ id: SESSION, file: path.join(folder, 'projects', 'any'), cwd: at('web'), title: '' }, home), /没有找到 Claude Code/)
  assert.deepEqual(orcas(), was)
})

// The one rule that holds for all that this program does: whatever is added to it goes through here as well.
test('走遍看会话、认密钥、装技能、装 MCP、接管、换文件夹、卸载，Orca 的文件夹一个字节不变: also where this program was started with Orca’s own folders around it', async () => {
  const orca = at('orca-data')
  process.env.ORCA_USER_DATA_PATH = orca
  const own = { theme: 'dark', mcpServers: { logs: MINE }, projects: { [at('web')]: { mcpServers: { logs: MINE } } } }
  mkdirSync(at('.claude', 'projects'), { recursive: true })
  for (const name of ['.codex', 'web', 'shop']) mkdirSync(at(name))
  writeFileSync(at('.claude.json'), JSON.stringify(own))
  writeSkill(at('.claude', 'skills', 'weekly'), { 'SKILL.md': main('weekly', '我自己写的') })
  const accounts = ['.orca', 'orca-data'].flatMap((where) => {
    const [apart, led, fresh] = ['apart', 'led', 'fresh'].map((name) => at(where, 'claude-profiles', name, 'home'))
    account('apart', own, [where])
    writeSkill(path.join(apart, 'skills', 'weekly'), { 'SKILL.md': main('weekly', '这个账号里的') })
    writeFileSync(path.join(apart, 'settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: `${at('.orca-team-sessions', 'knowledge', 'bin', 'know')} stop` }] }] } }))
    for (const folder of [led, fresh]) mkdirSync(folder, { recursive: true })
    symlinkSync(at('.claude', 'projects'), path.join(led, 'projects'))
    return [apart, led, fresh]
  })
  for (const names of [['codex-runtime-home', 'home'], ['codex-accounts', 'x', 'home']]) {
    mkdirSync(path.join(orca, ...names), { recursive: true })
    writeFileSync(path.join(orca, ...names, 'config.toml'), '[mcp_servers.logs]\ncommand = "npx"\nargs = ["-y", "my-logs@3.0.0"]\n')
  }
  writeFileSync(path.join(orca, 'orca-data.json'), '{"settings":{}}')
  // A chat of Orca's own, and an account that it keeps for an agent with a database: as both lie there while Orca is closed.
  const chat = ALL['cursor, in one of Orca’s chats'].begin({ home: at('made'), cwd: at('web') })
  chat.person('在 Orca 的聊天里说的')
  cpSync(at('made', '.config', 'orca'), orca, { recursive: true })
  databaseIn(path.join(orca, 'managed-data-accounts', 'opencode', 'a1', 'data', 'opencode', 'opencode.db'), 'CREATE TABLE credential (id TEXT, value TEXT)').run('INSERT INTO credential VALUES (?, ?)', 'a', KEY)
  // As from a terminal in which Orca had these chosen.
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: accounts[3], CODEX_HOME: path.join(orca, 'codex-runtime-home', 'home') })
  /** Name, kind, size, times and all that is in it, of everything there. A link is what it says, and not what it leads to. */
  const all = () => ['.orca', 'orca-data'].flatMap((where) => [at(where), ...readdirSync(at(where), { recursive: true, withFileTypes: true }).map((one) => path.join(one.parentPath, one.name))]).filter((file) => !accounts.some((folder) => file.startsWith(path.join(folder, 'projects', path.sep)) && lstatSync(path.join(folder, 'projects')).isSymbolicLink())).sort().map((file) => {
    const { mode, ino, size, mtimeMs, ctimeMs, nlink } = lstatSync(file)
    return [file, mode, ino, size, mtimeMs, ctimeMs, nlink, lstatSync(file).isFile() ? readFileSync(file, 'utf8') : lstatSync(file).isSymbolicLink() ? readlinkSync(file) : 'a folder']
  })
  const was = all()
  const stays = (what) => assert.deepEqual(all(), was, what)

  assert.ok((await sessionFiles([chat.id])).some(({ id }) => id === chat.id))
  const told = await followSession(await describeSession(await findSession(chat.id))).read()
  assert.match(JSON.stringify(told), /在 Orca 的聊天里说的/)
  stays('看会话')
  const keys = await Promise.all([CLAUDE.kind, ...OTHERS].map(accountOf))
  assert.ok(JSON.stringify(keys).includes(KEY))
  stays('认密钥')

  const files = filesOf({ 'SKILL.md': main('weekly', '团队的') })
  computer = new SkillsComputer({ folder: at('.orca-team-sessions'), log: () => {}, fetch: async () => ({ files: packed(files) }) })
  const skill = { id: 's1', server: 'https://team.example.com', name: 'weekly', by: { id: 'u1', name: '安' }, version: 1, shared: fingerprintOf(files) }
  for (const agents of ['all', ['claude', 'codex']]) {
    await computer.install({ skill, how: { agents, where: 'everywhere' }, replaces: true })
    assert.match(readFileSync(at('.claude', 'skills', 'weekly', 'SKILL.md'), 'utf8'), /团队的/)
    stays('装技能')
    await computer.installer.takeAway({ id: 's1' })
    stays('移除技能')
    await computer.installer.putBack('weekly')
    stays('撤销')
    await computer.installer.takeAway({ id: 's1' })
  }

  for (const how of [EVERYWHERE, { agents: 'all', where: 'everywhere' }, { agents: ['claude'], where: { folder: at('web'), name: 'web', git: 'mine' } }]) {
    assert.ok((await adds({ how, replaces: true })).written.includes('claude'), JSON.stringify(how))
    stays('装 MCP')
    await adds({ how, values: { LOG_TOKEN: `${KEY}2` } })
    stays('换密钥')
    const [{ aside }] = (await computer.notes.read()).servers
    if (aside) await computer.putServerBack({ id: 'm1', aside })
    else await computer.takeAwayServer({ id: 'm1' })
    stays('移除 MCP，换回来')
  }

  for (const agent of [CLAUDE, CODEX]) {
    await goesOn(agent, at('web'), at('shop'))
    stays(`接管和换文件夹：${agent.name}`)
  }

  mkdirSync(at('.orca-team-sessions', 'knowledge'), { recursive: true })
  writeFileSync(at('.orca-team-sessions', 'knowledge', 'hooks.json'), JSON.stringify({ claude: { file: true, hooks: false, events: [] }, codex: { file: true, hooks: false, events: [] } }))
  const hooks = pathToFileURL(path.join(import.meta.dirname, '..', 'knowledge', 'old-hooks.mjs')).href
  execFileSync(process.execPath, ['--input-type=module', '-e', `(await import(${JSON.stringify(hooks)})).takeOutHooks((line) => { throw new Error(line) })`]) // it looks for its folder as it is loaded
  assert.ok(!existsSync(at('.orca-team-sessions', 'knowledge', 'hooks.json')), 'it was gone through')
  stays('拿掉以前的钩子')
  await computer.settle('https://team.example.com', async () => {})
  await computer.installer.tidyAside(0)
  rmSync(at('.orca-team-sessions'), { recursive: true })
  stays('卸载')
})
