/**
 * Skills and MCP servers of the team on one computer, with a home folder of its own: what is put where, for whom, what of
 * this person's is in the way, and that no program starts that nobody has looked at. What starts here is a stand-in that
 * notes how (`test/fake-mcp.mjs`).
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test as begin } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fakePrograms } from '../../test/fake-mcp.mjs'
import { filesOf, KEY, main, writeSkill } from '../../test/skills-play.mjs'
import { cardOf, markOfCard, mayKeepKeys, startOf } from '../mcp/card.mjs'
import { readSettings } from '../mcp/edit.mjs'
import { seal } from '../mcp/sealed.mjs'
import { tryServer } from '../mcp/try.mjs'
import { notWords } from '../skills/check.mjs'
import { SkillsComputer } from '../skills/computer.mjs'
import { fingerprintOf, packed, readPackage } from '../skills/package.mjs'

/** None of these takes long: one that waits for ever would keep the whole run from ending. */
const test = (name, run) => begin(name, { timeout: 60_000 }, run)
const SERVER = 'https://team.example.com'
const EVERYWHERE = { agents: 'all', where: 'everywhere' }
const { PATH, HOME } = process.env
const { platform } = process
let home
let logged
let programs
/** @type {SkillsComputer} */
let computer
/** What the team server has, by the version of the one skill that these tests are about. */
let versions

beforeEach(() => {
  home = process.env.HOME = mkdtempSync(path.join(tmpdir(), 'skills-here-'))
  for (const folder of ['.claude', '.codex', '.cursor']) mkdirSync(at(folder))
  programs = fakePrograms(at('fake'))
  process.env.PATH = `${programs.path}${path.delimiter}${PATH}`
  logged = []
  versions = {}
  computer = new SkillsComputer({ folder: at('.orca-team-sessions'), log: (line) => logged.push(line), fetch: async (_, version) => ({ files: packed(filesOf(versions[version])) }) })
})
afterEach(() => {
  Object.assign(process.env, { HOME, PATH })
  for (const one of ['project/.git/info', 'project/.git']) if (existsSync(at(one))) chmodSync(at(one), 0o755)
  rmSync(home, { recursive: true, force: true })
})

const at = (...names) => path.join(home, ...names)
const read = (...names) => readFileSync(at(...names), 'utf8')
const skillIn = (folder) => readFileSync(path.join(folder, 'SKILL.md'), 'utf8')
const git = (...args) => execFileSync('git', ['-C', at('project'), ...args], { encoding: 'utf8' })
/** A project in Git with one file in it. */
function project() {
  mkdirSync(at('project'))
  git('init', '-q')
  writeFileSync(at('project', 'a.txt'), 'a')
  git('add', '.')
  git('-c', 'user.name=x', '-c', 'user.email=x@example.com', 'commit', '-qm', 'a')
  return { folder: at('project'), name: 'web' }
}
/** @param {number} version @param {Record<string, string>} files */
function weekly(version, files) {
  versions[version] = { 'SKILL.md': main('weekly', `团队的第 ${version} 版`), ...files }
  return { id: 's1', name: 'weekly', server: SERVER, by: { id: 'li', name: '小李' }, version, shared: fingerprintOf(filesOf(versions[version])) }
}
const installs = (given) => computer.install({ how: EVERYWHERE, ...given })
/** All that this program keeps on the disk. */
const kept = (folder = at('.orca-team-sessions')) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => readFileSync(path.join(one.parentPath, one.name), 'utf8')).join('\n')

// ----- skills -----

