/**
 * What is left on the computer of the team server once an agent is to be gone: nothing. However it is ended, and whatever it was at;
 * looked for among all processes of the system, by the folder that they were started from. The same on Linux and on Windows,
 * where another guard does it; what only one of them can be tried with says so.
 *
 * Behind each test stands what it guards: the review of this block by its number (`codex #8`), or a line of what was
 * to be tested when it was handed over (`handover`).
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { guardsOf, HOUR, isThere, KEY, shares, startedFrom, teamWithKnowledge } from './knowledge-play.mjs'
import { refused, startProgram, teamServer, until } from './team-server.mjs'

const isWindows = process.platform === 'win32'
const CODE = fileURLToPath(new URL('../..', import.meta.url))
const logged = []
const team = teamServer({ log: (line) => logged.push(line) })

/** It starts some that do not end by themselves, one of them in a session of its own and one that holds on to its output, and then does not hear anything any more. */
const STUBBORN = [{ do: 'reads' }, { do: 'starts', count: 2 }, { do: 'starts', away: true }, { do: 'starts', holds: true }, { do: 'hangs' }]
const LINES = ['人 数据库端口被占了', '报错 Error: port 5433 already in use', 'AI 关掉上次的就好了']
const left = async () => (await startedFrom(team.folder)).map(({ line }) => line)
const halt = (on) => on.ask(on.ann, 'POST', '/night/halt')

/** A run in which an agent does not end by itself. */
async function stuck(part = 'read', steps = STUBBORN, more = {}) {
  const on = await teamWithKnowledge(team)
  on.agents.claude.play({ [part]: steps, ...more })
  await on.quietly(on.bob, LINES)
  const id = await on.start()
  await on.agents.claude.reached('hangs')
  await until(async () => (await left()).length >= steps.length, 30_000)
  return { on, id }
}

for (const [part, what] of [['read', 'reads the sessions'], ['put', 'puts the notes together']]) {
  test(`停下 while an agent ${what}: the run is only over once neither the agent nor anything that it has started is there any more`, async () => {
    // Guards: handover, the first of the three; codex #8.
    const { on, id } = await stuck(part)
    await halt(on)
    const { state } = await on.over(id)
    assert.deepEqual([state, await left(), await guardsOf(process.pid)], ['halted', [], []])
  })
}

test('停下 while an agent goes on starting others', async () => {
  // Guards: handover, the first of the three (no two at a time, nothing left).
  const on = await teamWithKnowledge(team)
  on.agents.claude.play({ read: [{ do: 'says', words: '开始' }, { do: 'starts', count: 200, every: 20 }, { do: 'hangs' }] })
  await on.quietly(on.bob, LINES)
  const id = await on.start()
  await until(async () => (await left()).length > 8, 30_000)
  await halt(on)
  assert.deepEqual([(await on.over(id)).state, await left()], ['halted', []])
})

test('停下 before any agent has begun: while its program is asked for its version', async () => {
  // Guards: codex #8 (it could only be stopped once the agents were at work).
  const on = await teamWithKnowledge(team)
  on.agents.claude.play({ versionHangs: true })
  await on.quietly(on.bob, LINES)
  const id = await on.start()
  await on.agents.claude.reached('version')
  const since = Date.now()
  await halt(on)
  const { state } = await on.over(id)
  assert.ok(Date.now() - since < 10_000, 'it did not wait for the program to give up')
  assert.deepEqual([state, await left(), on.agents.claude.starts()], ['halted', [], []])
})

test('an agent that ends as it should, and leaves something behind that holds on to its output: the run comes to its end, and what was left goes', async () => {
  // Guards: handover, the first of the three; a run that waited for hours for an output that nobody closed.
  const on = await teamWithKnowledge(team)
  on.agents.claude.play({ read: [{ do: 'reads' }, { do: 'notes' }, { do: 'starts', count: 2 }, { do: 'starts', holds: true }, { do: 'starts', away: true }] })
  await on.quietly(on.bob, LINES)
  const { state } = await on.over(await on.start(), 60_000)
  assert.deepEqual([state, await left()], ['done', []])
})

