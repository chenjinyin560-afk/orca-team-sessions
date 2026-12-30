/**
 * `team know`: what an agent looks for stays on its computer, whoever may read its session, and with Orca open or closed; and the copy
 * that it is looked for in belongs to whoever is signed in here, and to nobody after them.
 *
 * Behind each test stands what it guards: the review of 知识 by its number (`codex #4`; `last #2` for the last one), or a line
 * of what was to be tested when it was handed over (`handover`).
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

// The folders of these programs are named when they are read: so they are read once this is another home than that of whoever runs the test.
const home = mkdtempSync(path.join(tmpdir(), 'team-know-'))
const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }
process.env.HOME = process.env.USERPROFILE = home
const { runTeam } = await import('../cli/index.mjs')
const { knowledge } = await import('../knowledge/index.mjs')
const { beginCopy, clearCopy, copyHere, FOLDER, forgetCopy, keepCopy, takeCopy } = await import('../knowledge/place.mjs')

const TEAM = fileURLToPath(new URL('../cli/team.mjs', import.meta.url))
const [A, B] = [{ server: 'http://a.example.com', token: 'login-a' }, { server: 'http://b.example.com', token: 'login-b' }]
const ENTRY = { id: 17, kind: '坑和解法', when: '看到 port 5433 already in use', do: 'make db-stop，再跑一遍', good: '同一条命令不再报这个错', repository: '', signs: ['port 5433 already in use'], said: [], note: '' }
const handedTo = (owner, ...entries) => ({ at: Date.now(), owner, entries })
/** What only a session has said, and nobody is to hear. */
const SECRET = '青松商行的 port 5433 already in use，机器在三号机房'

beforeEach(() => mkdirSync(FOLDER, { recursive: true }))
afterEach(() => {
  forgetCopy()
  rmSync(path.join(home, '.orca-team-sessions'), { recursive: true, force: true })
})
after(() => {
  for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value
  rmSync(home, { recursive: true, force: true })
})

/** An agent types this, with its person's Orca open; what that is asked for is noted down. @param {{ session?: object | null, answers?: Record<string, unknown> }} [how] */
async function typed(words, { session = null, answers = {}, from = { sessions: [] }, heard = [] } = {}) {
  const asked = []
  const send = async ({ name, input, from: said }) => {
    heard.push(said)
    if (name === 'cli.here') return { ok: true, value: { me: { id: 'u', name: '安' }, who: '安的 Claude', session, defect: null, isOrcaThere: true, can: [], news: [] } }
    asked.push({ name, input })
    return name in answers ? { ok: true, value: answers[name] } : { ok: false, kind: 'refused', text: `${name} 没有答案` }
  }
  const { text, code } = await runTeam({ words, cwd: home, from }, { send, place: 'local', log: () => {} })
  return { text, code, asked }
}
/** The same typed on this computer with no Orca open: the program that agents start. */
const typedAlone = (...words) => new Promise((resolve) => execFile(process.execPath, [TEAM, ...words], { cwd: home, env: { HOME: home, USERPROFILE: home, PATH: process.env.PATH, ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) } }, (error, stdout) => resolve({ text: stdout, code: error?.code ?? 0 })))
const asSession = (visibility) => ({ agent: { kind: 'claude', name: 'Claude' }, id: 's', sourceId: `source-${visibility}`, hostId: 'h', chat: null })

// ----- what is looked for -----

for (const visibility of ['team', 'private']) {
  test(`an agent in a session that is ${visibility === 'team' ? 'open to the whole team' : 'nobody else’s'} looks an error up: only the numbers of what was found leave the computer`, async () => {
    // Guards: codex #4, last #2 (查的字一律在本机副本里找).
    beginCopy(A)
    keepCopy(A, handedTo('ann', ENTRY))
    const { text, asked } = await typed(['know', 'find', SECRET], { session: asSession(visibility), answers: { 'knowledge.fetch': { found: [{ ...ENTRY, do: '服务器上现在写的' }] } } })
    assert.deepEqual(asked, [{ name: 'knowledge.fetch', input: { ids: [17] } }], 'and not from which session, or by whom')
    assert.ok(text.includes('服务器上现在写的'), 'what it says is what holds now, and not what the copy says')
  })
}

