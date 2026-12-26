/**
 * What this plugin makes of what the real Codex does (test/real/codex.json): every way in which it went with the real one is played
 * again, in the order and at the pace that it had, only faster. Nothing here was made up.
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { FASTER, realAgain } from '../../test/real/again.mjs'
import { CODEX, runOfCodex } from '../../test/real/like.mjs'
import { KINDS } from '../../server/knowledge/agent/kinds.mjs'
import { CodexConversationReader } from '../codex-conversation.mjs'
import { askCopy } from '../feishu/read-only.mjs'
import { isWorthTelling } from '../feishu/why-not.mjs'
import { noAnswerIn } from '../no-answer.mjs'

/** What a copy is given of time (`LIMIT` in read-only.mjs). */
const TWO_MINUTES = 120_000
const kept = { ...process.env }
let [home, does] = ['', null]

before(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'real-codex-'))
  await mkdir(path.join(home, 'project'))
  does = await realAgain(home, 'codex', CODEX.features)
  Object.assign(process.env, { HOME: home, PATH: `${path.join(home, 'bin')}${path.delimiter}${kept.PATH}` })
})
after(async () => {
  Object.assign(process.env, kept)
  await rm(home, { recursive: true, force: true })
})

/** @returns what whoever asked gets: `text`, or why there is none; and each try that was told of, with the moment that it had with the real one */
async function asks(name) {
  await does(runOfCodex(name))
  const [tries, began] = [[], Date.now()]
  const id = '01a2a982-cca8-7431-b168-30ee041fa097'
  const session = { id: `codex:${id}`, cwd: path.join(home, 'project'), file: path.join(home, '.codex', 'sessions', '2026', `rollout-${id}.jsonl`) }
  const how = { folder: path.join(home, 'kept'), signal: new AbortController().signal, limit: TWO_MINUTES / FASTER, onTry: (one) => tries.push({ ...one, at: (Date.now() - began) * FASTER }) }
  return askCopy(session, '怎么退款', how).then(({ text }) => ({ text, tries }), ({ code, message, detail }) => ({ code, message, detail, tries }))
}

test('it answers, also where its model would have liked to do more than that; and it may look whether anything is connected', async () => {
  for (const name of ['copy answers', 'copy, slow', 'copy, looks for what is connected']) assert.equal((await asks(name)).text, '看过了：重试次数改成 3 了。', name)
})

const REASONS = [
  ['copy, not signed in', 'signed_out', /没有登录/], ['copy, refused with 401', 'signed_out', /没有登录/], ['copy, all is used up', 'limit', /额度用完了/], ['copy, refused with 404', 'no_model', /模型/],
  ['copy, refused with 400', 'too_long', /太长/], ['copy, refused with 429', 'no_model_answer', /现在答不了，它的服务器暂时限流了$/], ['copy, refused with 500', 'no_model_answer', /现在答不了，它的服务器太忙，或者出错了$/],
  ['copy, refused with 503', 'no_model_answer', /现在答不了，它的服务器太忙，或者出错了$/], ['copy, refused with 403', 'no_model_answer', /现在答不了，它的服务器不让现在这个网络用$/], ['copy, the connection breaks', 'busy', /连不上/], ['copy, no such session', 'not_found', /找不到这个会话/], ['copy, an option it does not know', 'too_old', /太旧/]
]
for (const [name, code, words] of REASONS) {
  test(`11 号：${name}: whoever asked reads why`, async () => {
    const said = await asks(name)
    assert.deepEqual([said.code, words.test(said.message)], [code, true], JSON.stringify(said))
  })
}

// Against: “用了 2 分钟还没有答完” and “它说了一半” of one that never got through to its model: without a network it tries for ever.
for (const [name, within] of [['copy, its gateway is not on', 10_000], ['copy, the proxy is not on', 15_000], ['copy, no network', 30_000], ['copy, its gateway does not answer', 50_000]]) {
  test(`11 号：${name}: what is in the way is known long before its time is over, and is what whoever asked reads in the end`, async () => {
    const said = await asks(name)
    const first = said.tries.find((one) => isWorthTelling(one, one.at))
    assert.ok(first?.at < within, `the first one that is told is that after ${first?.at} ms`)
    assert.ok(said.tries.every(({ nth, status }, at) => status === null && nth > (said.tries[at - 1]?.nth ?? 0)), 'each is one more, also where it takes another way')
    assert.match(said.message, /^主人的 codex .* 分钟里试了 \d+ 次，连不上它的服务器，停下了$/)
    assert.match(said.detail, /代理没开/)
  })
}

test('what the night hears of the real one: its commands with what they gave, what it used; that it was cut off for a moment is no failure, and a real one is', () => {
  const { hear } = KINDS.find(({ kind }) => kind === 'codex')
  const heard = (name) => runOfCodex(name).lines.map(({ said }) => hear(said))
  const works = heard('works')
  assert.deepEqual(works.flatMap(({ uses = [] }) => uses).map(({ about }) => about.replace(/^\S+ -lc /, '')), ["'cat src/a.ts'", "'ls not-there'", "'mkdir -p result && echo done > result/a.md'"])
  assert.deepEqual(works.flatMap(({ answers = [] }) => answers).map(({ isError }) => isError), [false, true, false])
  assert.ok(works.at(-1).tokens.output > 0)
  assert.ok(runOfCodex('works, and is cut off for a while').lines.some(({ said }) => said.type === 'error'))
  assert.deepEqual(heard('works, and is cut off for a while').flatMap(({ problem }) => problem ?? []), [])
  assert.match(heard('copy, refused with 503').findLast(({ problem }) => problem).problem, /at capacity/)
})

test('a real file of a session is read: what was said, each step with its result, and why there was no answer; nothing of the instructions of the program', async () => {
  const reader = new CodexConversationReader()
  const items = new Map()
  for (const line of (await readFile(new URL('../../test/real/codex-session.jsonl', import.meta.url), 'utf8')).trim().split('\n')) {
    for (const { change } of reader.read(line)) if (change) items.set(change.item.id, change.item)
  }
  const all = [...items.values()]
  const blocks = all.flatMap((item) => item.blocks)
  assert.deepEqual(all.filter(({ kind, blocks: [{ t }] }) => kind === 'user' && t === 'text').map(({ blocks: [{ text }] }) => text.split(' ')[0]), ['把重试次数改成', '再看一下', '在吗', '在吗'])
  const uses = blocks.filter(({ t }) => t === 'use')
  assert.deepEqual(uses.map(({ name }) => name), ['shell', 'apply_patch', 'apply_patch', 'shell', 'shell'])
  for (const { id } of uses) assert.equal(blocks.filter(({ t, id: its }) => t === 'result' && its === id).length, 1, id)
  assert.equal(blocks.filter(({ text }) => text === '看过了：重试次数改成 3 了。').length, 2)
  const failed = all.filter((item) => item.failed)
  assert.deepEqual(failed.map(({ failed: { error }, blocks: [{ text }] }) => [error, noAnswerIn(text, NaN).why]), [['server_overloaded', null], ['usage_limit_exceeded', 'limit']], 'why there was no answer, once each')
  assert.ok(!/You are Codex|skills_instructions|environment_context/.test(JSON.stringify(all)))
  assert.deepEqual([reader.about.cwd, reader.about.version, reader.isAtWork], ['/home/xiaoli/sample/shop', '0.180.0', false])
})
