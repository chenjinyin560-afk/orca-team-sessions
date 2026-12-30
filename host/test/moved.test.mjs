/** A session whose folder is gone goes on in another one, and is the same session for everybody who has something to do with it. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { codexWriter, THREAD } from '../../test/codex-sessions.mjs'
import { newestFiles } from '../files.mjs'
import { describeSession, findSession, followSession } from '../sessions.mjs'
import { MOVED, movedWords } from '../moved.mjs'
import { A_LOOK_AROUND, ann, bob, compact, cwd, fileOf, home, host, notesFile, restartHost, say, sayResult, seenBy, SESSION, share, texts, until, watchUploads } from './library-scene.mjs'

const git = (...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args])
/** A workspace of the repository, as Orca makes one for each thing to do. */
function workspace() {
  const folder = path.join(home, 'workspaces', 'login-fix')
  git('commit', '--quiet', '--allow-empty', '-m', 'first')
  git('worktree', 'add', '--quiet', folder, '-b', 'login-fix')
  return folder
}
const deleted = (folder) => git('worktree', 'remove', '--force', folder)
/** Everything that ann ever said is said there. */
const inFolder = (folder) => { const text = readFileSync(fileOf(), 'utf8'); writeFileSync(fileOf(), text.replaceAll(JSON.stringify(cwd), JSON.stringify(folder))) }
const linesOf = (file) => readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
const fileFor = async (id) => (await newestFiles([path.join(home, '.claude')])).find((one) => one.id === id)?.file

// Against: a workspace is deleted once something is done, and its session could go on nowhere, neither for its owner nor for those it is shared with.
test('9 号：a shared session whose workspace was deleted goes on in the repository’s own folder: it is the same one for others, all is in it, and what is said next comes to them', async () => {
  git('remote', 'remove', 'origin') // the project of a repository like this is called by its folder
  const folder = workspace()
  inFolder(folder)
  say('看这里', SESSION, { cwd: path.join(folder, 'src') })
  const { sharedId } = await share()
  const [{ project: was }] = await seenBy(bob)
  const before = readFileSync(fileOf(), 'utf8')
  deleted(folder)
  assert.equal(await host.placeLike(SESSION, [home, path.join(home, 'gone'), cwd]), cwd)
  const uploads = watchUploads()
  const { goesOnIn: now } = await host.moveTo(SESSION, cwd, 'web · main')
  assert.notEqual(now, SESSION)
  assert.equal((await ann.call('GET', `/api/sessions/${sharedId}`)).sourceId, now, 'the server knows it as soon as that is done: the words that it was moved for go there')
  assert.deepEqual([(await seenBy(bob)).map(({ id }) => id), await texts(bob, sharedId)], [[sharedId], '一,看这里'])
  assert.deepEqual([was, (await seenBy(bob))[0].project], ['login-fix', path.basename(cwd)], 'and not by the folder that is gone')
  assert.equal(readFileSync(fileOf(), 'utf8'), before, 'its file from before stays')

  const file = await fileFor(now)
  const records = linesOf(file)
  assert.deepEqual([records[0].cwd, records[1].cwd, records.every(({ sessionId }) => sessionId === now)], [cwd, path.join(cwd, 'src'), true])
  assert.equal(path.basename(path.dirname(file)), cwd.replace(/[^a-zA-Z0-9]/g, '-'), 'where Claude, and Orca, look for those of that folder')
  const note = records.at(-1)
  assert.deepEqual([note.isMeta, note.parentUuid, note.type], [true, '看这里', 'user'])
  assert.ok(note.message.content.includes(folder) && note.message.content.includes(cwd))

  appendFileSync(file, `${JSON.stringify({ ...records[0], uuid: '接着做', parentUuid: note.uuid, timestamp: new Date().toISOString(), message: { role: 'user', content: '接着做' } })}\n`)
  await until(async () => await texts(bob, sharedId) === '一,看这里,接着做')
  assert.equal((await seenBy(bob)).length, 1)
  assert.ok(uploads.length > 0)
  const session = await findSession(now)
  assert.deepEqual([session.cwd, host.nowCalled(SESSION), host.nowCalled(now)], [cwd, now, now])
})

