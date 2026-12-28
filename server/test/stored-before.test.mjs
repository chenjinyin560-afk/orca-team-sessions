/**
 * What older servers had stored of sessions that nobody shares: whoever runs the server lists it, and names those that are to
 * go. Nothing goes by itself, as it can be all that is left of a session. The command is run as it is typed, beside the server.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { removeMember } from './removing.mjs'
import { teamServer, until } from './team-server.mjs'

const logged = []
const team = teamServer({ log: (line) => logged.push(line) }, { started: false })
const COMMAND = fileURLToPath(new URL('../clear-stored.mjs', import.meta.url))
const NO_FILE = { error: { code: 'failed', message: '没有找到这个会话的文件' } }
const FILE = 'team-sessions.db'
const UNKNOWN = '不知道（那台电脑没有连着，或者没有答上来）'

/** @returns {Promise<{ said: string, isDone: boolean }>} */
const command = (...words) => new Promise((resolve) => execFile(process.execPath, [COMMAND, ...words], { env: { PATH: process.env.PATH, DATA: team.folder } }, (error, out, err) => resolve({ said: out + err, isDone: !error })))
function rows(sql, file = FILE) {
  const data = new DatabaseSync(path.join(team.folder, file), { readOnly: true })
  try {
    return data.prepare(sql).all().map((row) => ({ ...row }))
  } finally {
    data.close()
  }
}
const ids = (file) => rows('SELECT id FROM sessions', file).map(({ id }) => id).toSorted()
const HALF = 'team-sessions.half-a-copy'
/** All that a copy leaves there, whole or not. */
const backups = () => readdirSync(team.folder).filter((name) => name.includes('before-clearing') || name.startsWith(HALF))
const numberOf = (id) => id.slice(0, 8)

async function shares(person, hostId, sourceId, access = { visibility: 'team', role: 'view' }) {
  const { id } = await person.call('POST', '/api/sessions', { hostId, sourceId, title: `斑马 ${sourceId}`, project: 'web', branch: 'main', commit: 'abcdef0', remote: '', version: '1', shared: true, access })
  await person.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [{ id: `${sourceId}-1`, kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text: '长颈鹿说了一句话' }] }], currentFrom: 0 })
  return id
}
/** The computer of this person is connected, and has the files of these sessions; or it says to each question that it did not answer in time. It takes a moment each time. */
async function connects(person, hostId, there, isSilent = false) {
  const its = { asked: 0, atOnce: 0, most: 0 }
  await new Promise((resolve) => void person.listen(`/api/hosts/${hostId}/events`, async ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type !== 'call') return
    its.asked += 1
    its.most = Math.max(its.most, its.atOnce += 1)
    await sleep(50)
    its.atOnce -= 1
    const answer = isSilent ? { error: { code: 'timeout', message: '那台电脑没有及时回应' } } : data.method === 'session.state' && !there.includes(data.params.sessionId) ? NO_FILE : { value: { state: 'closed' } }
    await person.call('POST', `/api/calls/${data.callId}`, answer).catch(() => {})
  }, AbortSignal.timeout(60_000)).catch(() => {}))
  return its
}