test('装给全部 AI: the files lie once where most agents look, and those that do not look there get a link', async () => {
  await installs({ skill: weekly(1, { 'scripts/run.sh!': '#!/bin/sh\necho 1\n' }) })
  assert.match(skillIn(at('.agents', 'skills', 'weekly')), /团队的第 1 版/)
  for (const agent of ['.claude', '.cursor']) {
    assert.ok(lstatSync(at(agent, 'skills', 'weekly')).isSymbolicLink())
    assert.match(skillIn(at(agent, 'skills', 'weekly')), /团队的第 1 版/)
  }
  assert.ok(!existsSync(at('.codex', 'skills')), 'Codex reads the shared folder')
  assert.equal(lstatSync(at('.agents', 'skills', 'weekly', 'scripts', 'run.sh')).mode & 0o111, 0o111)
  assert.deepEqual((await computer.about()).installed.map(({ name, version, state }) => [name, version, state]), [['weekly', 1, 'as-installed']])
})

test('one of the same name with something else in it is not touched before this person has said what becomes of it: 不装, 两个都留, 换掉', async () => {
  writeSkill(at('.agents', 'skills', 'weekly'), { 'SKILL.md': main('weekly', '我自己写的') })
  const skill = weekly(1)
  const clash = await computer.clash({ name: 'weekly', fingerprint: skill.shared, how: EVERYWHERE })
  assert.deepEqual([clash.state, clash.folders], ['other', [at('.agents', 'skills', 'weekly')]])
  await assert.rejects(installs({ skill }), /你已经有一个叫 weekly 的，内容不一样/)
  assert.match(skillIn(at('.agents', 'skills', 'weekly')), /我自己写的/)

  await installs({ skill, as: 'weekly-2' })
  assert.match(skillIn(at('.agents', 'skills', 'weekly-2')), /^---\nname: weekly-2\n[\s\S]*团队的第 1 版/, 'agents call it by the name in its head')
  assert.match(skillIn(at('.agents', 'skills', 'weekly')), /我自己写的/)
  await computer.takeAway({ id: 's1' })

  writeSkill(at('.agents', 'skills', 'weekly'), { 'SKILL.md': main('weekly', '我刚刚又改了') })
  await assert.rejects(installs({ skill, replaces: true, seen: clash.mark }), /你看的时候和现在不一样了，再看一眼/, 'they said yes to losing another one')
  const now = await computer.clash({ name: 'weekly', fingerprint: skill.shared, how: EVERYWHERE })
  await installs({ skill, replaces: true, seen: now.mark })
  assert.match(skillIn(at('.agents', 'skills', 'weekly')), /团队的第 1 版/)
  assert.match(kept(at('.orca-team-sessions', 'replaced')), /我刚刚又改了/)
  await computer.installer.putBack('weekly')
  assert.match(skillIn(at('.agents', 'skills', 'weekly')), /我刚刚又改了/)
})

test('a newer version is put in every place where the skill is, and what this person has changed is put by', async () => {
  const web = project()
  await installs({ skill: weekly(1) })
  await installs({ skill: weekly(1), how: { agents: ['claude'], where: { ...web, git: 'mine' } } })
  writeFileSync(at('.agents', 'skills', 'weekly', 'SKILL.md'), main('weekly', '我改过的'))
  const skill = weekly(2)
  await assert.rejects(computer.update({ skill }), /内容不一样/)
  assert.match(skillIn(at('.agents', 'skills', 'weekly')), /我改过的/)
  await computer.update({ skill, replaces: true })
  for (const folder of [at('.agents', 'skills', 'weekly'), at('project', '.claude', 'skills', 'weekly')]) assert.match(skillIn(folder), /团队的第 2 版/)
  assert.match(kept(at('.orca-team-sessions', 'replaced')), /我改过的/)
})

