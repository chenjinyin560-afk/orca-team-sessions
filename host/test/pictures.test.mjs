/** Pictures go along where a session goes on, on the computer that it is on, and nowhere else. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { beforeEach, test } from 'node:test'
import { codexWriter } from '../../test/codex-sessions.mjs'
import { CodexConversationReader } from '../codex-conversation.mjs'
import { ConversationReader } from '../conversation.mjs'
import { Folders } from '../folders.mjs'
import { OwnHere } from '../own-here.mjs'
import { PICTURE_LEFT_OUT, picturesIn, savePictures } from '../pictures.mjs'
import { recordFolder } from '../record-file.mjs'
import { Takeovers } from '../takeovers.mjs'

const ID = '6b0c1d2e-3f40-4a51-8b62-7c8d9e0f1a2b'
const png = (words) => Buffer.from(`\x89PNG\r\n\x1a\n${words}`, 'latin1')
const image = (data, type = 'image') => ({ type, source: { type: 'base64', media_type: 'image/png', data: data.toString('base64') } })
const environment = { ...process.env }
let home
let cwd

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-pictures-'))
  cwd = path.join(home, 'web')
  mkdirSync(cwd)
  for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'ORCA_USER_DATA_PATH', 'XDG_CONFIG_HOME']) delete process.env[name]
  process.env.HOME = home
})
/** @param {import('node:test').TestContext} t */
const cleansUp = (t) => t.after(() => {
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

/** The lines of a session of Claude's, each after the one before. */
function session(...said) {
  let parentUuid = null
  return said.map(([type, content, more = {}], nth) => {
    const uuid = `u${nth}`
    const record = { uuid, parentUuid, type, timestamp: new Date(Date.UTC(2026, 11, 24, 1, 0, nth)).toISOString(), cwd, sessionId: ID, version: '2.0.0', ...(content && { message: { role: type, content, ...(type === 'assistant' && { id: `m${nth}`, model: 'claude' }) } }), ...more }
    parentUuid = uuid
    return record
  })
}
const TALK = [
  ['user', [{ type: 'text', text: '按钮歪了，看图' }, image(png('first'))]],
  ['assistant', [{ type: 'tool_use', id: 't1', name: 'Screenshot', input: {} }]],
  ['user', [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: '截好了' }, image(png('second')), image(Buffer.from('no picture'))] }]],
  ['system', null, { subtype: 'compact_boundary', parentUuid: null }],
  ['user', '之前在修按钮', { isCompactSummary: true }],
  ['user', [{ type: 'text', text: '这张呢' }, image(Buffer.from('%PDF-1.7 x'), 'document')]]
]
const takeovers = ({ call = () => Promise.reject(new Error('no server')), ownIdOf = () => null } = {}) => new Takeovers({ link: { call }, hostId: () => 'h1', ownHere: new OwnHere(), folders: () => new Folders({}, () => {}), ownIdOf })
const how = () => ({ cwd: '?record', record: { folder: cwd, project: 'web', agent: 'Claude', people: [], isMine: true, isSameFolder: true } })
function writeSessionFile() {
  const folder = path.join(home, '.claude', 'projects', '-web')
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, `${ID}.jsonl`), session(...TALK).map((record) => `${JSON.stringify(record)}\n`).join(''))
}

test('of a session on this computer the pictures lie beside the record, named where they were given; what was said before it was compacted is in it, too', async (t) => {
  cleansUp(t)
  writeSessionFile()
  const { file, prompt, warnings } = await takeovers().ofOwners({ sessionId: ID, owner: '安', ...how() })
  assert.deepEqual(warnings, [])
  const beside = file.replace(/\.md$/, '')
  assert.deepEqual(readdirSync(beside).sort(), ['picture-1.png', 'picture-2.png', 'picture-3.pdf'])
  assert.deepEqual([readFileSync(path.join(beside, 'picture-1.png')), readFileSync(path.join(beside, 'picture-2.png'))], [png('first'), png('second')])
  if (process.platform !== 'win32') assert.deepEqual([statSync(beside), statSync(path.join(beside, 'picture-1.png'))].map(({ mode }) => (mode & 0o777).toString(8)), ['700', '600'])
  const record = readFileSync(file, 'utf8')
  const inOrder = ['> 按钮歪了，看图', '> ［图片：picture-1.png］', `> ［图片：picture-2.png］\n> ${PICTURE_LEFT_OUT}`, '> 之前在修按钮', '> 这张呢', '> ［图片：picture-3.pdf］'].map((words) => record.indexOf(words))
  assert.ok(inOrder.every((at, nth) => at > (inOrder[nth - 1] ?? 0)), `${inOrder}\n${record}`)
  assert.ok(record.includes(`\n图片在旁边的文件夹里：${beside}\n`) && record.includes('\n没有带过来的：1 张图片。原来的位置写着。\n'), record)
  assert.ok(prompt.includes(`\n${beside}\n`))
})