test('one whose folder is there goes on under another name in that very folder: all is in it, it is the same one for others, and nothing is said of a place', async () => {
  say('二', SESSION, { cwd: path.join(cwd, 'src') })
  const { sharedId } = await share()
  const before = readFileSync(fileOf(), 'utf8')
  const { goesOnIn: now, said } = await host.moveTo(SESSION, null, 'web · main')
  assert.deepEqual([said, (await ann.call('GET', `/api/sessions/${sharedId}`)).sourceId, await texts(bob, sharedId)], ['', now, '一,二'])
  const file = await fileFor(now)
  assert.deepEqual([linesOf(file).map((one) => one.cwd), readFileSync(file, 'utf8')], [[cwd, path.join(cwd, 'src')], before.replaceAll(SESSION, now)])
})

/** What stands between what was said, in the order in which everybody reads it. */
const readBy = async (person, id) => (await person.call('GET', `/api/sessions/${id}/items`)).map(({ blocks, moved }) => (moved ? movedWords(moved) : blocks[0].text))

// Against: a colleague said something, and the session went on in the main folder, where its owner had changes that were not committed: nobody was told, and he took it to be in its own workspace still.
test('that it goes on in another workspace stands in the conversation once, between what was said there and here, for its owner as for a colleague; also once it was moved again', async () => {
  git('remote', 'remove', 'origin')
  const folder = workspace()
  inFolder(folder)
  const { sharedId } = await share()
  deleted(folder)
  const first = '工作空间 login-fix 不在了，现在在 web · main 里接着做'
  const { goesOnIn, said } = await host.moveTo(SESSION, cwd, 'web · main')
  assert.equal(said, first, 'and whoever pressed is told by the same words')
  await until(async () => (await readBy(bob, sharedId)).length === 2)
  const file = await fileFor(goesOnIn)
  const [begun, note] = [linesOf(file)[0], linesOf(file).at(-1)]
  appendFileSync(file, `${JSON.stringify({ ...begun, uuid: '接着做', parentUuid: note.uuid, timestamp: new Date().toISOString(), message: { role: 'user', content: '接着做' } })}\n`)
  await until(async () => (await readBy(bob, sharedId)).length === 3)
  assert.deepEqual([await readBy(bob, sharedId), await readBy(ann, sharedId)], Array(2).fill(['一', first, '接着做']))
  assert.ok(note.isMeta && !JSON.stringify(note.message).includes(first), 'nobody said it to the agent')

  await host.moveTo(goesOnIn, home, 'pay')
  const then = ['一', first, '接着做', `工作空间 ${path.basename(cwd)} 不在了，现在在 pay 里接着做`]
  await until(async () => (await readBy(bob, sharedId)).length === then.length)
  assert.deepEqual(await readBy(bob, sharedId), then)
})

test('what was said before a compaction goes along whole', async () => {
  sayResult('长'.repeat(5_000))
  compact()
  say('接着问')
  const { goesOnIn: now } = await host.moveTo(SESSION, cwd, 'web · main')
  const records = linesOf(await fileFor(now))
  assert.deepEqual(records.map(({ uuid }) => uuid).slice(0, -1), linesOf(fileOf()).map(({ uuid }) => uuid))
  assert.equal(records.find(({ uuid }) => uuid === '结果').message.content[0].content.length, 5_000)
})