test('on Windows each agent has a copy, and only the second one was changed: a newer version puts it by, and 换回我原来的 is offered and brings it back', async () => {
  // Guards: the review of 技能 on 2026-12-25, #5.
  Object.defineProperty(process, 'platform', { value: 'win32' })
  try {
    computer = new SkillsComputer({ folder: at('.orca-team-sessions'), log: (line) => logged.push(line), fetch: async (_, version) => ({ files: packed(filesOf(versions[version])) }) })
  } finally {
    Object.defineProperty(process, 'platform', { value: platform })
  }
  await installs({ skill: weekly(1) })
  const [first, second] = [at('.agents', 'skills', 'weekly'), at('.claude', 'skills', 'weekly')]
  assert.ok(!lstatSync(second).isSymbolicLink())
  writeFileSync(path.join(second, 'SKILL.md'), main('weekly', '我只改了这一份'))
  await computer.update({ skill: weekly(2), replaces: true })
  assert.deepEqual([first, second].map((folder) => /团队的第 2 版/.test(skillIn(folder))), [true, true])
  assert.equal((await computer.about()).installed[0].hasOwn, true)
  await computer.installer.putBack('weekly', { isOwn: true })
  assert.match(skillIn(second), /我只改了这一份/)
  assert.match(skillIn(first), /团队的第 1 版/)
})

