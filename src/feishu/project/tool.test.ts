/**
 * Which of the official tools on a computer is used, and what is said when it does not take a command.
 * Against: item 89, on the owner's own computer on 2026-12-25: his was 1.0.9, which refuses `--params`. No comment could be
 * read, nothing be written, and of what was never sent it was said that nobody knows.
 */
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { LI, WANG } from '../../../test/fake-meegle.mjs'
import { Creating } from './create'
import { HandOver } from './hand-over'
import { failsAs, feishuHere, type Here } from './testing'
import { findTool, ToolError } from './tool'
import { defectTools } from './tools'

let here: Here
beforeEach(() => {
  here = feishuHere()
  here.server = () => []
})
afterEach(() => here.end())

const begin = () => {
  const project = here.begin()
  return { project, tools: defectTools(project, new HandOver(here.given, project), new Creating(here.given, project)) }
}
const inUse = async () => (await findTool()).tool?.version

test('89 号：小李’s own tool is from before 1.0.18: it is not used, that is said with its version, and once the plugin has fetched its own, comments are read and written without signing in again', async () => {
  const number = here.feishu.put({ comments: [{ id: '1', by: WANG, at: Date.now(), text: '还是报错', file: '', notified: [] }] })
  const theirs = here.meegle.becomes('1.0.9')
  const { project, tools } = begin()
  assert.deepEqual(await project.signIn.account(), { is: 'none', old: '1.0.9' })
  await assert.rejects(tools.read(here.ref(number)), failsAs('no_tool', /太旧（meegle 1\.0\.9）.*换成新的/))
  assert.deepEqual(here.feishu.calls(), [], 'nothing is asked by it')

  const fetched = here.meegle.isFetched('1.0.30')
  const account = await project.signIn.account(true)
  assert.deepEqual([account.is, account.is === 'in' && account.me.key, (await findTool()).tool], ['in', LI, { file: fetched, version: '1.0.30' }])
  const { comments: { comments } } = await tools.read(here.ref(number))
  assert.deepEqual(comments.map(({ by, text }) => [by.name, text]), [['小王', '还是报错']])
  await tools.send({ do: 'say', ref: here.ref(number), text: '我看一下', mentions: [] })
  assert.equal(here.feishu.defect(number).comments.at(-1).text, '我看一下')
  assert.ok(existsSync(theirs), 'theirs is left as it is')
  here.meegle.becomes('1.0.31')
  assert.equal(await inUse(), '1.0.31', 'and is the one that is used again once they have a newer one')
})

test('of several that the plugin has fetched it is the newest, by its numbers and not by its letters', async () => {
  here.meegle.becomes('1.0.9')
  for (const version of ['1.0.100', '1.0.30', '1.0.9']) here.meegle.isFetched(version)
  assert.equal(await inUse(), '1.0.100')
})

test('one of which nothing beside it says the version is asked for that once, and once more when another one is in its place', async () => {
  const folder = path.join(here.folder, 'others')
  mkdirSync(folder)
  const command = path.join(folder, 'meegle')
  const puts = (version: string) => {
    writeFileSync(command, `#!/bin/sh\nexec '${here.meegle.isFetched(version)}' "$@"\n`)
    chmodSync(command, 0o755)
  }
  const kept = process.env.PATH
  process.env.PATH = `${folder}${path.delimiter}${kept}`
  try {
    puts('1.0.30')
    for (let time = 0; time < 5; time++) assert.deepEqual((await findTool()).tool, { file: command, version: '1.0.30' })
    assert.equal(here.feishu.calls('version').length, 1)
    puts('1.0.9')
    here.meegle.becomes('1.0.9')
    assert.notEqual((await findTool()).tool?.file, command)
    assert.equal(here.feishu.calls('version').length, 2)
  } finally {
    process.env.PATH = kept
  }
})

test('a command that the tool did not take was surely not sent: nobody reads that it may be written; of an answer that nobody understands they do', async () => {
  const number = here.feishu.put()
  const { tools } = begin()
  await tools.read(here.ref(number))
  const say = () => tools.send({ do: 'say', ref: here.ref(number), text: '看过了', mentions: [] })
  for (const err of ['required flag(s) "project-key", "work-item-id" not set\n', 'unknown flag: --params\n', "Error: unknown shorthand flag: 'P' in -P\n"]) {
    here.meegle.says('comment add', { err, exit: 1 })
    await assert.rejects(say(), failsAs('odd_answer', /meegle 1\.0\.26）不认插件的命令，什么都没有写上去/))
  }
  here.meegle.says('comment add', { err: 'something else went wrong\n', exit: 1 })
  await assert.rejects(say(), failsAs('unsure'))
})

test('what it said was missing stands among the details, by its own names; nothing of what else it says does', async () => {
  const number = here.feishu.put({ comments: [{ id: '1', by: WANG, at: Date.now(), text: '看这里', file: '', notified: [] }] })
  const { tools } = begin()
  const linesFor = async (err: string) => {
    here.meegle.says('comment list', { err, exit: 1 })
    const error = await tools.read(here.ref(number)).then(() => null, (failed: unknown) => failed)
    assert.ok(error instanceof ToolError)
    return Object.fromEntries(error.detail!.lines)
  }
  const { 命令行工具: tool, 卡在哪: stuck } = await linesFor('required flag(s) "user-keys", "work-item-id" not set\n')
  assert.deepEqual([tool, stuck], ['meegle 1.0.26', '它说少了 user-keys、work-item-id'])
  assert.equal((await linesFor('required flag(s) "小李的话" not set\n')).卡在哪, undefined)
})

test('nothing that goes wrong is told to the makers of the tool, whichever one it is; what this person has set for it stays', async () => {
  const kept = process.env.MEEGLE_TELEMETRY
  process.env.MEEGLE_TELEMETRY = 'enabled'
  try {
    const number = here.feishu.put()
    const { project, tools } = begin()
    await project.signIn.account()
    await tools.read(here.ref(number))
    await tools.send({ do: 'say', ref: here.ref(number), text: '看过了', mentions: [] })
    here.meegle.mood('offline')
    await assert.rejects(project.defect(here.ref(number)))
    const calls = here.feishu.calls()
    assert.ok(calls.length > 3 && calls.every(({ reports }: { reports: boolean }) => !reports), JSON.stringify(calls))
    assert.equal(process.env.MEEGLE_TELEMETRY, 'enabled')
  } finally {
    if (kept === undefined) delete process.env.MEEGLE_TELEMETRY
    else process.env.MEEGLE_TELEMETRY = kept
  }
})

test('89 号：it could not be fetched, and 小李 has put a newer one there themselves: that is seen as soon as they come back', async () => {
  here.meegle.becomes('1.0.9')
  const { project } = begin()
  assert.equal((await project.signIn.account()).is, 'none')
  here.meegle.becomes('1.0.30')
  assert.equal((await project.signIn.account()).is, 'in')
})
