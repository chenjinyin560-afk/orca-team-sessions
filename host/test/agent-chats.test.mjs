/**
 * What holds for the sessions of all 26 agents, whatever each keeps them in: one that is taken back, a long one, and one that
 * nobody shared beside one that is. Reviews: Gemini, all agents, 2 (what was taken back stayed in the title, the preview and on
 * the server), 4 (a session was emptied when a login or an `.env` changed), 11 (all of an agent's sessions were read for the
 * size of one); Codex, all agents, 5 and 10, and fix, 10 (the title of a
 * chat of Gemini's that was taken back to its beginning).
 */
import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { until } from '../../server/test/team-server.mjs'
import { MARKS } from '../../test/agent-sample.mjs'
import { ALL, EACH } from '../../test/agent-own.mjs'
import { A_LOOK_AROUND, agentComputer, PASSWORD } from './agent-computer.mjs'

const it = await agentComputer()
const begin = (name, more) => ALL[name].begin({ home: it.home, cwd: it.cwd, ...more })
const listed = async () => (await it.ask('sessions.list', { everyAgent: true })).sessions ?? it.ask('sessions.list')

for (const [name, { isNoted = false }] of Object.entries(ALL)) {
  test(`${name}: what was taken back is gone for whoever read it, from the list and from the server${isNoted ? '' : ' (how the agent writes that down is not known: here it is gone from its file)'}`, async () => {
    const session = begin(name)
    session.person('第一问')
    session.agent('第一答')
    const goBack = session.mark()
    session.person('第二问，收回的')
    session.agent('第二答，收回的')
    await it.start()
    const { sharedId } = await it.share(session.id)
    assert.deepEqual(await it.read(sharedId), ['user: 第一问', 'assistant: 第一答', 'user: 第二问，收回的', 'assistant: 第二答，收回的'])
    goBack()
    session.person('换个问法')
    session.agent('换个答法')
    await until(async () => (await it.read(sharedId)).at(-1) === 'assistant: 换个答法', 20_000)
    assert.deepEqual(await it.read(sharedId), ['user: 第一问', 'assistant: 第一答', 'user: 换个问法', 'assistant: 换个答法'])
    assert.equal(it.stored().includes('收回的'), false)
    const [row] = await listed()
    assert.deepEqual([row.title, row.preview.text], ['第一问', '换个答法'])
  })
}

for (const [name, { isNoted = false }] of Object.entries(EACH)) {
  if (!isNoted) continue
  test(`${name}: taken back to its very beginning, it goes by what is said first then`, async () => {
    // The first line of a file of Codex' is read once for good, so this is another one than above.
    const session = begin(name, name === 'codex' ? { id: '01a00000-2222-7222-8333-444444444444' } : {})
    const goBack = session.mark()
    session.person('第一问，收回的')
    session.agent('第一答，收回的')
    goBack()
    session.person('从头问')
    session.agent('从头答')
    await it.start()
    // Of Claude's, only both ends of the file are read for the list of one's own; what others get goes by all of it.
    if (name !== 'claude') assert.equal((await listed())[0].title, '从头问')
    const { sharedId } = await it.share(session.id)
    const { title, preview } = await it.seen(sharedId)
    assert.deepEqual([title, preview.text], ['从头问', '从头答'])
    assert.deepEqual([await it.read(sharedId), it.stored().includes('收回的')], [['user: 从头问', 'assistant: 从头答'], false])
  })
}