test('one that nobody shared is moved without the server hearing of it; its owner’s list shows which one it was, also after the next start', async () => {
  const { goesOnIn: now } = await host.moveTo(SESSION, cwd, 'web · main')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await ann.call('GET', '/api/sessions'), [])
  const listed = async () => (await host.answerHere('sessions.list', { everyAgent: true })).sessions.find(({ id }) => id === now)
  assert.deepEqual((await listed()).was, [SESSION])
  assert.deepEqual(JSON.parse(readFileSync(notesFile(), 'utf8')).goesOnIn, { [SESSION]: now })
  await share(undefined, now)
  const { goesOnIn: twice } = await host.moveTo(now, cwd, 'web · main')
  const rows = (await host.answerHere('sessions.list', { everyAgent: true })).sessions
  assert.deepEqual([host.nowCalled(SESSION), rows.map(({ id, was = [] }) => [id, was]).filter(([, was]) => was.length > 0)], [twice, [[twice, [SESSION, now]]]])
})

test('the place is known also where the repository has no address, and after a new start: its folders were seen while they were there', async () => {
  git('remote', 'remove', 'origin')
  const folder = workspace()
  inFolder(folder)
  await share()
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).homes?.[folder])
  await restartHost(() => deleted(folder))
  assert.equal(await host.placeLike(SESSION, [home, cwd]), cwd)
  assert.equal(await host.placeLike(SESSION, [home]), null, 'not in whichever folder there is')
  rmSync(fileOf())
  assert.equal(await host.placeLike(SESSION, [cwd]), null)
  await assert.rejects(host.moveTo(SESSION, cwd, 'web · main'), /没有找到这个会话的文件/)
})

test('one of Codex goes on likewise, under a new name in a file of its own; what was taken back of it is not in there', async () => {
  const folder = path.join(home, 'old')
  const w = codexWriter({ cwd: folder })
  const day = path.join(home, '.codex', 'sessions', '2026', '12', '24')
  mkdirSync(day, { recursive: true })
  const lines = [w.begins(), w.starts(), w.turn(), w.toModel('user', '一'), w.says('u1', '一'), w.replies('a1', '好'), w.toModel('assistant', '好'), w.ends()]
  writeFileSync(path.join(day, `rollout-2026-12-24T08-00-00-${THREAD}.jsonl`), `${lines.join('\n')}\n`)
  const { goesOnIn: now } = await host.moveTo(`codex:${THREAD}`, cwd, 'web · main')
  const [kind, id] = now.split(':')
  assert.ok(kind === 'codex' && id !== THREAD)
  const session = await findSession(now)
  assert.deepEqual([session.cwd, existsSync(session.file), path.basename(session.file).endsWith(`-${id}.jsonl`)], [cwd, true, true])
  const written = linesOf(session.file)
  assert.deepEqual(written.flatMap((record, at) => (record[MOVED] ? [[at, record.type, record[MOVED].from, record[MOVED].now]] : [])), [[lines.length - 1, 'event_msg', 'old', 'web · main']], 'in the last line that there was, as Codex has to know every line')
  assert.deepEqual([written.length, written[0].payload.id, written[0].payload.session_id, JSON.stringify(written).includes(THREAD)], [lines.length, id, id, false])
  const said = async (one) => {
    const transcript = followSession(await describeSession((await findSession(one)) && { ...await findSession(one) }) ?? await findSession(one))
    return (await transcript.read()).flatMap(({ change }) => change?.item?.blocks ?? []).map(({ text }) => text)
  }
  assert.deepEqual(await said(now), await said(`codex:${THREAD}`))

  // What is said next begins a turn of its own, and can be taken back: the line stays.
  const next = codexWriter({ cwd })
  appendFileSync(session.file, `${[next.starts(), next.turn(), next.says('u2', '二'), next.ends(), next.event({ type: 'thread_rolled_back', num_turns: 1 }), next.starts(), next.says('u3', '三'), next.ends()].join('\n')}\n`)
  const transcript = followSession(await findSession(now))
  const seen = []
  for (const { change } of await transcript.read()) if (change) seen.splice(seen.findLastIndex(({ id }) => id === change.after) + 1, Infinity, change.item)
  assert.deepEqual(seen.map(({ blocks, moved }) => (moved ? movedWords(moved) : blocks[0].text)), ['一', '好', '工作空间 old 不在了，现在在 web · main 里接着做', '三'])
})