test('the team server is stopped in the middle: it goes once nothing is left, what had happened is noted down, and the next one can begin', async () => {
  // Guards: codex #8 (the database was closed before what went on had ended).
  const { on, id } = await stuck()
  logged.length = 0
  await team.end()
  assert.deepEqual(await left(), [])
  assert.deepEqual(logged.filter((line) => /database|SQLITE|没有记下/.test(line)), [])
  await team.start()
  const { last } = (await on.page()).night
  assert.deepEqual([last.id, last.state, last.why], [id, 'failed', '团队服务器停了'])
  on.agents.claude.play()
  assert.equal((await on.night()).state, 'done')
})

test('the team server is stopped while it tries an agent', async () => {
  // Guards: codex #8, #10.
  const on = await teamWithKnowledge(team, { connected: false })
  on.agents.claude.play({ wall: [{ do: 'starts', count: 2 }, { do: 'hangs' }] })
  await on.ask(on.ann, 'POST', '/agent/connect', { kind: 'claude', way: 'key', secret: KEY })
  await on.agents.claude.reached('hangs')
  await team.end()
  assert.deepEqual(await left(), [])
})

test('the team server is killed: its guard ends all of them without it, and then itself; the server that starts next says what became of that run', async () => {
  // Guards: handover, the first of the three (强杀服务器、重启).
  const on = await teamWithKnowledge(team)
  on.agents.claude.play({ read: STUBBORN })
  await shares(on.bob, LINES)
  await team.end()
  // The server that is a program of its own goes by the clock: what was said has to be some time ago.
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  db.prepare('UPDATE sessions SET updated_at = updated_at - ?').run(HOUR)
  db.close()
  const settings = isWindows ? { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP } : {}
  const server = await startProgram(CODE, team.folder, settings)
  on.ann.server = server.address
  await on.start()
  await on.agents.claude.reached('hangs')
  await until(async () => (await left()).length >= STUBBORN.length, 30_000)
  const [guard, ...others] = await guardsOf(server.pid)
  assert.ok(guard && others.length === 0, 'one guard for one run')
  await server.end('SIGKILL')
  await until(async () => (await left()).length === 0, 30_000)
  await until(async () => !await isThere(guard.pid), 15_000)

  const next = await startProgram(CODE, team.folder, settings)
  try {
    on.ann.server = next.address
    const { now, last } = (await on.page()).night
    assert.deepEqual([now, last.state, last.why], [null, 'failed', '团队服务器重启了，没有整理完'])
  } finally {
    await next.end()
  }
})

test('the guard itself is killed: everything stops, with why, and nothing goes on unwatched', async () => {
  // Guards: handover, the first of the three.
  const { on, id } = await stuck()
  const [guard] = await guardsOf(process.pid)
  process.kill(guard.pid, 'SIGKILL')
  const { state, why } = await on.over(id)
  assert.deepEqual([state, why, await left()], ['failed', '守着 AI 进程的小程序中途没了，停下了', []])
})

test('the guard hears nothing any more: the server ends the agents itself', { skip: isWindows && 'Windows has no signal that has a program stand still' }, async () => {
  // Guards: codex #8 (the server left it to a guard that did not answer).
  const { on, id } = await stuck()
  const [guard] = await guardsOf(process.pid)
  process.kill(guard.pid, 'SIGSTOP')
  await halt(on)
  assert.deepEqual([(await on.over(id)).state, await left(), await isThere(guard.pid)], ['halted', [], false])
})

test('there are never two at a time: a second one is refused, and so is another account for the agent, until 停下 has ended the first', async () => {
  // Guards: handover, the first of the three (不能有两个一起跑).
  const { on, id } = await stuck()
  await assert.rejects(on.start(), refused('busy'))
  await assert.rejects(on.connect(), refused('busy'))
  assert.equal(on.agents.claude.starts().length, 1)
  await halt(on)
  await on.over(id)
  assert.deepEqual([on.agents.claude.starts().length, await left()], [1, []])
})
