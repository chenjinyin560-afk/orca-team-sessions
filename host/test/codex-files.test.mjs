/** Codex's session files on this computer: which there are, what is known about each, and reading one that is several files. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { copyFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import zlib from 'node:zlib'
import { appendLines, codexFile, codexWriter, THREAD } from '../../test/codex-sessions.mjs'
import { CodexTranscript, findSession, newestSessions } from '../codex-files.mjs'
import { listSessions } from '../sessions.mjs'

const environment = { ...process.env }
const canPack = { skip: zlib.zstdCompressSync ? false : 'this Node cannot compress with zstd' }
const [SECOND, THIRD] = ['01a00000-2222-7222-8333-444444444444', '01a00000-3333-7222-8333-444444444444']
/** Ids of files in which a rewound chat goes on, the later one last. */
const [ONCE, TWICE] = ['01a00001-0000-7222-8333-444444444444', '01a00002-0000-7222-8333-444444444444']
let home
let codex

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-codex-'))
  codex = path.join(home, '.codex')
  for (const name of ['CODEX_HOME', 'ORCA_USER_DATA_PATH', 'XDG_CONFIG_HOME']) delete process.env[name]
  process.env.HOME = home
})
afterEach(() => {
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

const list = () => listSessions('codex', 100)
const about = ({ id, title, branch, cwd, said, model, state }) => ({ id, title, branch, cwd, said: said?.text, model, state })
/** A session in which something was asked and answered. */
function talk(file, words, { thread = THREAD, fields, ended = true, begun = Date.now() - 60_000 } = {}) {
  const w = codexWriter({ thread, cwd: path.join(home, 'shop'), begun })
  appendLines(file, w.begins(fields), w.starts(), w.turn(), w.says('u1', words), w.replies('a1', `答：${words}`), ...(ended ? [w.ends()] : []))
  return w
}
/** All that is read of a session, as the server would have it. */
async function read(session) {
  const transcript = new CodexTranscript(session)
  let items = []
  do {
    for (const { change } of await transcript.read()) {
      if (change) items = [...items.slice(0, items.findIndex(({ id }) => id === change.after) + 1), change.item]
    }
  } while (transcript.behind)
  return { texts: items.map(({ blocks }) => blocks[0].text), transcript }
}
/** The chat goes on in a new file, from after so many lines of the one before; `base`: what its first line says otherwise about that. */
async function rewind(from, { thread = THREAD, part, before = thread, lines, base }) {
  const kept = (await readFile(from, 'utf8')).split('\n').slice(0, lines).map((line) => `${line}\n`).join('')
  const w = codexWriter({ thread, cwd: path.join(home, 'shop'), from: lines, begun: Date.now() - 30_000 })
  const file = codexFile(codex, thread, part)
  appendLines(file, w.begins({ history_base: { thread_id: before, end_ordinal_exclusive: lines, end_byte_offset: Buffer.byteLength(kept), ...base } }))
  return { file, w }
}

test('lists what people had, with title, folder, branch, model and what was said last; not what a program or another agent ran', async () => {
  talk(codexFile(codex), '修登录')
  talk(codexFile(codex, SECOND), '程序跑的', { thread: SECOND, fields: { source: 'exec', originator: 'codex_exec' } })
  talk(codexFile(codex, THIRD), '子智能体的', { thread: THIRD, fields: { source: { subagent: 'review' }, thread_source: 'subagent' } })
  writeFileSync(path.join(path.dirname(codexFile(codex)), 'notes.jsonl'), '{}\n')
  assert.deepEqual((await list()).map(about), [{ id: `codex:${THREAD}`, title: '修登录', branch: 'main', cwd: path.join(home, 'shop'), said: '答：修登录', model: 'gpt-6', state: 'closed' }])
  assert.equal((await newestSessions()).filter(({ isUnreadable }) => isUnreadable).length, 0)
  assert.equal(await findSession(`codex:${SECOND}`), null, 'nor is it found by its name')
})

test('the newest are first, and a long session is described from its two ends', async () => {
  const long = talk(codexFile(codex), '开头', { ended: false })
  appendLines(codexFile(codex), long.calls('c1', 'exec', 'x'), long.ran('e1', 'cat big', 'x'.repeat(900_000)), long.gives('c1', 'x'), long.replies('a2', '最后说的'), long.ends())
  utimesSync(codexFile(codex), 1, 1_000)
  talk(codexFile(codex, SECOND), '新的', { thread: SECOND })
  assert.deepEqual((await list()).map(({ title, said }) => [title, said.text]), [['新的', '答：新的'], ['开头', '最后说的']])
})

test('a session goes by the name that Codex has for it, the last one it was given and all of it; without one, by what was said first', async () => {
  const name = `改名以后 密码 Geheim2026x ${'很长'.repeat(80)}`
  talk(codexFile(codex), '修登录')
  const index = path.join(codex, 'session_index.jsonl')
  writeFileSync(index, [{ id: THREAD, thread_name: '第一个名字' }, { id: SECOND, thread_name: '别人的' }, { id: THREAD, thread_name: name }].map((one) => `${JSON.stringify(one)}\n`).join(''))
  const [session] = await list()
  assert.equal(session.title, name)
  const { transcript } = await read(session)
  writeFileSync(index, `${JSON.stringify({ id: THREAD, thread_name: '又改了' })}\n`)
  utimesSync(index, 5, 5)
  assert.deepEqual((await transcript.read()).map(({ customTitle }) => customTitle), ['又改了'], 'whoever follows it hears of a new name')
  assert.deepEqual(await transcript.read(), [])
})

test('sessions are found in the homes that Orca gives to accounts, too, each once wherever its file is', async () => {
  const [orca, there] = [path.join(home, '.config', 'orca'), path.join(home, '.local', 'share', 'orca')]
  talk(codexFile(codex), '自己的')
  mkdirSync(path.join(orca, 'codex-runtime-home', 'home'), { recursive: true })
  symlinkSync(path.join(codex, 'sessions'), path.join(orca, 'codex-runtime-home', 'home', 'sessions')) // it shares this person's own
  const account = codexFile(path.join(orca, 'codex-accounts', 'a1', 'home'), SECOND)
  talk(account, '账号里的', { thread: SECOND })
  const copy = codexFile(path.join(there, 'codex-accounts', 'a2', 'home'), SECOND)
  mkdirSync(path.dirname(copy), { recursive: true })
  await copyFile(account, copy)
  process.env.CODEX_HOME = path.join(home, 'elsewhere')
  talk(codexFile(process.env.CODEX_HOME, THIRD), '别处的', { thread: THIRD })
  assert.deepEqual((await list()).map(({ title }) => title).sort(), ['自己的', '账号里的', '别处的'].sort())
})

test('a folder that may not be read hides only what is in it', { skip: process.getuid?.() === 0 }, async () => {
  talk(codexFile(codex), '读得到的')
  const closed = path.join(codex, 'sessions', '2026', '11')
  talk(path.join(closed, '02', path.basename(codexFile(codex, SECOND))), '读不到的', { thread: SECOND })
  chmodSync(closed, 0)
  try {
    assert.deepEqual((await list()).map(({ title }) => title), ['读得到的'])
  } finally {
    chmodSync(closed, 0o700)
  }
})

test('a chat that was rewound is one session, from the beginning of the old file and what was said in the new one', async () => {
  talk(codexFile(codex), '第一问', { ended: false })
  const old = codexWriter({ from: 6, begun: Date.now() - 50_000 })
  appendLines(codexFile(codex), old.ends(), old.starts(), old.says('u2', '第二问'), old.replies('a2', '答二'), old.ends())
  const { file, w } = await rewind(codexFile(codex), { part: ONCE, lines: 6 })
  const rewound = await list()
  assert.deepEqual(rewound.map(({ id, title, said }) => [id, title, said.text]), [[`codex:${THREAD}`, '第一问', '答：第一问']], 'nothing is said in the new file yet')
  assert.deepEqual((await read(rewound[0])).texts, ['第一问', '答：第一问'], 'what was taken back is gone')

  appendLines(file, w.starts(), w.turn(), w.says('u3', '换个问法'), w.replies('a3', '答三'))
  const [session] = await list()
  assert.deepEqual([session.title, session.said.text, session.state], ['第一问', '答三', 'working'])
  const { texts, transcript } = await read(session)
  assert.deepEqual(texts, ['第一问', '答：第一问', '换个问法', '答三'])
  const [listed] = await newestSessions()
  assert.equal(transcript.size, listed.size, 'all of its files are counted, so that another one shows')

  const again = await rewind(file, { part: TWICE, before: ONCE, lines: 4 })
  appendLines(again.file, again.w.says('u4', '再换一个'))
  assert.deepEqual((await read((await list())[0])).texts, ['第一问', '答：第一问', '换个问法', '再换一个'], 'also when it was rewound twice')
})

/** As Codex does it when a person archives a session. @returns where the file is then */
function archive(file) {
  const archived = path.join(codex, 'archived_sessions', path.basename(file))
  mkdirSync(path.dirname(archived), { recursive: true })
  renameSync(file, archived)
  return archived
}

test('a rewound chat of which only the newest file was archived is gone from the list, and does not come back as it was before', async () => {
  talk(codexFile(codex), '第一问')
  const { file, w } = await rewind(codexFile(codex), { part: ONCE, lines: 4 })
  appendLines(file, w.says('u2', '换个问法'))
  talk(codexFile(codex, SECOND), '别的', { thread: SECOND })
  archive(file)
  assert.deepEqual((await list()).map(({ title }) => title), ['别的'])
  assert.equal(await findSession(`codex:${THREAD}`), null)
})

test('the old file of a rewound chat can have been archived or compressed meanwhile; without it, the chat is not listed as if it began in the middle', canPack, async () => {
  talk(codexFile(codex), '第一问')
  const { file, w } = await rewind(codexFile(codex), { part: ONCE, lines: 7 })
  appendLines(file, w.says('u2', '第二问'))
  const texts = async () => (await read((await list())[0])).texts
  const archived = archive(codexFile(codex))
  assert.deepEqual(await texts(), ['第一问', '答：第一问', '第二问'])
  writeFileSync(`${archived}.zst`, zlib.zstdCompressSync(await readFile(archived)))
  rmSync(archived)
  assert.deepEqual(await texts(), ['第一问', '答：第一问', '第二问'])
  rmSync(`${archived}.zst`)
  assert.deepEqual(await list(), [])
})

test('a rewound chat whose file does not say properly from where it goes on is not read: what was taken back could be in it', async () => {
  for (const base of [{ end_byte_offset: undefined }, { end_byte_offset: '900' }, { end_byte_offset: 0 }, { end_byte_offset: 1.5 }, { thread_id: undefined }, { thread_id: '../other' }]) {
    talk(codexFile(codex), '第一问')
    const { file, w } = await rewind(codexFile(codex), { part: ONCE, lines: 4, base })
    appendLines(file, w.says('u2', '换个问法'))
    assert.deepEqual(await list(), [], JSON.stringify(base))
    await assert.rejects(findSession(`codex:${THREAD}`), /回退过，文件里没有写清回退到哪里/, JSON.stringify(base))
    rmSync(codex, { recursive: true })
  }
})

test('a session that Codex has compressed is read where Node can do that; where it cannot, it is said how many there are', canPack, async () => {
  talk(codexFile(codex), '压缩过的')
  const packed = `${codexFile(codex)}.zst`
  writeFileSync(packed, zlib.zstdCompressSync(await readFile(codexFile(codex))))
  rmSync(codexFile(codex))
  talk(codexFile(codex, SECOND), '新的', { thread: SECOND })
  const session = (await list()).find(({ title }) => title === '压缩过的')
  const { texts, transcript } = await read(session)
  assert.deepEqual([texts, transcript.size, transcript.behind, await transcript.read()], [['压缩过的', '答：压缩过的'], statSync(packed).size, false, []])

  // As on Node 18.17: the program looks once whether there is such a function.
  const script = `
    import zlib from 'node:zlib'
    delete zlib.zstdDecompress
    const { newestSessions } = await import(${JSON.stringify(new URL('../codex-files.mjs', import.meta.url).href)})
    const { listSessions } = await import(${JSON.stringify(new URL('../sessions.mjs', import.meta.url).href)})
    console.log(JSON.stringify([(await listSessions('codex', 100)).map(({ title }) => title), (await newestSessions()).filter(({ isUnreadable }) => isUnreadable).length]))`
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { env: { PATH: process.env.PATH, HOME: home }, cwd: fileURLToPath(new URL('.', import.meta.url)) })
  assert.deepEqual(JSON.parse(stdout), [['新的'], 1])
})

test('a session is at work while a turn goes on, and no longer once its file has been silent for some minutes', async () => {
  const file = codexFile(codex)
  const w = talk(file, '跑测试', { ended: false })
  const state = async () => (await list())[0].state
  assert.equal(await state(), 'working')
  const { transcript } = await read((await list())[0])
  assert.equal(transcript.state, 'working')
  utimesSync(file, Date.now() / 1_000, Date.now() / 1_000 - 400)
  assert.equal(await state(), 'closed', 'whoever ends Codex in the middle of a turn does not end the turn')
  appendLines(file, w.ends())
  await transcript.read()
  assert.deepEqual([await state(), transcript.state], ['closed', 'closed'])
})
