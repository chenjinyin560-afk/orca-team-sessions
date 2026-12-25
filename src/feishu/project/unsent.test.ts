/**
 * What was written on a defect and not sent is there again, for whoever wrote it and for nobody else.
 * Against: Codex 7 of the first review of 飞书项目 and 3 and 7 of the last one; round two, 1 (没发出去的评论要存着).
 */
import { existsSync, readdirSync, statSync, utimesSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { lessComment } from './less'
import type { Unsent } from './protocol'
import type { Login } from './sign-in'
import { failsAs, feishuHere, type Here } from './testing'
import { filesOf, UnsentWords } from './unsent'

let here: Here
let login: Login | null
beforeEach(() => {
  here = feishuHere()
  login = { id: 'first', key: 'li' }
})
afterEach(() => here.end())

/** As when Orca is started. */
const start = () => new UnsentWords(here.given.orca, async () => login)
const folder = () => path.join(process.env.HOME!, '.orca-team-sessions', 'unsent')
const files = () => (existsSync(folder()) ? readdirSync(folder()) : [])
const wrote = (about: Partial<Unsent>): Unsent => ({ text: '', mentions: [], pictures: [], addition: '', ...about })
const picture = (id: string, bytes = 6) => ({ id, name: `${id}.png`, type: 'image/png', bytes })
/** In pieces, as the panel sends it. */
async function put(unsent: UnsentWords, id: string, content = 'abcdef') {
  for (let from = 0; from < content.length; from += 3) await unsent.put({ id, type: 'image/png', bytes: content.length, from, data: Buffer.from(content.slice(from, from + 3)).toString('base64') })
}

test('it is there when Orca is started anew, for the defect it was written on, and with its pictures', async () => {
  const unsent = start()
  const owner = await unsent.ownerOf('first')
  await put(unsent, 'picture-1')
  const words = wrote({ text: '看图 @小王', mentions: [{ key: '2', name: '小王' }], pictures: [picture('picture-1')], addition: '补一段' })
  await unsent.keep(owner, here.ref('1000000001'), words)
  const again = start()
  assert.deepEqual([await again.read(owner, here.ref('1000000001')), await again.read(owner, here.ref('1000000002'))], [words, null])
  assert.deepEqual(await again.piece(picture('picture-1'), 0), { type: 'image/png', data: Buffer.from('abcdef').toString('base64'), next: null })
  const [{ path: file, name }] = filesOf(words.pictures)
  assert.deepEqual([name, statSync(file).mode & 0o777], ['picture-1.png', 0o600])
})

test('with a login that is over nobody gets anything; whoever signs in next has their own, and the one before theirs when they are back (Codex 3 of the last review)', async () => {
  const unsent = start()
  await unsent.keep(await unsent.ownerOf('first'), here.ref('1'), wrote({ text: '小李写的' }))
  for (const now of [null, { id: 'second', key: 'zhou' }]) {
    login = now
    await assert.rejects(unsent.ownerOf('first'), failsAs('tool_signed_out'))
  }
  assert.equal(await unsent.read(await unsent.ownerOf('second'), here.ref('1')), null)
  login = { id: 'third', key: 'li' }
  assert.equal((await unsent.read(await unsent.ownerOf('third'), here.ref('1')))?.text, '小李写的')
})

test('once a comment is in Feishu, that comment is gone from here with its pictures, and what else was written stays (Codex 7 of the last review)', async () => {
  const unsent = start()
  for (const id of ['picture-1', 'picture-2']) await put(unsent, id)
  await unsent.keep('li', here.ref('1'), wrote({ text: '回复 @小王：修好了', mentions: [{ key: '2', name: '小王' }], pictures: [picture('picture-1'), picture('picture-2')], addition: '补一段' }))
  await unsent.sent('li', here.ref('1'), (kept) => lessComment(kept, { text: '修好了', pictures: [picture('picture-1')] }))
  assert.deepEqual(await unsent.read('li', here.ref('1')), wrote({ text: '回复 @小王：', mentions: [{ key: '2', name: '小王' }], pictures: [picture('picture-2')], addition: '补一段' }))
  assert.deepEqual(files(), ['picture-2'])
  await unsent.keep('li', here.ref('1'), wrote({}))
  assert.deepEqual([[...here.kept.keys()].filter((key) => key.includes('unsent')), files()], [[], []], 'of nothing, nothing is kept')
})

test('a picture that is too large, none, or not in one piece is not taken; a name leads nowhere else', async () => {
  const unsent = start()
  const piece = { id: 'picture-1', type: 'image/png', bytes: 6, from: 0, data: 'YWJj' }
  await assert.rejects(unsent.put({ ...piece, bytes: 11 * 1024 * 1024 }), failsAs('refused', /10 MB/))
  await assert.rejects(unsent.put({ ...piece, type: 'application/pdf' }), failsAs('refused'))
  await assert.rejects(unsent.put({ ...piece, id: '../../../x-y-z' }), failsAs('refused'))
  await unsent.put(piece)
  await assert.rejects(unsent.put({ ...piece, from: 4 }), failsAs('refused', /没有接上/))
  await assert.rejects(unsent.put({ ...piece, from: 3, data: 'YWJjZGVm' }), failsAs('refused', /没有接上/))
  await assert.rejects(unsent.piece(picture('picture-9'), 0), failsAs('refused'))
})

test('a picture that belongs to nothing goes after a day, and with the login to the team goes all of it', async () => {
  const unsent = start()
  for (const id of ['picture-1', 'picture-2', 'picture-3']) await put(unsent, id)
  await unsent.keep('li', here.ref('1'), wrote({ pictures: [picture('picture-1')] }))
  const longAgo = new Date(Date.now() - 25 * 3_600_000)
  for (const id of ['picture-1', 'picture-2']) utimesSync(path.join(folder(), id), longAgo, longAgo)
  await unsent.tidy()
  assert.deepEqual(files().toSorted(), ['picture-1', 'picture-3'])
  await unsent.forget()
  assert.deepEqual([await unsent.read('li', here.ref('1')), files()], [null, []])
})