test('it goes by the team server from another computer: that hears not even which session asks, however it is typed', async () => {
  // Guards: the review of 知识 on 2026-12-25, #1.
  keepCopy(A, handedTo('ann', ENTRY))
  const from = { sessions: [{ agent: 'claude', id: '11111111-2222-4333-8444-555555555555' }], chat: 'chat-1', terminal: 't1', workspaceId: 'w1' }
  for (const words of [['know', 'find', SECRET], ['KB', 'show', '17'], ['--json', '知识', 'list']]) {
    const heard = []
    await typed(words, { from, heard, answers: { 'knowledge.fetch': { found: [ENTRY] }, 'knowledge.show': { found: [ENTRY] } } })
    assert.ok(heard.length > 0 && heard.every((one) => JSON.stringify(one) === '{"sessions":[]}'), words.join(' '))
  }
  const heard = []
  await typed(['draft'], { from, heard })
  assert.deepEqual(heard[0], from, 'whose draft it is, their Orca has to know')
})

test('nothing is found: what was looked for does not leave this computer then, either', async () => {
  // Guards: codex #4.
  beginCopy(A)
  keepCopy(A, handedTo('ann', ENTRY))
  const { text, asked } = await typed(['know', 'find', '完全不相干的 kubernetes evicted'], { answers: { 'knowledge.fetch': { found: [] } } })
  assert.deepEqual(asked.map(({ input }) => input), [{ ids: [] }])
  assert.match(text, /没有找到/)
})

test('there is no copy yet: the Orca is asked for one, and only when there is none after that, the agent hears that', async () => {
  // Guards: last #2 (副本还没有时才说“还没取到”).
  const { text, asked } = await typed(['know', 'find', SECRET])
  assert.deepEqual(asked, [{ name: 'knowledge.takeCopy', input: {} }])
  assert.match(text, /还没有取到这台电脑上/)
})

test('Orca is closed: what was kept is looked through, and the answer has the day that it is from', async () => {
  // Guards: handover (Orca 开着和关着各一次，关着时写明日期).
  beginCopy(A)
  const at = new Date(2026, 11, 3, 12).getTime()
  keepCopy(A, { ...handedTo('ann', ENTRY), at })
  const found = await typedAlone('know', 'find', 'Error: port 5433 already in use')
  assert.equal(found.code, 0, found.text)
  assert.ok(found.text.includes(ENTRY.do) && found.text.includes('2026/12/3') && found.text.includes('连不上团队服务器'), found.text)
  assert.ok((await typedAlone('know', 'show', '17')).text.includes(ENTRY.good))
})

// ----- whose copy it is -----

test('somebody signs out while the server cannot be reached: the copy is gone at once, also for whoever asks without Orca, and what the server still answers is not written down', async () => {
  // Guards: codex #6 (退出旧团队后离线命令仍能读).
  beginCopy(A)
  keepCopy(A, handedTo('ann', ENTRY))
  forgetCopy()
  assert.equal(copyHere(), null)
  assert.deepEqual(readdirSync(FOLDER), [])
  keepCopy(A, handedTo('ann', ENTRY))
  assert.deepEqual([copyHere(), readdirSync(FOLDER)], [null, []])
  assert.match((await typedAlone('know', 'list')).text, /还没有取到这台电脑上/)
})