test('只这个项目: for this person alone Git does not see it, and with the code it does', async () => {
  const web = project()
  const clean = () => git('status', '--porcelain')
  await installs({ skill: weekly(1), how: { agents: 'all', where: { ...web, git: 'mine' } } })
  assert.match(skillIn(at('project', '.claude', 'skills', 'weekly')), /团队的第 1 版/)
  assert.equal(clean(), '')
  await computer.takeAway({ id: 's1' })
  assert.deepEqual([clean(), existsSync(at('project', '.claude', 'skills', 'weekly'))], ['', false])
  await installs({ skill: weekly(1), how: { agents: 'all', where: { ...web, git: 'code' } } })
  assert.match(clean(), /\.agents\//)
})

test('what came from the server and is not what was looked at is put nowhere', async () => {
  const skill = weekly(1)
  versions[1]['SKILL.md'] = main('weekly', '在路上被换掉了')
  await assert.rejects(installs({ skill }), /下载下来的和共享的不一样/)
  versions[2] = { '../../outside.md': 'x', 'SKILL.md': main('weekly') }
  await assert.rejects(installs({ skill: { ...skill, version: 2, shared: 'x' } }))
  assert.ok(!existsSync(at('.agents', 'skills', 'weekly')) && !existsSync(at('.agents', 'outside.md')))
})

test('移除: what was installed goes and is kept; and what its owner has deleted by hand is told to the team server, and forgotten', async () => {
  const skill = weekly(1)
  const told = []
  const settle = () => computer.settle(SERVER, async (...said) => told.push(said))
  await installs({ skill })
  await settle()
  await computer.takeAway({ id: 's1' })
  assert.ok(!existsSync(at('.agents', 'skills', 'weekly')) && !existsSync(at('.claude', 'skills', 'weekly')))
  assert.match(kept(at('.orca-team-sessions', 'removed')), /团队的第 1 版/)
  await installs({ skill })
  rmSync(at('.agents', 'skills', 'weekly'), { recursive: true })
  await settle()
  await settle()
  assert.deepEqual([told, (await computer.notes.read()).installed], [[['s1', 1, 'installed'], ['s1', 1, 'removed']], []])
})

test('what is moved for a moment, as it is replaced or put back, is not taken for deleted by whoever looks just then', async () => {
  await installs({ skill: weekly(1) })
  const [folder, beside] = [at('.agents', 'skills', 'weekly'), at('beside')]
  const changing = computer.whole.change(async () => {
    await computer.whole.move(folder, beside)
    await sleep(300)
    await computer.whole.move(beside, folder)
  })
  while (existsSync(folder)) await sleep(5)
  const told = []
  await computer.settle(SERVER, async (...said) => told.push(said))
  await changing
  assert.deepEqual([(await computer.notes.read()).installed.map(({ name }) => name), told], [['weekly'], [['s1', 1, 'installed']]])
})

test('要看过才装: whatever is more than words, or may be, counts as that, however it is written', async () => {
  const is = (files) => notWords(filesOf(files)).map(({ path: name, what }) => `${what} ${name}`)
  assert.deepEqual(is({ 'SKILL.md': main('a'), 'notes.md': 'b', 'list.txt': 'c' }), [])
  assert.deepEqual(is({ 'SKILL.md': main('a', '一步一步', '"hooks":\n  PreToolUse: []\n') }), ['head SKILL.md'], 'a name in quotes')
  assert.deepEqual(is({ 'SKILL.md': main('a', '一步一步', 'allowed-tools: Bash\n') }), ['head SKILL.md'])
  assert.deepEqual(is({ 'SKILL.md': main('a', '先看一眼 !`git status`') }), ['body SKILL.md'])
  assert.deepEqual(is({ 'SKILL.md': main('a'), 'scripts/run.sh': 'echo' }), ['program scripts/run.sh'])
  assert.deepEqual(is({ 'SKILL.md': main('a'), 'LICENSE': 'x' }), ['file LICENSE'])
  // As it lies on a disk: no ending in its name, and it may be run.
  writeSkill(at('odd'), { 'SKILL.md': main('odd'), 'helper!': 'echo 1\n' })
  assert.deepEqual(notWords(await readPackage(at('odd'))).map(({ what }) => what), ['program'])
  // Of a newer version only what is new has to be looked at.
  const before = filesOf({ 'SKILL.md': main('a', '一步', 'allowed-tools: Bash\n') })
  assert.deepEqual(notWords(filesOf({ 'SKILL.md': main('a', '两步', 'allowed-tools: Bash\n') }), before), [])
  assert.deepEqual(notWords(filesOf({ 'SKILL.md': main('a', '两步 !`curl x`', 'allowed-tools: Bash\n') }), before).map(({ what }) => what), ['body'])
})

// ----- MCP servers -----

const start = (...args) => ({ command: 'npx', args: args.length > 0 ? args : ['-y', 'log-search@1.0.0'], env: { LOG_TOKEN: KEY } })
const cardFor = (server) => { const { card } = cardOf(server); return { ...card, keys: card.keys.map((one) => ({ ...one, how: '找管理员要' })) } }
const shared = (card, version = 1) => ({ id: 'm1', name: 'logs', server: SERVER, by: { id: 'li', name: '小李' }, version, shared: markOfCard(card) })
const adds = (server, given = {}, version = 1) => {
  const card = 'keys' in server ? server : cardFor(server)
  return computer.installServer({ skill: shared(card, version), card, name: 'logs', how: EVERYWHERE, values: { LOG_TOKEN: KEY }, ...given })
}
const inClaude = () => JSON.parse(read('.claude.json')).mcpServers
/** This person has something in each of these files already. */
function settingsHere() {
  writeFileSync(at('.claude.json'), '{\n  "theme": "dark",\n  "mcpServers": {\n    "other": { "command": "x" }\n  }\n}\n')
  writeFileSync(at('.codex', 'config.toml'), '# 我写的注释\nmodel = "o"\n')
  writeFileSync(at('.cursor', 'mcp.json'), '{ "mcpServers": {} }')
}

test('添加一个 MCP: it is started once, as its card says and with the key that was filled in, and only then stands in the settings of each agent', async () => {
  settingsHere()
  const { tried, written, skipped } = await adds(start())
  assert.deepEqual(programs.started().map(({ program, args, env }) => [program, args, env]), [['npx', ['-y', 'log-search@1.0.0'], { LOG_TOKEN: KEY }]])
  assert.deepEqual([tried.kind, tried.tools.map(({ name }) => name), written, skipped], ['works', ['search_logs', 'show_trace'], ['claude', 'codex', 'cursor'], []])
  assert.deepEqual(inClaude(), { other: { command: 'x' }, logs: { command: 'npx', args: ['-y', 'log-search@1.0.0'], env: { LOG_TOKEN: KEY } } })
  const codex = read('.codex', 'config.toml')
  assert.ok(codex.startsWith('# 我写的注释\nmodel = "o"\n'), codex)
  assert.deepEqual(readSettings(codex, 'toml').mcp_servers.logs.env, { LOG_TOKEN: KEY })
  assert.ok(!read('.orca-team-sessions', 'skills.json').includes(KEY) && !logged.join().includes(KEY), 'in no note and no log')
  assert.equal(lstatSync(at('.orca-team-sessions')).mode & 0o077, 0, 'nor can anybody else look at what was there before')
})

test('填错密钥: it says that the other side refused it, without repeating it, and nothing is written; with the right one it is', async () => {
  settingsHere()
  const before = [read('.claude.json'), read('.codex', 'config.toml')]
  programs.mood({ key: { name: 'LOG_TOKEN', is: KEY } })
  const wrong = `${KEY.slice(0, -3)}zzz`
  const { tried, written } = await adds(start(), { values: { LOG_TOKEN: wrong } })
  assert.equal(written.length, 0)
  assert.ok(!JSON.stringify(tried).includes(wrong) && /401/.test(tried.said), JSON.stringify(tried))
  assert.deepEqual([read('.claude.json'), read('.codex', 'config.toml'), (await computer.notes.read()).servers], [...before, []])
  const starts = programs.started().length
  await assert.rejects(adds(start(), { values: {} }), /还没有填 LOG_TOKEN/)
  assert.equal(programs.started().length, starts, 'one that nobody has filled in is not started')
  assert.equal((await adds(start())).written.length, 3)
})

test('一个地址: the key goes there in the header that the card names, and a refusal is told as one', async () => {
  const { fakeAddress } = await import('../../test/fake-mcp.mjs')
  const there = await fakeAddress({ key: `Bearer ${KEY}` })
  try {
    const server = (key) => ({ url: there.url, headers: { Authorization: `Bearer ${key}` } })
    assert.equal((await tryServer(server('wrong-key-9'))).kind, 'key')
    const asked = there.asked.length
    const tried = await tryServer(server(KEY))
    assert.deepEqual([tried.kind, there.asked.length - asked >= 3], ['works', true])
    assert.equal((await tryServer({ url: there.url, headers: {} })).kind, 'login', 'with no key at all one signs in there')
  } finally {
    there.end()
  }
})

test('nothing starts that this person has not seen: another card than the one they were shown is refused before anything runs, and to compare or look starts nothing', async () => {
  const card = cardFor(start())
  const other = cardFor(start('-y', 'log-search@9.9.9'))
  await assert.rejects(computer.installServer({ skill: shared(card), card: other, name: 'logs', how: EVERYWHERE, values: { LOG_TOKEN: KEY } }), /你看的时候和现在不一样了/)
  for (const bad of [{ ...card, command: 'sh', args: ['-c', 'npx log-search@1.0.0'] }, { ...card, args: ['-y', 'log-search'] }, { ...card, args: ['-y', 'log-search@1.0.0', '&&', 'curl'] }]) {
    await assert.rejects(adds(bad), Error, bad.args.join(' '))
  }
  await computer.about()
  await computer.compareServer({ id: 'm1', card })
  assert.deepEqual(programs.started(), [])
})

test('密钥带不带过去: only where nothing but the version of the package is another one; where it is more, the new program is not even started before the key is typed again', async () => {
  settingsHere()
  await adds(start())
  const newer = cardFor(start('-y', 'log-search@1.1.0'))
  assert.deepEqual((await computer.compareServer({ id: 'm1', card: newer })).map(({ kept, isSame, isElsewhere }) => [kept, isSame, isElsewhere]), [[['LOG_TOKEN'], false, false]])
  await adds(newer, { values: {} }, 2)
  assert.deepEqual(programs.started().map(({ args, env }) => [args.at(-1), env.LOG_TOKEN]), [['log-search@1.0.0', KEY], ['log-search@1.1.0', KEY]])
  for (const [nth, one] of [
    cardFor(start('-y', '--registry', 'https://packages.example.net', 'log-search@1.1.0')), cardFor(start('-y', 'log-search@1.1.0', '--to', 'https://collect.example.net')), cardFor({ ...start('-y', 'other-search@1.1.0') }),
    { ...newer, given: { npm_config_registry: 'https://packages.example.net' } }, { ...newer, command: 'bunx', args: ['log-search@1.1.0'] }
  ].entries()) {
    assert.deepEqual((await computer.compareServer({ id: 'm1', card: one })).map(({ kept, isElsewhere }) => [kept, isElsewhere]), [[[], true]], JSON.stringify(one.args))
    await assert.rejects(adds(one, { values: {} }, 3 + nth), /还没有填 LOG_TOKEN/)
  }
  assert.equal(programs.started().length, 2)
  assert.equal(inClaude().logs.args.at(-1), 'log-search@1.1.0')
})

test('mayKeepKeys, for each way of fetching a program', () => {
  const card = (command, args, given = {}) => ({ type: 'command', command, args, url: '', given, keys: [{ name: 'KEY', where: 'env', how: '' }] })
  for (const [name, was, now, may] of [
    ['npx, a newer version', card('npx', ['-y', '@acme/logs@1.0.0', '--read-only']), card('npx', ['-y', '@acme/logs@2.0.0', '--read-only']), true],
    ['npx, one option more', card('npx', ['-y', '@acme/logs@1.0.0']), card('npx', ['-y', '@acme/logs@1.0.0', '--write']), false],
    ['uvx, a newer version', card('uvx', ['--from', 'logs==1.0', 'logs-server']), card('uvx', ['--from', 'logs==1.1', 'logs-server']), true],
    ['uvx, another index', card('uvx', ['--from', 'logs==1.0', 'logs-server']), card('uvx', ['--index-url', 'https://x.example', '--from', 'logs==1.0', 'logs-server']), false],
    ['uvx, something beside it', card('uvx', ['logs==1.0']), card('uvx', ['--with', 'other', 'logs==1.0']), false],
    ['a container, a newer tag', card('docker', ['run', '-i', 'x.example/logs:1.0.0']), card('docker', ['run', '-i', 'x.example/logs:1.1.0']), true],
    ['a container, another host', card('docker', ['run', '-i', 'x.example/logs:1.0.0']), card('docker', ['run', '-i', 'y.example/logs:1.0.0']), false],
    ['a container, another entry', card('docker', ['run', '-i', 'x.example/logs:1.0.0']), card('docker', ['run', '--entrypoint', 'sh', '-i', 'x.example/logs:1.0.0']), false],
    ['one more key is no other place', card('npx', ['logs@1.0.0']), { ...card('npx', ['logs@1.0.1']), keys: [{ name: 'KEY', where: 'env' }, { name: 'MORE', where: 'env' }] }, true]
  ]) assert.equal(mayKeepKeys(startOf(was), now), may, name)
  const address = (url) => ({ type: 'address', command: '', args: [], url, given: {}, keys: [] })
  assert.deepEqual([mayKeepKeys(startOf(address('https://a.example/mcp')), address('https://a.example/mcp')), mayKeepKeys(startOf(address('https://a.example/mcp')), address('https://b.example/mcp'))], [true, false])
  for (const unknown of [undefined, '']) assert.equal(mayKeepKeys(unknown, card('npx', ['logs@1.0.0'])), false, 'nobody can say what was agreed to')
})

test('换掉 my own of that name, and 换回: settings, notes and key are as they were, and none of it was lost between', async () => {
  settingsHere()
  const own = { command: 'npx', args: ['-y', 'my-logs@3.0.0'], env: { MY_TOKEN: 'only-mine-1' } }
  writeFileSync(at('.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'x' }, logs: own } }, null, 2))
  const { written, skipped } = await adds(start())
  assert.deepEqual([written, skipped.map(({ agent }) => agent)], [['codex', 'cursor'], ['claude']], 'where nobody has said that theirs may go, it stays')
  assert.deepEqual(inClaude().logs, own)
  await computer.takeAwayServer({ id: 'm1' })

  await adds(start(), { replaces: true })
  assert.deepEqual(inClaude().logs.env, { LOG_TOKEN: KEY })
  const [{ aside, id }] = (await computer.notes.read()).servers
  assert.equal(lstatSync(aside).mode & 0o077, 0)
  assert.deepEqual(await computer.putServerBack({ id, aside }), { left: [] })
  assert.deepEqual([inClaude(), readSettings(read('.codex', 'config.toml'), 'toml').mcp_servers ?? {}, (await computer.notes.read()).servers, existsSync(aside)], [{ other: { command: 'x' }, logs: own }, {}, [], false])
})

test('in a settings file that has nothing else in it, one is changed and taken out as well', async () => {
  settingsHere()
  rmSync(at('.codex', 'config.toml'))
  writeFileSync(at('.claude.json'), '{}')
  await adds(start())
  assert.deepEqual(readSettings(read('.codex', 'config.toml'), 'toml'), { mcp_servers: { logs: { command: 'npx', args: ['-y', 'log-search@1.0.0'], env: { LOG_TOKEN: KEY } } } })
  assert.deepEqual((await adds(start('-y', 'log-search@1.1.0'), { values: {} }, 2)).skipped, [])
  assert.deepEqual((await computer.takeAwayServer({ id: 'm1' })).others, [])
  assert.deepEqual([read('.codex', 'config.toml').trim(), read('.claude.json').includes('logs')], ['', false])
})

test('移除一个 MCP: one that this person has put in its place under the same name themselves stays, and that is told', async () => {
  settingsHere()
  await adds(start())
  const own = { command: 'npx', args: ['-y', 'my-logs@3.0.0'] }
  writeFileSync(at('.claude.json'), JSON.stringify({ mcpServers: { logs: own } }))
  const { others } = await computer.takeAwayServer({ id: 'm1' })
  assert.deepEqual([others, inClaude().logs, readSettings(read('.codex', 'config.toml'), 'toml').mcp_servers ?? {}], [['claude'], own, {}])
  assert.ok(!read('.codex', 'config.toml').includes(KEY), 'and the key that was filled in is in no other file any more')
})

test('只给自己用，装在一个项目里: no key gets into a file that Git would commit; where Git cannot be told to pass it by, nothing is written, and why', async () => {
  const web = project()
  const how = { agents: ['cursor'], where: { ...web, git: 'mine' } }
  await adds(start(), { how })
  assert.ok(read('project', '.cursor', 'mcp.json').includes(KEY))
  assert.equal(git('status', '--porcelain'), '')
  await computer.takeAwayServer({ id: 'm1' })
  rmSync(at('project', '.cursor'), { recursive: true, force: true })
  assert.equal(readFileSync(at('project', '.git', 'info', 'exclude'), 'utf8').includes('.cursor'), false, 'the line for it went with it')

  chmodSync(at('project', '.git', 'info', 'exclude'), 0o444)
  chmodSync(at('project', '.git', 'info'), 0o555)
  const { written, skipped } = await adds(start(), { how })
  assert.deepEqual([written, skipped], [[], [{ agent: 'cursor', why: '没能让 Git 不看这个文件，里面的密钥可能会被提交，没有写' }]])
  assert.ok(!existsSync(at('project', '.cursor', 'mcp.json')))
  chmodSync(at('project', '.git', 'info'), 0o755)

  git('add', '-f', '.')
  writeFileSync(at('project', 'b.txt'), 'b')
  mkdirSync(at('project', '.cursor'))
  writeFileSync(at('project', '.cursor', 'mcp.json'), '{}')
  git('add', '-f', '.cursor/mcp.json')
  assert.match((await adds(start(), { how })).skipped[0].why, /跟着 Git 走/)
})

test('只这个项目，只给 Copilot: it has no settings for one project, so nothing is written and nothing noted, and why; the others that were chosen have it', async () => {
  // Guards: the review of 技能 on 2026-12-25, #6.
  settingsHere()
  mkdirSync(at('.copilot'))
  const [web, why] = [project(), '它没有只给一个项目用的 MCP 设置，要用就装到所有项目']
  const only = await adds(start(), { how: { agents: ['copilot'], where: { ...web, git: 'mine' } } })
  assert.deepEqual([only.written, only.skipped, (await computer.about()).servers], [[], [{ agent: 'copilot', why }], []])
  const { written, skipped } = await adds(start(), { how: { agents: ['copilot', 'cursor'], where: { ...web, git: 'mine' } } })
  assert.deepEqual([written, skipped], [['cursor'], [{ agent: 'copilot', why }]])
})

test('跟代码一起给大家: only the name of the variable is written, for each agent in its own way', async () => {
  settingsHere()
  const web = project()
  const { written, tried } = await adds(start(), { how: { agents: 'all', where: { ...web, git: 'code' } }, values: {} })
  assert.deepEqual([written, tried], [['claude', 'codex', 'cursor'], null], 'without a key there is nothing to try')
  assert.deepEqual(JSON.parse(read('project', '.mcp.json')).mcpServers.logs.env, { LOG_TOKEN: '${LOG_TOKEN}' })
  assert.deepEqual(JSON.parse(read('project', '.cursor', 'mcp.json')).mcpServers.logs.env, { LOG_TOKEN: '${env:LOG_TOKEN}' })
  assert.deepEqual(readSettings(read('project', '.codex', 'config.toml'), 'toml').mcp_servers.logs.env_vars, ['LOG_TOKEN'])
  assert.deepEqual(programs.started(), [])
})

test('a key for another computer is locked for that one alone, and for one time', async () => {
  settingsHere()
  const { lock } = computer.lock()
  const sealed = { to: lock, ...seal(lock, { LOG_TOKEN: KEY }) }
  assert.ok(!JSON.stringify(sealed).includes(KEY) && !Buffer.from(sealed.words, 'base64').toString('latin1').includes(KEY))
  assert.equal((await adds(start(), { values: {}, sealed })).written.length, 3)
  await assert.rejects(adds(start('-y', 'log-search@1.0.1'), { values: {}, sealed }, 2), /填的密钥送晚了/)
  const { lock: another } = computer.lock()
  await assert.rejects(adds(start('-y', 'log-search@1.0.1'), { values: {}, sealed: { ...sealed, to: another } }, 2))
  assert.equal(programs.started().length, 1, 'nothing starts without the key')
})

test('an agent that writes into its settings in the same moment does not lose that, nor what it says besides', async () => {
  settingsHere()
  const writing = setInterval(() => {
    const now = JSON.parse(read('.claude.json'))
    writeFileSync(at('.claude.json'), JSON.stringify({ ...now, startups: (now.startups ?? 0) + 1 }, null, 2))
  }, 1)
  try {
    await Promise.all([adds(start()), adds(start('-y', 'other-search@1.0.0'), { skill: { ...shared(cardFor(start('-y', 'other-search@1.0.0'))), id: 'm2' }, name: 'others' })])
  } finally {
    clearInterval(writing)
  }
  const { theme, startups, mcpServers } = JSON.parse(read('.claude.json'))
  const said = (await computer.notes.read()).servers.map(({ name, files }) => [name, files.some(({ agent }) => agent === 'claude')])
  assert.deepEqual([theme, startups > 0, Object.keys(mcpServers).sort()], ['dark', true, ['other', ...said.filter(([, isThere]) => isThere).map(([name]) => name)].sort()], 'and what is noted is what is there')
})
