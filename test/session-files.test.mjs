/** The files of a shared session, for the colleagues who may write into it: with the real program on its owner's computer and a real server between. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { madeFor } from '../host/session-files/place.mjs'
import { severalComputers } from './several-computers.mjs'

/** Put together here, so that nobody takes it for one that leaked. */
const KEY = ['sk', 'ant', 'zebrakey'].join('-')
const line = (sessionId, cwd, type, message) => `${JSON.stringify({ type, uuid: crypto.randomUUID(), parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId, version: '2.1.354', message })}\n`

/** 安's session in a repository, shared so that whoever sees it may write into it; 博 asks for its files as the Orca of a colleague does. */
async function scene(t) {
  const lab = await severalComputers()
  t.after(lab.close)
  const [bob, box] = [await lab.invite('博'), await lab.computer('desk', 'local')]
  const [cwd, id] = [await box.repository('web'), crypto.randomUUID()]
  await mkdir(path.join(cwd, 'src'))
  await Promise.all([
    writeFile(path.join(cwd, 'src', 'styles.css'), 'a { color: zebrared }\n'), writeFile(path.join(cwd, '.env'), `KEY=${KEY}\n`), writeFile(path.join(cwd, '.git', 'credentials'), KEY),
    writeFile(path.join(box.home, 'diary.txt'), 'zebradiary'), symlink(path.join(box.home, 'diary.txt'), path.join(cwd, 'src', 'link.txt')), symlink(path.join(cwd, '.env'), path.join(cwd, 'src', 'plain.txt'))
  ])
  await box.say(id, cwd, '改一下样式')
  const { sharedId } = await box.ask('share', { sessionId: id, access: { visibility: 'team', role: 'edit' } })
  const files = (what, about = {}, who = bob) => who.call('POST', `/api/sessions/${sharedId}/files`, { what, about }).then(({ value }) => value)
  return { ...lab, bob, box, cwd, id, sharedId, files }
}
const words = ({ data }) => Buffer.from(data, 'base64').toString()

test('whoever may write into a session reads the files in its folder, sees what changed, and gives it a file; the server keeps nothing of it', async (t) => {
  const { files, box, cwd, foundIn } = await scene(t)
  assert.deepEqual([(await files('place')).name, (await files('list', { path: '.' })).map(({ name }) => name)], ['web', ['src', '.env']])
  assert.equal(words(await files('read', { path: 'src/styles.css' })), 'a { color: zebrared }\n')
  assert.deepEqual((await files('find', { query: 'styl' })).files, ['src/styles.css'])
  assert.ok((await files('changed')).entries.some((one) => one.path === 'src/styles.css' && one.status === 'untracked'))
  assert.equal((await files('compared', { path: 'src/styles.css' })).modifiedContent, 'a { color: zebrared }\n')

  const given = Buffer.from('zebragiven')
  const { uploadId } = await files('begin', { name: '../../截图 1.png', size: given.length })
  await files('add', { uploadId, offset: 0, data: given.toString('base64') })
  const { path: there } = await files('finish', { uploadId })
  assert.equal(await readFile(there, 'utf8'), 'zebragiven', 'by the path that its agent is given')
  assert.ok(there.startsWith(path.join(box.home, '.orca-team-sessions')) && !there.startsWith(cwd) && there.endsWith('截图 1.png'))
  assert.equal(words(await files('received', { uploadId })), 'zebragiven')
  assert.deepEqual(await foundIn('zebrared', 'zebragiven'), [])
})

test('beside its project a session gives what its agent made for it alone: in the folder of its chat, and of what the agent keeps under its name what somebody opens; nothing of another one, and nothing that a link leads out to', async (t) => {
  const home = await realpath(await mkdtemp(path.join(tmpdir(), 'scratch-')))
  t.after(() => rm(home, { recursive: true }))
  const [mine, other] = [crypto.randomUUID(), crypto.randomUUID()]
  const ofChat = (chat) => path.join(home, 'chat-scratch', createHash('sha256').update(chat).digest('hex').slice(0, 32))
  const brain = (id, ...more) => path.join(home, 'brain', id, ...more)
  const files = [path.join(ofChat('one'), '图 1.png'), path.join(ofChat('two'), '图 1.png'), brain(mine, 'a.png'), brain(mine, 'log.jsonl'), brain(mine, '.system', 'b.md'), brain(other, 'a.png'), path.join(home, 'diary.png')]
  for (const file of files) { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, 'x') }
  await symlink(path.join(home, 'diary.png'), path.join(ofChat('one'), 'link.png'))
  const ask = (asked, chatId = 'one') => madeFor({ chatId, sessionId: mine, cwd: home }, asked)
  assert.equal(await ask(files[0]), files[0])
  assert.equal(await ask(files[0].replace('图 1', encodeURIComponent('图 1'))), files[0])
  assert.equal(await ask(brain(mine, 'a.png'), undefined), brain(mine, 'a.png'), 'also of one that is in no chat')
  for (const one of [files[1], path.join(ofChat('one'), '..', path.basename(ofChat('two')), '图 1.png'), path.join(ofChat('one'), 'link.png'), ...files.slice(3)]) await assert.rejects(ask(one), ({ code }) => code === 'outside', one)
  await assert.rejects(ask(path.join(ofChat('one'), 'gone.png')), ({ code }) => code === 'no_file')
})