test('another team, another member: nobody gets what the one before had, also when their first answer has not come yet', async () => {
  // Guards: codex #6 (换团队后读到旧团队的).
  beginCopy(A)
  keepCopy(A, handedTo('ann', ENTRY))
  beginCopy(B)
  assert.equal(copyHere(), null)
  assert.match((await typedAlone('know', 'list')).text, /还没有取到这台电脑上/)
  keepCopy(B, handedTo('ann', { ...ENTRY, id: 3, when: '乙队的' }))
  assert.deepEqual(copyHere().entries.map(({ id }) => id), [3])
  // The server has something to say to the login of before, which came too late.
  forgetCopy(A)
  assert.deepEqual(copyHere().entries.map(({ id }) => id), [3])
  const other = { ...B, token: 'login-of-somebody-else' }
  beginCopy(other)
  assert.equal(copyHere(), null, 'the same server, and another login')
})

test('the same login after Orca was closed: its copy is there before the server has answered', async () => {
  // Guards: codex #6, for what must go on working.
  beginCopy(A)
  keepCopy(A, handedTo('ann', ENTRY))
  beginCopy(A)
  assert.equal(copyHere().entries.length, 1)
})

test('nobody has renewed it for two weeks, as on a computer of somebody who was put out of the team while it was off: it does not count', async () => {
  // Guards: codex #6 (离线时收不到被踢出的通知).
  beginCopy(A)
  keepCopy(A, handedTo('ann', ENTRY))
  const [file] = readdirSync(FOLDER).filter((name) => name.startsWith('list-'))
  const longAgo = Date.now() / 1_000 - 15 * 86_400
  utimesSync(path.join(FOLDER, file), longAgo, longAgo)
  assert.equal(copyHere(), null)
})

/** The part of the program on a computer that looks after the copy, with a server that answers this. */
function looksAfter(link, answer) {
  const stop = new AbortController()
  const begun = knowledge.create({ link: { ...link, call: async () => answer() }, log: () => {} })
  const ended = begun.run(stop.signal)
  return { begun, end: async () => { stop.abort(); await ended } }
}
const refusal = (code) => Object.assign(new Error(code), { code })
const until = async (check) => {
  for (const end = Date.now() + 20_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) if (check()) return
  throw new Error(`Did not happen: ${check}`)
}

test('the block is turned off and on again: the copy goes, and comes back without the program being started anew', async () => {
  // Guards: last #8 (重新打开后一直提示没有副本).
  let answer = () => handedTo('ann', ENTRY)
  const { begun, end } = looksAfter(A, () => answer())
  await until(() => copyHere()?.entries.length === 1)
  answer = () => { throw refusal('no_route') }
  begun.hear('knowledge.changed')
  await until(() => copyHere() === null)
  answer = () => handedTo('ann', ENTRY, { ...ENTRY, id: 18 })
  begun.hear('knowledge.changed')
  await until(() => copyHere()?.entries.length === 2)
  await end()
})

test('the login has ended: the copy goes for good, and an answer that comes afterwards is not kept', async () => {
  // Guards: last #8, codex #6.
  let answer = () => handedTo('ann', ENTRY)
  const { begun, end } = looksAfter(A, () => answer())
  await until(() => copyHere()?.entries.length === 1)
  answer = () => { throw refusal('signed_out') }
  begun.hear('knowledge.changed')
  await until(() => copyHere() === null)
  answer = () => handedTo('ann', ENTRY)
  begun.hear('knowledge.changed')
  await new Promise((resolve) => setTimeout(resolve, 6_500)) // it asks again after five seconds
  assert.equal(copyHere(), null)
  await end()
})

test('somebody who has nothing looked after on this computer gets a copy when they need one; and not one that they would keep after they have left', () => {
  // Guards: last #2, codex #6.
  takeCopy(A, handedTo('ann', ENTRY))
  assert.equal(copyHere().entries.length, 1)
  forgetCopy()
  assert.equal(copyHere(), null)
  takeCopy(B, handedTo('bob', ENTRY))
  assert.equal(copyHere().entries.length, 1)
  clearCopy(A)
  assert.equal(copyHere().entries.length, 1, 'that was about another login')
})
