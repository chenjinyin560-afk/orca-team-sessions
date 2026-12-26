import assert from 'node:assert/strict'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { claudeDirs, FileFollower, findSession, permissionModeOf, writeSession } from '../files.mjs'
import { recordFolder } from '../record-file.mjs'

const CWD = '/home/ann/code/web'
const ID = '11111111-2222-4333-8444-555555555555'
const RECORDS = [{ type: 'user', uuid: 'u1', cwd: CWD, message: { role: 'user', content: '修登录' } }]
/** A folder in memory, so on another disk than the temporary one. */
const OTHER_DISK = '/dev/shm'
let home

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-files-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

/** An account's data folder; its `projects` is a folder of its own unless `projects` says where it is. */
function account(name, { projects } = {}) {
  const dir = path.join(home, name)
  mkdirSync(dir, { recursive: true })
  if (projects) symlinkSync(projects, path.join(dir, 'projects'))
  else mkdirSync(path.join(dir, 'projects'))
  return dir
}
/** Where Claude Code keeps the sessions of a folder whose path is not long. */
const projectFolder = (dir, cwd) => path.join(dir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
const write = (dirs) => writeSession(dirs, CWD, ID, RECORDS)
const fileIn = (dir) => path.join(projectFolder(dir, CWD), `${ID}.jsonl`)
const isWhole = (file) => assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), RECORDS[0])
/** Every file under the home folder; one that can be reached in two ways counts once. */
function filesLeft() {
  const files = readdirSync(home, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
  return [...new Set(files.map(({ parentPath, name }) => realpathSync(path.join(parentPath, name))))].map((file) => path.basename(file))
}

test('accounts with folders of their own share one file', async () => {
  const dirs = [account('.claude'), account('second'), account('third')]
  await write(dirs)
  for (const dir of dirs) isWhole(fileIn(dir))
  assert.equal(new Set(dirs.map((dir) => statSync(fileIn(dir)).ino)).size, 1)
  assert.equal(filesLeft().length, 3, 'nothing else is left there')
})

test('accounts whose sessions are in the same folder get the session once', async () => {
  const main = account('.claude')
  const profile = account('.orca/claude-profiles/p1/home', { projects: path.join(main, 'projects') })
  assert.deepEqual(claudeDirs({}, home), [main, profile], 'each may have running sessions of its own')
  await write([main, profile])
  assert.deepEqual(filesLeft(), [`${ID}.jsonl`])
  isWhole(fileIn(profile))
  assert.equal((await findSession([main, profile], ID)).title, '修登录')
})

test('nor does it matter when only the folder of this project is the same, or which one is the link', async () => {
  const [main, second, third] = [account('.claude'), account('second'), account('third')]
  mkdirSync(projectFolder(second, CWD))
  symlinkSync(projectFolder(second, CWD), projectFolder(main, CWD))
  await write([main, second, third])
  for (const dir of [main, second, third]) isWhole(fileIn(dir))
  assert.equal(filesLeft().length, 2)
})

test('an account on another disk gets a copy', { skip: !existsSync(OTHER_DISK) || statSync(OTHER_DISK).dev === statSync(tmpdir()).dev }, async () => {
  const away = mkdtempSync(path.join(OTHER_DISK, 'team-files-'))
  try {
    const dirs = [account('.claude'), account('second', { projects: away }), account('third')]
    await write(dirs)
    for (const dir of dirs) isWhole(fileIn(dir))
    assert.deepEqual(readdirSync(path.dirname(fileIn(dirs[1]))), [`${ID}.jsonl`])
    assert.equal(statSync(fileIn(dirs[1])).mode & 0o777, 0o600)
    assert.equal(statSync(fileIn(dirs[0])).ino, statSync(fileIn(dirs[2])).ino)
  } finally {
    rmSync(away, { recursive: true, force: true })
  }
})

test('a session that goes on from a record says so, as one does that was split off from another; however long it is', async () => {
  const dirs = [account('.claude')]
  const prompt = `接着做：\n${path.join(recordFolder(), 'web-1a2b3c4d-5e6f.md')}`
  const says = (content, more = {}) => ({ type: 'user', uuid: `u${Math.random()}`, cwd: CWD, message: { role: 'user', content }, ...more })
  const long = Array.from({ length: 40 }, (_, at) => says(`${at} ${'很长'.repeat(20_000)}`))
  const copiedFrom = async (...records) => {
    await writeSession(dirs, CWD, ID, records)
    return (await findSession(dirs, ID)).copiedFrom
  }
  assert.equal(await copiedFrom(says('修登录')), null)
  for (const records of [[says(prompt)], [says('在吗'), says(prompt), says('接着说')], [says(prompt), ...long], [...long, says(prompt)]]) assert.equal(await copiedFrom(...records), 'web-1a2b3c4d-5e6f.md')
  const forkedFrom = { sessionId: 'the one before', messageUuid: 'u1' }
  assert.equal(await copiedFrom(says(prompt, { forkedFrom }), says('换个做法')), 'the one before', 'by which a chat that was rewound is known')
})

test('a session that was split off in a terminal says from which one, though its records are the same as there', async () => {
  const dirs = [account('.claude')]
  const origin = (id, type = 'claude_code_session') => ({ type, id, via: 'fork' })
  const derived = (...sessions) => ({ type: 'derived-from', v: 1, sessionId: ID, sessions })
  const copiedFrom = async (...first) => {
    await writeSession(dirs, CWD, ID, [...first, ...RECORDS])
    return (await findSession(dirs, ID)).copiedFrom
  }
  assert.equal(await copiedFrom(), null)
  assert.equal(await copiedFrom({ type: 'mode', mode: 'normal', sessionId: ID }, derived(origin('the one before'))), 'the one before')
  assert.equal(await copiedFrom(derived(origin('the first one'), origin('the one before'))), 'the one before', 'and not the one that it was split off from')
  for (const other of [{ type: 'derived-from', v: 2 }, derived(), derived(origin('a document', 'something_else'))]) assert.equal(await copiedFrom(other), null)
})

test('the folder for a project is named as Claude Code names it, also with other letters and spaces in its path', async () => {
  const main = account('.claude')
  await writeSession([main], '/home/安/我的 项目/web-app_v2.1', ID, RECORDS)
  assert.deepEqual(readdirSync(path.join(main, 'projects')), ['-home---------web-app-v2-1'])
})

/** Two folders so deep that Claude Code cuts their names off at the same place, and adds to each what only it can work out. */
const DEEP = `/home/ann/${'很长的文件夹名'.repeat(40)}`
const [LONG, BESIDE] = [`${DEEP}/web`, `${DEEP}/api`]
const CUT_OFF = LONG.replace(/[^a-zA-Z0-9]/g, '-').slice(0, 200)
/** The folder that Claude Code made when this account was used in `cwd`, with a session that began there. */
function usedIn(dir, cwd, name) {
  const folder = path.join(dir, 'projects', name)
  mkdirSync(folder)
  writeFileSync(path.join(folder, '99999999-2222-4333-8444-555555555555.jsonl'), `${JSON.stringify({ type: 'user', uuid: 'u0', cwd, message: { role: 'user', content: '以前的会话' } })}\n`)
  return folder
}

test('a folder with a long path gets the session once one account has been used in it, and then every account does', async () => {
  const dirs = [account('.claude'), account('second')]
  await assert.rejects(writeSession(dirs, LONG, ID, RECORDS), /^Error: 这个文件夹的路径太长，先在里面用 Claude 开一个会话，再来接管$/)
  assert.deepEqual(filesLeft(), [])
  const folder = usedIn(dirs[1], LONG, `${CUT_OFF}-1x2y3z`)
  await writeSession(dirs, LONG, ID, RECORDS)
  for (const dir of dirs) isWhole(path.join(dir, 'projects', path.basename(folder), `${ID}.jsonl`))
  assert.deepEqual(dirs.map((dir) => readdirSync(path.join(dir, 'projects'))), [[path.basename(folder)], [path.basename(folder)]], 'under the same name, which Claude Code finds')
})

test('a session does not get into the folder of another project whose long path begins the same', async () => {
  const main = account('.claude')
  const beside = usedIn(main, BESIDE, `${CUT_OFF}-0aaaaa`)
  await assert.rejects(writeSession([main], LONG, ID, RECORDS), /路径太长，先在里面用 Claude 开一个会话/)
  const folder = usedIn(main, LONG, `${CUT_OFF}-1x2y3z`)
  await writeSession([main], LONG, ID, RECORDS)
  isWhole(path.join(folder, `${ID}.jsonl`))
  assert.equal(readdirSync(beside).length, 1, 'only what was there')
})

// The same folder name in two accounts, as the order of two files in one folder is the disk's: the closed one is looked at first.
test('an older session that may not be read does not keep a folder with a long path from getting the session', { skip: process.getuid?.() === 0 }, async () => {
  const dirs = [account('.claude'), account('second')]
  const name = `${CUT_OFF}-1x2y3z`
  const closed = path.join(usedIn(dirs[0], LONG, name), '99999999-2222-4333-8444-555555555555.jsonl') // the first one that is looked at
  usedIn(dirs[1], LONG, name)
  chmodSync(closed, 0)
  try {
    await writeSession(dirs, LONG, ID, RECORDS)
  } finally {
    chmodSync(closed, 0o600)
  }
  for (const dir of dirs) isWhole(path.join(dir, 'projects', name, `${ID}.jsonl`))
})

test('when one of the folders cannot be written to, no account gets anything', { skip: process.getuid?.() === 0 }, async () => {
  const dirs = [account('.claude'), account('second'), account('third')]
  const closed = projectFolder(dirs[2], CWD)
  mkdirSync(closed, { mode: 0o500 })
  try {
    await assert.rejects(write(dirs), /没能把会话写到这台电脑上，请检查磁盘空间和文件夹权限（EACCES/)
    assert.deepEqual(filesLeft(), [])
  } finally {
    chmodSync(closed, 0o700)
  }
  await write(dirs)
  isWhole(fileIn(dirs[2]))
})

test('tells the permission mode of the last message that notes one, however much was done since, and not that of a subagent, nor one from before the session was opened', async () => {
  const file = path.join(home, 'modes.jsonl')
  const [yesterday, startedAt, today] = ['2026-12-22T20:00:00.000Z', Date.parse('2026-12-23T01:00:00.000Z'), '2026-12-23T01:00:05.000Z']
  const said = (permissionMode, about = {}) => ({ type: 'user', timestamp: today, message: { role: 'user', content: '继续' }, ...(permissionMode && { permissionMode }), ...about })
  const write = (...records) => writeFileSync(file, records.map((record) => `${JSON.stringify(record)}\n`).join(''))
  write(said())
  assert.equal(await permissionModeOf({ file }, startedAt), '', 'an older Claude Code notes none')
  const work = Array.from({ length: 40 }, () => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: '长'.repeat(20_000) }] } }))
  write(said('default'), said('bypassPermissions'), ...work, said(undefined), said('plan', { isSidechain: true }))
  assert.equal(await permissionModeOf({ file }, startedAt), 'bypassPermissions')
  assert.equal(await permissionModeOf({ file }, undefined), '', 'a Claude Code that does not say when it was started')
  // Of what it notes without a time, nobody can tell when that was.
  write(said('bypassPermissions', { timestamp: yesterday }), ...work, { type: 'permission-mode', permissionMode: 'bypassPermissions' })
  assert.equal(await permissionModeOf({ file }, startedAt), '', 'opened anew, it goes by what it was started with')
  write(said('bypassPermissions', { timestamp: yesterday }), said('default'))
  assert.equal(await permissionModeOf({ file }, startedAt), 'default')
})

test('a file that grows is read in whole lines, each once, however little of a line is there', async () => {
  const file = path.join(home, 'growing.jsonl')
  const follower = new FileFollower(file)
  const second = Buffer.from('第二行\n')
  writeFileSync(file, '第一行\n')
  appendFileSync(file, second.subarray(0, 4)) // in the middle of a character
  assert.deepEqual(await follower.read(), ['第一行'])
  assert.deepEqual(await follower.read(), [])
  appendFileSync(file, second.subarray(4, 7))
  assert.deepEqual(await follower.read(), [])
  appendFileSync(file, Buffer.concat([second.subarray(7), Buffer.from('第三行\n第四')]))
  assert.deepEqual(await follower.read(), ['第二行', '第三行'])
  appendFileSync(file, '行\n')
  assert.deepEqual(await follower.read(), ['第四行'])
  assert.equal(follower.behind, false)
  writeFileSync(file, '换掉了\n')
  assert.equal(await follower.read(), null, 'it is another file now')
})