test('the same for one that the server has, if it is on this computer; of a colleague’s there are none, and the record says how many are missing', async (t) => {
  cleansUp(t)
  writeSessionFile()
  const asked = []
  const items = [{ id: 'u5', kind: 'user', at: '2026-12-24T01:00:05.000Z', blocks: [{ t: 'text', text: '这张呢' }, { t: 'image' }] }]
  const call = async (...what) => {
    asked.push(what)
    return { session: { owner: '安', title: '按钮', remote: '', branch: '', commit: '', version: '' }, items, earlier: [{ ...items[0], id: 'u0' }] }
  }
  const mine = await takeovers({ call, ownIdOf: (id) => (id === 's1' ? ID : null) }).ofServers('s1', how())
  assert.deepEqual([asked[0][1], asked[0][2].everything], ['/api/sessions/s1/takeover', true])
  assert.deepEqual(readdirSync(mine.file.replace(/\.md$/, '')).sort(), ['picture-1.png', 'picture-2.pdf'])

  const theirs = await takeovers({ call }).ofServers('s2', how())
  assert.equal(existsSync(theirs.file.replace(/\.md$/, '')), false)
  assert.ok(readFileSync(theirs.file, 'utf8').includes('\n没有带过来的：2 张图片。原来的位置写着。\n'))
  assert.equal(theirs.prompt.includes('Its pictures'), false)
  assert.equal(path.dirname(theirs.file), recordFolder())
  assert.ok(recordFolder().startsWith(homedir()))
})

test('what is in a picture is in nothing that is written down, sent or copied', () => {
  const reader = new ConversationReader()
  const items = session(...TALK).map((record) => reader.read(record)?.item).filter(Boolean)
  assert.deepEqual(items.map((item) => picturesIn(item).length), [1, 0, 2, 0, 1])
  assert.equal(JSON.stringify(items).includes(png('first').toString('base64').slice(0, 12)), false)
  assert.deepEqual(items.flatMap((item) => picturesIn({ blocks: item.blocks.map((block) => ({ ...block })) })), [])
  assert.deepEqual(items[0].blocks, [{ t: 'text', text: '按钮歪了，看图' }, { t: 'image' }])
})

test('Codex has them in its file as letters, or says where they are; one from the web is not fetched', async (t) => {
  cleansUp(t)
  const there = path.join(home, 'shot.png')
  writeFileSync(there, png('on disk'))
  const w = codexWriter({ cwd })
  const reader = new CodexConversationReader()
  const lines = [w.begins(), w.starts(), w.says('u1', '看', { type: 'image', image_url: `data:image/png;base64,${png('letters').toString('base64')}` }, { type: 'local_image', path: there }, { type: 'image', image_url: 'https://example.com/x.png' })]
  const items = lines.flatMap((line) => reader.read(line)).flatMap(({ change }) => (change ? [change.item] : []))
  const folder = path.join(home, 'beside')
  const { items: named, saved } = await savePictures(items, new Map(items.map((item) => [item.id, picturesIn(item)])), folder)
  assert.deepEqual([saved, named.flatMap(({ blocks }) => blocks).filter(({ t: kind }) => kind === 'image').map(({ name }) => name)], [2, ['picture-1.png', 'picture-2.png', undefined]])
  assert.deepEqual(readFileSync(path.join(folder, 'picture-2.png')), png('on disk'))
})
