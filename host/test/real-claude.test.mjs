/**
 * What a copy of a session makes of what the real Claude Code does (test/real/claude.json): every way in which it went with the real
 * one is played again, in the order and at the pace that it had, only faster. Nothing here was made up.
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { FASTER, realAgain } from '../../test/real/again.mjs'
import { CLAUDE, runOfClaude } from '../../test/real/like.mjs'
import { KINDS } from '../../server/knowledge/agent/kinds.mjs'
import { ConversationReader } from '../conversation.mjs'
import { askCopy } from '../feishu/read-only.mjs'
import { isWorthTelling } from '../feishu/why-not.mjs'
import { permissionModeOf } from '../files.mjs'

/** What a copy is given of time (`LIMIT` in read-only.mjs). */
const TWO_MINUTES = 120_000
const kept = { ...process.env }
let [home, does] = ['', null]

before(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'real-claude-'))
  await mkdir(path.join(home, 'project'))
  does = await realAgain(home, 'claude')
  Object.assign(process.env, { HOME: home, PATH: `${path.join(home, 'bin')}${path.delimiter}${kept.PATH}` })
})
after(async () => {
  Object.assign(process.env, kept)
  await rm(home, { recursive: true, force: true })
})

/** @returns what whoever asked gets: `text`, or why there is none; and each try that was told of, with the moment that it had with the real one */
async function asks(name) {
  await does(runOfClaude(name))
  const [tries, began] = [[], Date.now()]
  const id = '432136e9-dbf8-40cb-b9da-0fe7232c67ed'
  const session = { id, cwd: path.join(home, 'project'), file: path.join(home, '.claude', 'projects', 'project', `${id}.jsonl`) }
  const how = { folder: path.join(home, 'kept'), signal: new AbortController().signal, limit: TWO_MINUTES / FASTER, onTry: (one) => tries.push({ ...one, at: (Date.now() - began) * FASTER }) }
  return askCopy(session, '怎么退款', how).then(({ text }) => ({ text, tries }), ({ code, message, detail }) => ({ code, message, detail, tries }))
}

test('it answers', async () => {
  assert.equal((await asks('copy answers')).text, '看过了：重试次数改成 3 了。')
  assert.equal((await asks('copy, slow')).text, '看过了：重试次数改成 3 了。')
})

const REASONS = [
  ['copy, not signed in', 'signed_out', /没有登录/], ['copy, the sign-in is over', 'signed_out', /没有登录/], ['copy, all is used up', 'limit', /额度用完了/], ['copy, refused with 404', 'no_model', /模型/],
  ['copy, refused with 400', 'too_long', /太长/], ['copy, refused with 529', 'busy', /太忙/], ['copy, no such session', 'not_found', /找不到这个会话/], ['copy, an option it does not know', 'too_old', /太旧/]
]
for (const [name, code, words] of REASONS) {
  test(`11 号：${name}: whoever asked reads why, at once`, async () => {
    const said = await asks(name)
    assert.deepEqual([said.code, words.test(said.message)], [code, true], JSON.stringify(said))
  })
}

// It tries again by itself for about three minutes, and is ended after two.
const TRYING = [
  ['copy, its gateway is not on', /连不上它的服务器/, /代理没开/], ['copy, the proxy is not on', /连不上它的服务器/, /代理没开/], ['copy, no network', /连不上它的服务器/, /代理没开/], ['copy, the connection breaks', /连不上它的服务器/, /代理没开/],
  ['copy, refused with 429', /限流/, /过几分钟/], ['copy, refused with 500', /太忙，或者出错了/, /过几分钟/], ['copy, refused with 401', /没有登录，或者登录过期了/, /登录好再送/]
]
for (const [name, is, next] of TRYING) {
  test(`11 号：${name}: what is in the way is known within half a minute, and is what whoever asked reads in the end`, async () => {
    const said = await asks(name)
    const first = said.tries.find((one) => isWorthTelling(one, one.at))
    assert.ok(first?.at < 30_000, `the first one that is told is that after ${first?.at} ms`)
    assert.match(said.message, is)
    assert.match(said.detail, next)
  })
}

test('11 号：nothing at all comes back from where its model is: it says nothing either for more than two minutes, and that is said', async () => {
  const said = await asks('copy, its gateway does not answer')
  assert.deepEqual([said.code, said.tries], ['too_slow', []])
  assert.match(said.message, /没有动静，停下了，可能连不上模型/)
})