/** 小李 has what an older server stored of each kind, and one that is shared; the computer of 安, who has one as well, is not connected; 小周 was removed 40 days ago, and two of his stayed. */
async function fromBefore({ isSilent } = {}) {
  await team.start()
  logged.length = 0
  const an = await team.join('安', 'setup')
  const [li, wang] = [await team.join('小李', (await an.call('POST', '/api/invites')).code), await team.join('小王', (await an.call('POST', '/api/invites')).code)]
  const hostOf = async (person) => (await person.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  const [ans, lis] = [await hostOf(an), await hostOf(li)]
  const its = { shared: await shares(li, lis, 'shared') }
  for (const name of ['never', 'opened', 'stopped', 'brought', 'unsure']) its[name] = await shares(li, lis, name)
  its.left = await shares(li, lis, 'left', { visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role: 'view' }] })
  its.away = await shares(an, ans, 'away')
  const zhou = await team.join('小周', (await an.call('POST', '/api/invites')).code)
  const zhous = await hostOf(zhou)
  Object.assign(its, { behind: await shares(zhou, zhous, 'behind'), closed: await shares(zhou, zhous, 'closed') })
  await removeMember(an, wang.user.id)
  await team.end()
  const data = new DatabaseSync(path.join(team.folder, FILE))
  for (const [sql, id] of [
    [`UPDATE users SET left_at = ${Date.now() - 40 * 86_400_000 - 60_000} WHERE id = ?`, zhou.user.id], [`UPDATE sessions SET visibility = 'private' WHERE id = ?`, its.closed],
    [`UPDATE sessions SET visibility = 'private', decided_at = NULL WHERE id = ?`, its.never], ['UPDATE sessions SET decided_at = NULL WHERE id = ?', its.opened], ['UPDATE sessions SET decided_at = NULL WHERE id = ?', its.away],
    [`UPDATE sessions SET visibility = 'private' WHERE id = ?`, its.stopped], [`UPDATE sessions SET visibility = 'people' WHERE id = ?`, its.brought], [`DELETE FROM deeds WHERE kind = 'share' AND session_id = ?`, its.brought],
    [`UPDATE sessions SET visibility = 'people', created_at = 1 WHERE id = ?`, its.unsure], [`DELETE FROM deeds WHERE kind = 'share' AND session_id = ?`, its.unsure]
  ]) data.prepare(sql).run(id)
  data.close()
  await team.start()
  const computer = await connects(li, lis, ['shared', 'never', 'stopped'], isSilent)
  return { an, li, its, computer }
}

test('each is listed by a number, with whose it is, of which kind, and whether the file is there; no title is shown, and nothing is changed by that (item 7)', async () => {
  const { its, computer } = await fromBefore()
  const before = ids()
  const { said, isDone } = await command()
  const line = (name, words) => `  ${numberOf(its[name])}  ${words}`
  const lines = said.trimEnd().split('\n')
  assert.deepEqual([isDone, lines[0], lines.filter((one) => one.startsWith('  ') && !one.includes('小周')).toSorted()], [true, '能删的 7 个：', [
    line('away', `安  本人没点过共享  原文件：${UNKNOWN}`),
    line('never', '小李  本人没点过共享  原文件：在'), line('opened', '小李  本人没点过共享  原文件：找不到'), line('brought', '小李  本人没点过共享  原文件：找不到'), line('stopped', '小李  本人点过停止共享  原文件：在'),
    line('left', '小李  本人共享过，收到的人都离开了  原文件：找不到'), line('unsure', '小李  分不清本人有没有共享过  原文件：找不到')
  ].toSorted()])
  assert.deepEqual(['behind', 'closed'].map((name) => lines.includes(line(name, `小周  离开了 40 天，${name === 'behind' ? '同事还能看' : '没有人看得到'}  原文件：${UNKNOWN}`))), [true, true])
  assert.ok(lines.includes('留着不删的 2 个：') && !said.includes(numberOf(its.shared)), said)
  assert.doesNotMatch(`${said}${logged.join('\n')}`, /斑马|长颈鹿/)
  assert.deepEqual([ids(), backups()], [before, []])
  assert.deepEqual([computer.asked, computer.most], [6, 1], 'for each, a computer goes through all its files: it is asked one by one')
})