// Against: each piece waited for the answer to the one before it, and by way of a VPN 10 MB took 19 seconds (2026-12-26).
test('several pieces of a file are on their way at once, and whichever comes first, the file is whole; one that is there twice is refused', async (t) => {
  const { files } = await scene(t)
  const given = Buffer.from('zebra one, zebra two, zebra three')
  const { uploadId, atOnce } = await files('begin', { name: 'a.txt', size: given.length })
  const add = (offset, end) => files('add', { uploadId, offset, data: given.subarray(offset, end).toString('base64') })
  assert.ok(atOnce >= 3)
  const early = [add(22), add(11, 22)]
  await new Promise((resolve) => setTimeout(resolve, 100))
  await assert.rejects(add(11, 22), ({ code }) => code === 'out_of_order')
  await Promise.all([...early, add(0, 11)])
  assert.equal(await readFile((await files('finish', { uploadId })).path, 'utf8'), String(given))
})

test('nobody else reads them, and nobody gets out of the folder or at a key; what its owner takes back holds at once', async (t) => {
  const { files, ann, bob, box, sharedId, id, invite } = await scene(t)
  const isRefused = (code) => (error) => error.code === code && !JSON.stringify([error.message]).includes('zebra')
  for (const way of ['../diary.txt', '/etc/passwd', '~/diary.txt', 'src/link.txt', 'src/../../diary.txt', path.join(box.home, 'diary.txt')]) await assert.rejects(files('read', { path: way }), isRefused('outside'), way)
  for (const way of ['.env', '.ENV', 'src/plain.txt', '.git/credentials']) await assert.rejects(files('read', { path: way }), ({ code }) => ['secret', 'no_file'].includes(code), way)
  await assert.rejects(files('compared', { path: '.env' }), isRefused('secret'))

  // A session in all of her home folder: only what it read itself, and not what she did not let it read.
  const whole = crypto.randomUUID()
  await writeFile(path.join(box.home, 'notes.txt'), 'zebranotes')
  const step = (name, file, isError) => [line(whole, box.home, 'assistant', { id: name, type: 'message', role: 'assistant', model: 'claude', content: [{ type: 'tool_use', id: name, name: 'Read', input: { file_path: path.join(box.home, file) } }] }), line(whole, box.home, 'user', { role: 'user', content: [{ type: 'tool_result', tool_use_id: name, content: 'x', is_error: isError }] })]
  await box.say(whole, box.home, '看看笔记')
  await box.write(whole, box.home, [...step('t1', 'notes.txt', false), ...step('t2', 'diary.txt', true)].join(''))
  const { sharedId: wholeId } = await box.ask('share', { sessionId: whole, access: { visibility: 'team', role: 'edit' } })
  const inWhole = (what, about) => bob.call('POST', `/api/sessions/${wholeId}/files`, { what, about }).then(({ value }) => value)
  assert.equal(words(await inWhole('read', { path: 'notes.txt' })), 'zebranotes')
  assert.deepEqual((await inWhole('list', { path: '.' })).map(({ name }) => name), ['notes.txt'])
  await assert.rejects(inWhole('read', { path: 'diary.txt' }), isRefused('outside'))

  const calls = () => [files('read', { path: 'src/styles.css' }), files('begin', { name: 'a.txt', size: 1 })]
  await ann.call('PATCH', `/api/sessions/${sharedId}`, { visibility: 'team', role: 'view' })
  for (const asked of calls()) await assert.rejects(asked, isRefused('only_read'))
  await ann.call('PATCH', `/api/sessions/${sharedId}`, { visibility: 'team', role: 'edit' })
  assert.match(words(await files('read', { path: 'src/styles.css' })), /zebrared/)
  // Not by the server alone: its owner's computer answers nobody who does not come by it with leave, not even her own panel.
  await assert.rejects(box.ask('files.read', { sessionId: id, path: 'src/styles.css' }))

  const eve = await invite('小周')
  await ann.call('POST', `/api/users/${eve.user.id}/remove`, { goes: await ann.call('GET', `/api/users/${eve.user.id}/leaving`) })
  await assert.rejects(files('read', { path: 'src/styles.css' }, eve), isRefused('signed_out'))
  await ann.call('PATCH', `/api/sessions/${sharedId}`, { visibility: 'private' })
  for (const asked of calls()) await assert.rejects(asked, isRefused('not_found'))
})