test('what the night hears of the real one: what it used, what it read, and why it did not get to its end', () => {
  const { hear } = KINDS.find(({ kind }) => kind === 'claude')
  const heard = (name) => runOfClaude(name).lines.map(({ said }) => hear(said))
  const works = heard('night, works')
  assert.deepEqual(works[0].began.servers, [])
  assert.deepEqual(works.flatMap(({ uses = [] }) => uses).map(({ name }) => name), ['Read', 'Edit', 'Write'])
  assert.match(works.flatMap(({ answers = [] }) => answers)[0].read, /^1\texport const retry/, 'lines have their numbers in front, without blanks')
  const last = works.findLast(({ dollars }) => dollars !== undefined)
  assert.ok(last.dollars > 0 && last.problem === undefined && last.tokens.output > 0)
  assert.equal(heard('night, its budget is gone').findLast(({ problem }) => problem).problem, '到了这一次的上限，停下了')
  const refused = heard('night, refused with 529').findLast(({ problem }) => problem)
  assert.match(refused.problem, /Overloaded/)
  assert.notEqual(refused.code, 'success', 'it stands in the log as why it failed')
})

test('a real file of a session is read: what was said, each step with its result, and why there was no answer; nothing of the instructions of the program', async () => {
  const reader = new ConversationReader()
  const records = (await readFile(new URL('../../test/real/claude-session.jsonl', import.meta.url), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
  const items = records.map((record) => reader.read(record)).filter(Boolean).map(({ item }) => item)
  const blocks = items.flatMap((item) => item.blocks)
  assert.deepEqual(items.filter(({ kind, blocks: [{ t }] }) => kind === 'user' && t === 'text').map(({ blocks: [{ text }] }) => text.split(' ')[0]), ['把重试次数改成', '再部署一下', '在吗'])
  const uses = blocks.filter(({ t }) => t === 'use')
  assert.deepEqual(uses.map(({ name }) => name), ['Read', 'Edit', 'Bash', 'Write', 'Bash'])
  for (const { id } of uses) assert.equal(blocks.filter(({ t, id: its }) => t === 'result' && its === id).length, 1, id)
  assert.deepEqual(items.filter(({ failed }) => failed).length, 1)
  assert.ok(!JSON.stringify(items).includes('system-reminder'))
  assert.ok(items.every(({ auto }) => !auto), 'a person said it, though its records have more about that than the made-up ones')
})

test('in a terminal it says what it is at: at first nothing, then free, at work, waiting for its owner; and other files lie beside that', () => {
  const { states, besides } = CLAUDE.terminal
  assert.deepEqual(states.map(({ said }) => said.status).filter((status, nth, all) => nth === 0 || status !== all[nth - 1]), [undefined, 'idle', 'busy', 'idle', 'busy', 'waiting'])
  for (const { said } of states) for (const name of ['pid', 'sessionId', 'startedAt', 'procStart', 'entrypoint']) assert.ok(name in said, name)
  assert.ok(besides.every((name) => !/^\d+\.json$/.test(name)))
})

test('how it asks its owner is read from what the real one writes down, in each of its modes, in a terminal and in a chat of Orca’s', async () => {
  const { runs } = JSON.parse(await readFile(new URL('../../test/real/claude-modes.json', import.meta.url), 'utf8'))
  const file = path.join(home, 'modes.jsonl')
  const seen = new Set()
  for (const { args, inChat, records } of runs) {
    const began = Date.parse(records.find(({ timestamp }) => timestamp).timestamp)
    // Started with nothing it is in `auto`, since a version that is not long out.
    const mode = { '--dangerously-skip-permissions': 'bypassPermissions', undefined: 'auto' }[args.at(-1)] ?? args.at(-1)
    const said = records.flatMap(({ promptSource }, nth) => (promptSource ? [nth] : []))
    // What came after each thing that was said: results of steps, that it was stopped, records that have no time.
    for (const [nth, at] of said.entries()) {
      await writeFile(file, records.slice(0, said[nth + 1] ?? records.length).map((one) => `${JSON.stringify(one)}\n`).join(''))
      const told = await permissionModeOf({ file }, began)
      assert.equal(told, records[at].permissionMode, `${args.join(' ')}, ${nth}`)
      if (nth === 0) assert.equal(told, mode, args.join(' '))
      seen.add(`${inChat ? 'chat' : 'terminal'} ${told}`)
    }
  }
  assert.deepEqual([...seen].sort(), ['chat acceptEdits', 'chat bypassPermissions', 'chat default', 'chat plan', 'terminal acceptEdits', 'terminal auto', 'terminal bypassPermissions', 'terminal default', 'terminal dontAsk', 'terminal plan'])
})