// Found by review of 12-25: the window counted what somebody shares, and all that was stored of theirs was deleted, also what they had never shared, of which that can be the only copy.
test('86 and 7 号：of somebody who is removed goes what the window counts, all that they share and nothing else; what a server from before had stored by itself stays, nobody can open it, and only here it is listed', async () => {
  await team.start()
  const an = await team.join('安', 'setup')
  const wang = await team.join('小王', (await an.call('POST', '/api/invites')).code)
  const { id: hostId } = await wang.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const li = await team.join('小李', (await an.call('POST', '/api/invites')).code)
  const shared = [await shares(wang, hostId, 'one'), await shares(wang, hostId, 'two', { visibility: 'people', role: 'view', grants: [{ userId: li.user.id, role: 'edit' }] })]
  const stored = await shares(wang, hostId, 'three')
  await team.end()
  const data = new DatabaseSync(path.join(team.folder, FILE))
  data.prepare('UPDATE sessions SET decided_at = NULL WHERE id = ?').run(stored) // as a server until 0.2.0-beta.5 stored one of a repository that an administrator had chosen
  data.close()
  await team.start()
  const window = await an.call('GET', `/api/users/${wang.user.id}/leaving`)
  assert.equal(window.sessions, 2)
  assert.deepEqual(ids(), [...shared, stored].toSorted())

  await an.call('POST', `/api/users/${wang.user.id}/remove`, { goes: window })
  assert.deepEqual(ids(), [stored], 'as many as the window said, and those')
  assert.ok((await an.call('GET', '/api/log')).some(({ text }) => text === '移除了 小王，他共享的 2 个会话一起删掉了'))
  for (const person of [an, li]) {
    for (const what of ['', '/items']) await assert.rejects(person.call('GET', `/api/sessions/${stored}${what}`), ({ code }) => code === 'not_found')
    assert.deepEqual([await person.call('GET', '/api/sessions'), await person.call('GET', `/api/sessions?search=${encodeURIComponent('长颈鹿')}`)], [[], []])
  }
  const { said } = await command()
  assert.deepEqual(said.split('\n').filter((line) => line.startsWith('  ')), [`  ${numberOf(stored)}  小王  离开了 0 天，没有人看得到  原文件：${UNKNOWN}`])
  assert.deepEqual((await command('delete', numberOf(stored), '--maybe-only-copy')).isDone, true)
  assert.deepEqual(ids(), [])
})

test('a computer that does not answer is not asked for each of them, and nobody says of a file there that it is gone', async () => {
  const { computer } = await fromBefore({ isSilent: true })
  const { said } = await command()
  assert.deepEqual([computer.asked, said.match(/原文件：在|原文件：找不到/g), said.split(`原文件：${UNKNOWN}`).length - 1], [1, null, 9], said)
})

test('only those that are named are deleted, all data is copied before, and one number that does not fit stops all of it (item 7)', async () => {
  const { li, its } = await fromBefore()
  const before = ids()
  const [never, stopped, opened, away, left] = [its.never, its.stopped, its.opened, its.away, its.left].map(numberOf)
  const refuses = async (words, why) => {
    const { said, isDone } = await command('delete', ...words)
    assert.deepEqual([isDone, why.test(said), ids(), backups()], [false, true, before, []], `${words}: ${said}`)
  }
  await refuses([never, '00000000'], /对不上能删的编号：00000000。一个都没有删/)
  await refuses([never, left], new RegExp(`对不上能删的编号：${left}。一个都没有删`))
  await refuses([never, numberOf(its.shared)], /对不上能删的编号/)
  for (const one of [opened, away, numberOf(its.behind)]) await refuses([never, one], new RegExp(`^${one} 的原文件找不到，或者不知道在不在，服务器上这份可能是唯一的一份。真要删，最后加上 --maybe-only-copy。一个都没有删`))
  for (const words of [['all'], ['5'], []]) await refuses(words, /^用法：/)

  if (process.platform !== 'win32') {
    chmodSync(team.folder, 0o500) // no new file can be made there
    await refuses([never], /备份没有存成：.*permission denied.*。一个都没有删/)
    chmodSync(team.folder, 0o700)
  }

  // He shares it after all while somebody still looks at the list.
  await li.call('PATCH', `/api/sessions/${its.stopped}`, { visibility: 'team', role: 'view' })
  await refuses([never, stopped], new RegExp(`对不上能删的编号：${stopped}。一个都没有删`))

  const { said, isDone } = await command('delete', never)
  assert.ok(isDone && said.startsWith(`删掉了 1 个：${never}\n`) && /要找回来只能从那里取/.test(said), said)
  assert.deepEqual([ids(), backups().length, ids(backups()[0])], [before.filter((id) => id !== its.never), 1, before])
  if (process.platform !== 'win32') assert.equal(statSync(path.join(team.folder, backups()[0])).mode & 0o077, 0, 'nobody else reads the copy')
  assert.ok((await command('delete', opened, away, numberOf(its.behind), '--maybe-only-copy')).isDone)
  assert.deepEqual(ids(), before.filter((id) => ![its.never, its.opened, its.away, its.behind].includes(id)))
  assert.doesNotMatch(logged.join('\n'), /斑马|长颈鹿/)
})

