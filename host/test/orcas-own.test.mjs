/**
 * Orca's own folders are read and never written: whatever is done here with an MCP server, or with a session of Claude's, all
 * that is in them is compared as it lies on the disk, before and after.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test as begin } from 'node:test'
import { pathToFileURL } from 'node:url'
import { fakePrograms } from '../../test/fake-mcp.mjs'
import { filesOf, KEY, main, writeSkill } from '../../test/skills-play.mjs'
import { claudeDirsToWrite } from '../agent-homes.mjs'
import { writeSession } from '../files.mjs'
import { cardOf, markOfCard } from '../mcp/card.mjs'
import { intoAccount } from '../other-account.mjs'
import { SkillsComputer } from '../skills/computer.mjs'
import { fingerprintOf, packed } from '../skills/package.mjs'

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

test('where Claude has nothing here but in an account of Orca’s, nothing is written there: also where CLAUDE_CONFIG_DIR leads into it', async () => {
  process.env.CLAUDE_CONFIG_DIR = account('b', { mcpServers: {} })
  const was = orcas()
  assert.deepEqual([(await adds()).written, (await computer.about()).withServers.includes('claude')], [[], false])
  assert.deepEqual(orcas(), was)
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

const [SESSION, WEB] = ['11111111-1111-4111-8111-111111111111', '/work/web']
const inProjects = (folder) => path.join(folder, 'projects', '-work-web', `${SESSION}.jsonl`)
const RECORDS = [{ type: 'user', uuid: 'u1', sessionId: SESSION, cwd: WEB, timestamp: '2026-12-24T01:00:00.000Z', message: { role: 'user', content: '在吗' } }]

// Against: a session that somebody copied to go on with was put into each of Orca's accounts that had a folder of its own for them.
test('复制一份会话来接着做: it is in Claude’s usual folder, and an account of Orca’s has it only where that leads there', async () => {
  mkdirSync(at('.claude', 'projects'), { recursive: true })
  account('b', {})
  const led = at('.orca', 'claude-profiles', 'c', 'home')
  mkdirSync(led, { recursive: true })
  symlinkSync(at('.claude', 'projects'), path.join(led, 'projects'))
  const was = orcas()
  await writeSession(claudeDirsToWrite(), WEB, SESSION, RECORDS)
  assert.deepEqual([existsSync(inProjects(at('.claude'))), existsSync(inProjects(led))], [true, true])
  assert.deepEqual(orcas().filter(([file]) => !file.startsWith(path.join(led, 'projects'))), was.filter(([file]) => !file.startsWith(path.join(led, 'projects'))))
})

// Against: whoever changed to an account that Orca had not opened yet got a folder in there, with the open sessions in it.
test('换到 Orca 还没打开过的账号: nothing is put there, and the session counts as there, as Orca leads that account to it; one of somebody’s own still gets it', async () => {
  mkdirSync(at('.claude', 'projects'), { recursive: true })
  await writeSession([at('.claude')], WEB, SESSION, RECORDS)
  const fresh = at('.orca', 'claude-profiles', 'new', 'home')
  mkdirSync(fresh, { recursive: true })
  const apart = account('b', {}) // where Orca could not lead it there, it has sessions of its own
  const was = orcas()
  const into = async (folder) => (await intoAccount(SESSION, folder, [at('.claude')])).isThere
  assert.deepEqual([await into(fresh), await into(apart)], [true, false])
  assert.deepEqual(orcas(), was)
  mkdirSync(at('.claude-second'))
  assert.deepEqual([await into(at('.claude-second')), existsSync(inProjects(at('.claude-second')))], [true, true])
})

// The one rule that holds for all that this program does: whatever is added to it goes through here as well.
test('走遍装技能、装 MCP、换账号、接管、卸载，Orca 的文件夹一个字节不变: also where this program was started with Orca’s own folders around it', async () => {
  const orca = at('orca-data')
  process.env.ORCA_USER_DATA_PATH = orca
  const own = { theme: 'dark', mcpServers: { logs: MINE }, projects: { [at('web')]: { mcpServers: { logs: MINE } } } }
  mkdirSync(at('.claude', 'projects'), { recursive: true })
  mkdirSync(at('.codex'))
  mkdirSync(at('web'))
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
  // As from a terminal in which Orca had these chosen.
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: accounts[3], CODEX_HOME: path.join(orca, 'codex-runtime-home', 'home') })
  /** Name, kind, size, times and all that is in it, of everything there. A link is what it says, and not what it leads to. */
  const all = () => ['.orca', 'orca-data'].flatMap((where) => [at(where), ...readdirSync(at(where), { recursive: true, withFileTypes: true }).map((one) => path.join(one.parentPath, one.name))]).filter((file) => !accounts.some((folder) => file.startsWith(path.join(folder, 'projects', path.sep)) && lstatSync(path.join(folder, 'projects')).isSymbolicLink())).sort().map((file) => {
    const { mode, ino, size, mtimeMs, ctimeMs, nlink } = lstatSync(file)
    return [file, mode, ino, size, mtimeMs, ctimeMs, nlink, lstatSync(file).isFile() ? readFileSync(file, 'utf8') : lstatSync(file).isSymbolicLink() ? readlinkSync(file) : 'a folder']
  })
  const was = all()
  const stays = (what) => assert.deepEqual(all(), was, what)

  const files = filesOf({ 'SKILL.md': main('weekly', '团队的') })
  computer = new SkillsComputer({ folder: at('.orca-team-sessions'), log: () => {}, fetch: async () => ({ files: packed(files) }) })
  const skill = { id: 's1', server: 'https://team.example.com', name: 'weekly', by: { id: 'u1', name: '安' }, version: 1, shared: fingerprintOf(files) }
  for (const agents of ['all', ['claude', 'codex']]) {
    await computer.install({ skill, how: { agents, where: 'everywhere' }, replaces: true })
    assert.match(readFileSync(at('.claude', 'skills', 'weekly', 'SKILL.md'), 'utf8'), /团队的/)
    stays('装技能')
    await computer.installer.takeAway({ id: 's1' }, 'removed')
    stays('移除技能')
    await computer.installer.putBack('weekly')
    stays('撤销')
    await computer.installer.takeAway({ id: 's1' }, 'removed')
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

  await writeSession(claudeDirsToWrite(), WEB, SESSION, RECORDS)
  assert.ok(existsSync(inProjects(at('.claude'))))
  stays('接管')
  for (const folder of accounts) {
    await (await intoAccount(SESSION, folder, [at('.claude')])).takeBack()
    stays(`换到 ${folder}`)
  }

  mkdirSync(at('.orca-team-sessions', 'knowledge'), { recursive: true })
  writeFileSync(at('.orca-team-sessions', 'knowledge', 'hooks.json'), JSON.stringify({ claude: { file: true, hooks: false, events: [] }, codex: { file: true, hooks: false, events: [] } }))
  const hooks = pathToFileURL(path.join(import.meta.dirname, '..', 'knowledge', 'old-hooks.mjs')).href
  execFileSync(process.execPath, ['--input-type=module', '-e', `(await import(${JSON.stringify(hooks)})).takeOutHooks((line) => { throw new Error(line) })`]) // it looks for its folder as it is loaded
  assert.ok(!existsSync(at('.orca-team-sessions', 'knowledge', 'hooks.json')), 'it was gone through')
  stays('拿掉以前的钩子')
  await computer.settle('https://team.example.com', async () => [], async () => {})
  await computer.installer.tidyAside(0)
  rmSync(at('.orca-team-sessions'), { recursive: true })
  stays('卸载')
})
