/**
 * The key of an MCP server once that is taken off a computer, or another key took its place: it is in no settings file and in none of
 * the copies that this program keeps of them, each of which is read here as it lies on the disk. All else in the copies stays,
 * and what somebody else keeps is said and not touched.
 */
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test as begin } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fakePrograms } from '../../test/fake-mcp.mjs'
import { KEY } from '../../test/skills-play.mjs'
import { cardOf, markOfCard } from '../mcp/card.mjs'
import { goneWords } from '../mcp/gone-words.mjs'
import { SkillsComputer } from '../skills/computer.mjs'

/** None of these takes long: one that waits for ever would keep the whole run from ending. */
const test = (name, run) => begin(name, { timeout: 60_000 }, run)
const { PATH, HOME } = process.env
const EVERYWHERE = { agents: 'all', where: 'everywhere' }
const NEW_KEY = KEY.replace(/.{6}$/, 'Zz9Yy8')
/** What this person has beside it, with a key of its own that nobody has asked to be rid of. */
const MINE = { command: 'npx', args: ['-y', 'mine-own@1.2.3'], env: { A_TOKEN: 'only-mine-and-to-stay' } }
let home
/** @type {SkillsComputer} */
let computer

beforeEach(() => {
  home = process.env.HOME = mkdtempSync(path.join(tmpdir(), 'keys-gone-'))
  for (const folder of ['.claude', '.codex', '.cursor']) mkdirSync(at(folder))
  process.env.PATH = `${fakePrograms(at('fake')).path}${path.delimiter}${PATH}`
  writeFileSync(at('.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { mine: MINE } }, null, 2))
  writeFileSync(at('.codex', 'config.toml'), 'model = "gpt" # what I like\n\n[mcp_servers.mine]\ncommand = "npx"\nargs = ["-y", "mine-own@1.2.3"]\n')
  writeFileSync(at('.cursor', 'mcp.json'), JSON.stringify({ mcpServers: { mine: MINE } }))
  computer = new SkillsComputer({ folder: at('.orca-team-sessions'), log: () => {}, fetch: async () => ({ files: [] }) })
})
afterEach(() => {
  Object.assign(process.env, { HOME, PATH })
  if (existsSync(copiesAt())) chmodSync(copiesAt(), 0o700)
  rmSync(home, { recursive: true, force: true })
})

const at = (...names) => path.join(home, ...names)
const copiesAt = (...names) => at('.orca-team-sessions', 'backups', ...names)
/** Every copy that is kept, with all that it says. */
const copies = () => (existsSync(copiesAt()) ? readdirSync(copiesAt()).map((name) => ({ name, text: readFileSync(copiesAt(name), 'utf8') })) : [])
const copiesWith = (key) => copies().filter(({ text }) => text.includes(key)).map(({ name }) => name)
/** Every file in this home folder that has it, but for the stand-in, which notes what it was started with. */
const filesWith = (key) => readdirSync(home, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => path.join(one.parentPath, one.name)).filter((file) => !file.startsWith(at('fake')) && readFileSync(file, 'utf8').includes(key))
const start = (version = '1.0.0') => cardOf({ command: 'npx', args: ['-y', `log-search@${version}`], env: { LOG_TOKEN: 'x' } }).card
const adds = (card = start(), { values = { LOG_TOKEN: KEY }, how = EVERYWHERE, id = 'm1', name = 'logs', version = 1, ...more } = {}) => computer.installServer({
  skill: { id, server: 'https://team.example.com', name, by: { id: 'u1', name: '安' }, version, shared: markOfCard(card) }, card, name, how, values, ...more
})

test('移除以后，每一份备份里都没有那个密钥，别的都在: what is left of each copy can be put back as it is', async () => {
  await adds()
  await sleep(5)
  await adds(start('2.0.0'), { id: 'm2', name: 'traces', values: { LOG_TOKEN: 'of-the-other-one' } }) // each file is changed once more: there are copies with the key in them
  assert.equal(copiesWith(KEY).length, 3, 'one of each agent has it: this is what the test is about')
  const { copies: left, elsewhere } = await computer.takeAwayServer({ id: 'm1' })
  assert.deepEqual([left, elsewhere, copiesWith(KEY), filesWith(KEY)], [[], [], [], []])
  const ofClaude = copies().filter(({ name }) => name.startsWith('claude-')).map(({ text }) => JSON.parse(text))
  assert.ok(ofClaude.length >= 3)
  for (const one of ofClaude) assert.deepEqual([one.theme, one.mcpServers.mine, 'logs' in one.mcpServers], ['dark', MINE, false])
  assert.ok(copies().filter(({ name }) => name.startsWith('codex-')).every(({ text }) => text.startsWith('model = "gpt" # what I like\n') && text.includes('[mcp_servers.mine]')))
  assert.ok(copiesWith('of-the-other-one').length > 0, 'and the other one of the team is in them as it was')
})

test('换了密钥，旧的那个马上不在备份里；再移除，两个都不在', async () => {
  await adds()
  await adds(start(), { values: { LOG_TOKEN: NEW_KEY } })
  assert.deepEqual([copiesWith(KEY), filesWith(KEY)], [[], []])
  await adds(start('1.1.0'), { values: {}, version: 2 }) // a newer version, with the key that is there
  assert.deepEqual((await computer.takeAwayServer({ id: 'm1' })).copies, [])
  for (const key of [KEY, NEW_KEY]) assert.deepEqual(filesWith(key), [])
})

test('以前的版本留下的备份: also a key of long ago, and one of an older version, go with it', async () => {
  await adds()
  mkdirSync(copiesAt(), { recursive: true })
  const older = (version, key) => JSON.stringify({ mcpServers: { mine: MINE, logs: { command: 'npx', args: ['-y', `log-search@${version}`], env: { LOG_TOKEN: key } } } })
  writeFileSync(copiesAt('claude-1-.claude.json'), older('0.9.0', 'a-key-of-long-ago'))
  writeFileSync(copiesAt('claude-2-.claude.json'), older('1.0.0', NEW_KEY))
  await computer.takeAwayServer({ id: 'm1' })
  for (const key of ['a-key-of-long-ago', NEW_KEY, KEY]) assert.deepEqual(filesWith(key), [])
})

test('我自己的同名的，备份里不动: neither another program of that name, nor the very same one that was put by', async () => {
  for (const [nth, own] of [{ command: 'npx', args: ['-y', 'my-logs@3.0.0'], env: { MY_TOKEN: 'my-own-key-1' } }, { command: 'npx', args: ['-y', 'log-search@1.0.0'], env: { LOG_TOKEN: 'my-own-key-2' } }].entries()) {
    writeFileSync(at('.claude.json'), JSON.stringify({ mcpServers: { logs: own } }))
    await adds(start(), { replaces: true, id: `own${nth}` })
    const mine = `my-own-key-${nth + 1}`
    assert.ok(copiesWith(mine).length > 0)
    await computer.takeAwayServer({ id: `own${nth}` })
    assert.ok(copiesWith(mine).length > 0, own.args.join(' '))
    assert.deepEqual(filesWith(KEY), [])
  }
})

test('先用过“只这一次”，再装上、再移除: the file that this one start was given goes as well, and that of another server stays', async () => {
  const values = { LOG_TOKEN: KEY }
  const [once, others] = [await computer.serverForOnce('logs', start(), values), await computer.serverForOnce('traces', start(), { LOG_TOKEN: 'of-the-other-one' })]
  assert.ok(readFileSync(once, 'utf8').includes(KEY))
  await adds()
  assert.ok(existsSync(once), 'to install it is no reason')
  assert.deepEqual((await computer.takeAwayServer({ id: 'm1' })).copies, [])
  assert.deepEqual([filesWith(KEY), existsSync(once), existsSync(others)], [[], false, true])
})

test('只给 Claude、只这个项目: it stands under the folder of the project, in the settings and in the copies', async () => {
  mkdirSync(at('web'))
  await adds(start(), { how: { agents: ['claude'], where: { folder: at('web'), name: 'web', git: 'mine' } } })
  await adds(start('2.0.0'), { id: 'm2', name: 'traces', values: { LOG_TOKEN: 'of-the-other-one' } })
  assert.equal(copiesWith(KEY).length, 1)
  assert.deepEqual((await computer.takeAwayServer({ id: 'm1' })).copies, [])
  assert.deepEqual(filesWith(KEY), [])
})

test('有一份备份改不成: which one is said, and the settings are clean all the same', async () => {
  await adds()
  await adds(start('2.0.0'), { id: 'm2', name: 'traces', values: { LOG_TOKEN: 'of-the-other-one' } })
  const [bad] = copiesWith(KEY).filter((name) => name.startsWith('cursor-'))
  writeFileSync(copiesAt(bad), `{ "mcpServers": { "logs": { "env": { "LOG_TOKEN": "${KEY}"`) // cut off in the middle
  const { copies: left } = await computer.takeAwayServer({ id: 'm1' })
  assert.deepEqual([left, filesWith(KEY)], [[copiesAt(bad)], [copiesAt(bad)]])
  const { text, isAllGone } = goneWords('logs', true, [{ name: '这台电脑', keys: { from: 'files', left, elsewhere: [] } }])
  assert.ok(!isAllGone && text.includes(copiesAt(bad)) && !text.includes('已经从配置和插件的备份里删掉'), text)
})

test('别人留的备份: it is said that the key is in there, and nothing of it is touched', async () => {
  await adds()
  mkdirSync(at('.claude', 'backups'))
  const [claudes, others, clean] = [at('.claude', 'backups', '.claude.json.backup.1798138410477'), at('.codex', 'config.toml.bak'), at('.claude', 'backups', '.claude.json.backup.1')]
  const [ofClaude, ofCodex] = [readFileSync(at('.claude.json'), 'utf8'), readFileSync(at('.codex', 'config.toml'), 'utf8')]
  for (const [file, text] of [[claudes, ofClaude], [others, ofCodex], [clean, '{}']]) writeFileSync(file, text)
  const { elsewhere, copies: left } = await computer.takeAwayServer({ id: 'm1' })
  assert.deepEqual([elsewhere.sort(), left, readFileSync(claudes, 'utf8'), readFileSync(others, 'utf8')], [[claudes, others].sort(), [], ofClaude, ofCodex])
})

test('下架，从电脑上拿走: the copies are clean as well', async () => {
  await adds()
  await adds(start('2.0.0'), { id: 'm2', name: 'traces', values: { LOG_TOKEN: 'of-the-other-one' } })
  const told = []
  await computer.settle('https://team.example.com', async () => [{ id: 'm1', state: 'withdrawn', name: 'logs' }, { id: 'm2', state: 'shared' }], async () => {}, async (taken) => { told.push(taken) })
  assert.deepEqual([told.length, told[0].copies, filesWith(KEY)], [1, [], []])
})

test('说的话: only what is so', () => {
  const here = (keys) => [{ name: '这台电脑', keys: { from: 'files', left: [], elsewhere: [], ...keys } }]
  const said = (keys, hasKeys = true) => goneWords('logs', hasKeys, here(keys)).text
  assert.equal(said({}), 'logs 移除了。密钥已经从配置和插件的备份里删掉。')
  assert.equal(said({ elsewhere: ['C:\\Users\\li\\.claude\\backups\\.claude.json.backup.1798138410477'] }), 'logs 移除了。密钥已经从配置和插件的备份里删掉。Claude 自己也会留备份，我们删不了，要紧的密钥请换一个。')
  assert.match(said({ elsewhere: ['/home/li/.codex/config.toml.bak'] }), /config\.toml\.bak 不是我们留的，里面还有/)
  assert.equal(said({ from: 'orca' }), 'logs 移除了。密钥已经从 Orca 的列表里删掉。')
  assert.equal(said({}, false), 'logs 移除了')
  assert.ok(!said({ left: null }).includes('备份里删掉'), 'a computer with a program of before has not said so')
  assert.equal(goneWords('logs', true, [{ name: '这台电脑' }]).text, 'logs 移除了')
})