/** Enough that a copy of it takes a moment. @returns {() => boolean} whether one is being made */
function withMuchData(id) {
  const text = '。'.repeat(40_000) // no word that the search would take in
  team.store.replaceItems(id, Array.from({ length: 2_000 }, (_, nth) => ({ id: `much-${nth}`, kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text }] })), 0)
  return () => readdirSync(team.folder).includes(HALF)
}

test('while all data is copied the server answers, and what its owner does with one of them then counts: nothing is deleted, and the copy goes; and nobody else has it make another one', async () => {
  const { li, its } = await fromBefore()
  const isCopied = withMuchData(its.shared)
  const before = ids()
  const both = [1, 2].map(() => command('delete', numberOf(its.never), numberOf(its.stopped)))
  await until(isCopied)
  await li.call('PATCH', `/api/sessions/${its.stopped}`, { visibility: 'team', role: 'view' })
  assert.ok(isCopied(), 'it was answered before the copy was there')
  const said = (await Promise.all(both)).map((one) => one.said.replace(/^在做，先等一会儿：.*\n/, '')).toSorted() // which it says beforehand where that takes long
  assert.deepEqual(said, ['别处也在删，正在存备份。等它做完再列一次。一个都没有删\n', `${numberOf(its.stopped)} 刚刚变了。一个都没有删\n`].toSorted(), 'one copy at a time')
  assert.deepEqual([ids(), backups()], [before, []])
})

test('the server is stopped while all data is copied: nothing is deleted, half a copy does not stay, also where the power failed, and the next start does not go on with it', async () => {
  const { its } = await fromBefore()
  const isCopied = withMuchData(its.shared)
  const before = ids()
  const asked = command('delete', numberOf(its.never))
  await until(isCopied)
  await team.end()
  const { said, isDone } = await asked
  assert.deepEqual([isDone, /不知道删了没有：没有等到服务器的回话。再列一次看看/.test(said)], [false, true], said)
  assert.deepEqual(backups(), [])
  writeFileSync(path.join(team.folder, HALF), 'half')
  await team.start()
  await sleep(2_000)
  assert.deepEqual([ids(), backups()], [before, []])
})

test('somebody goes back to the copy that was made before: all are there again, and none goes by itself', async () => {
  const { its } = await fromBefore()
  const before = ids()
  await command('delete', numberOf(its.never), numberOf(its.stopped))
  assert.equal(ids().length, before.length - 2)
  await team.end()
  for (const end of ['-wal', '-shm']) rmSync(path.join(team.folder, FILE + end), { force: true })
  copyFileSync(path.join(team.folder, backups()[0]), path.join(team.folder, FILE))
  await team.start()
  await sleep(4_000)
  assert.deepEqual([ids(), backups().length], [before, 1])
  assert.match((await command()).said, /^能删的 7 个/)
})

test('without a running server nothing is done, and nothing of it is done later; and nobody else can have the server do it', async () => {
  const { an, its } = await fromBefore()
  const [before, key] = [ids(), path.join(team.folder, 'clear-stored.key')]
  assert.ok(existsSync(key))
  for (const guess of [undefined, '', 'x']) await assert.rejects(an.call('POST', '/api/stored/delete', { numbers: [numberOf(its.never)], maybeOnlyCopy: true, key: guess }), { code: 'forbidden' })
  await assert.rejects(team.guest().call('POST', '/api/stored', {}), { code: 'forbidden' })
  const said = readFileSync(key)
  await team.end()
  assert.equal(existsSync(key), false)
  assert.match((await command('delete', numberOf(its.never))).said, /^先打开服务器/)
  writeFileSync(key, said) // the server was killed, and could not take it away
  assert.match((await command('delete', numberOf(its.never))).said, /^先打开服务器/)
  await team.start()
  await sleep(3_000)
  assert.deepEqual([ids(), backups()], [before, []])
})

test('where there is nothing of that kind, it says so', async () => {
  await team.start()
  await team.join('安', 'setup')
  assert.deepEqual(await command(), { said: '没有以前留下的会话。\n', isDone: true })
})