/** Long for a test, and short enough that the agents which write all of it anew each time are done in a moment. */
const [TURNS, LONG] = [40, 12_000]
for (const name of Object.keys(EACH)) {
  test(`${name}: a long session arrives whole, each thing once and in its order, and what is said later alone after that`, async () => {
    const session = begin(name)
    const filling = '一句很长的话 and some words. '.repeat(LONG / 25)
    for (let turn = 0; turn < TURNS; turn++) {
      session.person(`第 ${turn} 问`)
      session.agent(`第 ${turn} 答 ${filling}${PASSWORD} 完`)
    }
    await it.start()
    const { sharedId } = await it.share(session.id)
    const said = await it.read(sharedId)
    assert.deepEqual(said.map((one) => one.slice(0, 20).trim()), Array.from({ length: TURNS }, (_, turn) => [`user: 第 ${turn} 问`, `assistant: 第 ${turn} 答 一句很长的话 and`.slice(0, 20).trim()]).flat())
    assert.ok(said.filter((one) => one.startsWith('assistant')).every((one) => one.endsWith('[REDACTED:env:DB_PASSWORD] 完')), 'and no password in any of it')
    it.link.uploads = []
    session.person('最后一问')
    session.agent('最后一答')
    await until(async () => (await it.read(sharedId)).at(-1) === 'assistant: 最后一答', 20_000)
    const brought = it.link.uploads.filter(({ where }) => where.endsWith('/items'))
    assert.ok(brought.every(({ method, body }) => method === 'POST' && body.length < LONG), `only what is new is sent: ${brought.map(({ method, body }) => `${method} ${body.length}`)}`)
  })
}

for (const [name, { isInDatabase = false }] of Object.entries(ALL)) {
  if (!isInDatabase) continue
  test(`${name}: of the sessions in its database only the one that is shared goes to the server, whatever is said in the others`, async () => {
    const [session, other] = [begin(name), begin(name, { id: SECOND[name] })]
    session.person('共享的这个')
    session.agent('好')
    other.person('没共享的那个')
    other.agent('那个的回答')
    await it.start()
    assert.deepEqual((await listed()).map(({ id }) => id).sort(), [session.id, other.id].sort(), 'its owner sees both')
    const { sharedId } = await it.share(session.id)
    other.person('没共享的又说了一句')
    session.person('共享的又说了一句')
    await until(async () => (await it.read(sharedId)).at(-1) === 'user: 共享的又说了一句')
    await sleep(A_LOOK_AROUND)
    assert.deepEqual([it.stored().includes('没共享的'), it.link.uploads.some(({ body }) => body.includes('没共享的'))], [false, false])
  })
}
/** What each calls a second one. */
const SECOND = { opencode: 'ses_shop0009', opencode2: 'ses_shop0008', zcode: 'ses_shop0009', hermes: '20261224_040000_other', devin: 'devin-shop-2', 'cursor, in one of Orca’s chats': 'c1b2c3d4-0000-4000-8000-000000000009' }

// One that is written line by line, one that is packed, one that is written anew each time, and one in a database.
for (const name of ['pi', 'dsh', 'cline', 'opencode', 'claude', 'codex']) {
  test(`${name}: a new password in the .env, and another login, take what was said out of the copy on the server, and never all of it`, async () => {
    const session = begin(name)
    ALL[name].signIn({ home: it.home })
    session.person('第一问')
    session.agent('先前就说过 later-secret-77 这几个字')
    await it.start()
    const { sharedId } = await it.share(session.id)
    const counts = new Set()
    const watching = setInterval(() => void it.read(sharedId).then((all) => counts.add(all.length), () => counts.add('gone')), 100)
    try {
      appendFileSync(path.join(it.cwd, '.env'), 'OTHER_PASSWORD=later-secret-77\n')
      await until(async () => !(await it.read(sharedId)).join().includes('later-secret-77'), 20_000)
      ALL[name].signIn({ home: it.home })
      await sleep(2_500)
      session.person('再问一句')
      await until(async () => (await it.read(sharedId)).length === 3)
    } finally {
      clearInterval(watching)
    }
    assert.deepEqual([...counts].filter((count) => count !== 2 && count !== 3), [], 'at no moment was it empty for whoever read along')
    assert.equal(it.stored().includes('later-secret-77'), false)
  })
}

test('nothing that an agent notes for itself is in what others get, of none of the 26', async () => {
  for (const name of Object.keys(EACH)) {
    const session = begin(name)
    const { secret, whose } = EACH[name].signIn({ home: it.home })
    session.person('看一下日志')
    session.thinks('NEVER-thinking')
    session.step('Shell', { command: 'cat log' }, `打印出来的 ${secret}`)
    session.agent(`看到了 ${secret}`)
    await it.start()
    const { sharedId } = await it.share(session.id)
    assert.ok((await it.read(sharedId)).length >= 2, name)
    assert.deepEqual([[...new Set(it.stored().match(MARKS))], [secret, ...whose].filter((one) => it.stored().includes(one))], [[], []], name)
  }
})
