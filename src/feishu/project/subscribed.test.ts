/**
 * 订阅 from one end to the other: whoever tests writes in a made-up Feishu Project, 小李's plugin finds it there, the real
 * team server says whom it is for, and it is typed into the session that 小李 chose for the iteration. The worker, the
 * program on the computer and the server are the real ones; Orca, Claude and the tool of Feishu Project are stand-ins.
 */
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, mockHost, test, type MockHost } from 'orca/testing'
import { ServerLink } from '../../../host/link.mjs'
import { createApp } from '../../../server/app.mjs'
import { pass } from '../../../server/clock.mjs'
import { Store } from '../../../server/store.mjs'
import { fakeFeishu, FIXER, LI, SPACE, SPRINT, WANG, ZHOU } from '../../../test/fake-meegle.mjs'
import { computerOf } from '../../../test/feishu-colleague.mjs'
import { startClaude } from '../../../test/stand-ins.mjs'
import * as main from '../../worker'
import { mountPlain, type PlainWorker } from '../../worker/testing'
import type { OwnPlace, Sub, SubEdit } from './protocol'

const [LOGIN, EXPORT] = ['11111111-2222-4333-8444-555555555555', '22222222-2222-4333-8444-555555555555']
const [HANDS_OFF, BEGINS] = ['先不要动手：代码不改，飞书里也不写。', '先查原因，查清就修。修完停下来']
const { HOME, USERPROFILE, PATH, CLAUDE_CONFIG_DIR, ORCA_APP_RESOURCES_PATH } = process.env

type Claude = Awaited<ReturnType<typeof startClaude>>
let root: string
let feishu: ReturnType<typeof fakeFeishu>
let app: ReturnType<typeof createApp>
let server: string
let host: MockHost
let worker: PlainWorker
let running: Claude[]

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'feishu-subscribed-'))
  const [home, web, folder] = ['home', 'web', 'feishu'].map((name) => path.join(root, name))
  for (const one of [home, web, folder, path.join(home, '.claude', 'sessions')]) mkdirSync(one, { recursive: true })
  for (const [id, title] of [[LOGIN, '修登录'], [EXPORT, '修导出']]) writeSession(home, web, id, title)
  feishu = fakeFeishu(folder)
  const meegle = feishu.install(home, LI)
  Object.assign(process.env, { HOME: home, USERPROFILE: home, PATH: `${meegle.path}${path.delimiter}${PATH}`, ORCA_APP_RESOURCES_PATH: path.join(root, 'orca') })
  delete process.env.CLAUDE_CONFIG_DIR
  app = createApp({ store: new Store(':memory:'), setupCode: 'setup' })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  running = []
  host = mockHost({
    results: {
      'secrets.protection': { status: 'unavailable' }, 'agents.list': { agents: [] }, 'terminal.focus': { focused: true }, 'terminal.close': { closed: true },
      'workspace.list': { truncated: false, workspaces: [{ id: 'here', kind: 'worktree', name: 'main', project: 'web', projectId: 'p', path: web, branch: 'main', hostId: 'local' }] }
    }
  })
  // A closed one is opened in a terminal, as Orca does it.
  host.respond('agent.resume', async ({ sessionId }: { sessionId: string }) => {
    await opens(sessionId)
    return { terminalId: sessionId, started: true }
  })
  worker = await mountPlain(main, { host })
  await worker.request('team.join', { server, name: '小李', code: 'setup' })
  await until(async () => (await worker.request('computers.list')).find(({ place }) => place === 'local')?.online)
})

afterEach(async () => {
  await worker.deactivate()
  for (const claude of running) claude.end()
  await new Promise((resolve) => execFile('pkill', ['-f', `${root}/.*/host/main\\.mjs`], () => resolve(null)))
  await app.stop()
  for (const [name, value] of Object.entries({ HOME, USERPROFILE, PATH, CLAUDE_CONFIG_DIR, ORCA_APP_RESOURCES_PATH })) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  rmSync(root, { recursive: true, force: true })
})

function writeSession(home: string, cwd: string, sessionId: string, words: string): void {
  const folder = path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, `${sessionId}.jsonl`), `${JSON.stringify({ type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId, version: '1', message: { role: 'user', content: words } })}\n`)
}

async function until<T>(check: () => Promise<T> | T, limit = 30_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + limit; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) {
    const found = await check()
    if (found) return found as NonNullable<T>
  }
  throw new Error(`Did not happen: ${check}\n${worker.logs.join('\n')}`)
}

/** One Claude for each session: what is typed into its terminal is written down in a folder of its own. */
async function opens(sessionId: string): Promise<Claude> {
  const own = path.join(root, sessionId)
  mkdirSync(own, { recursive: true })
  const claude = await startClaude({ root: own, home: path.join(root, 'home'), sessionId, env: { ORCA_TERMINAL_HANDLE: sessionId } })
  running.push(claude)
  await claude.become('idle')
  return claude
}
/** What this person said in there, as it stands in the terminal, and all of what came along with it. */
async function heardBy(claude: Claude): Promise<{ line: string; file: string }[]> {
  const heard: string[] = []
  let box = ''
  // It is in the box once it is pasted, and is said with Enter.
  for (const what of await claude.commands({ keep: true })) {
    if (what.startsWith('send 飞书里的缺陷')) box = what.slice('send '.length)
    else if (what === 'send ⏎' && box) {
      heard.push(box)
      box = ''
    }
  }
  return heard.map((line) => ({ line, file: readFileSync(/：(\/\S+\.md)$/.exec(line)![1], 'utf8') }))
}
const linesOf = async (claude: Claude) => (await heardBy(claude)).map(({ line }) => line.replace(/ 一起带来的资料.*$/, ''))
/** Which defects it heard of, by their titles: those stand in what came along. */
const titlesOf = async (claude: Claude) => (await heardBy(claude)).map(({ file }) => /^# 飞书缺陷单 \d+：(.*)$/m.exec(file)![1])

const HERE = { space: SPACE.key, iteration: SPRINT }
const told = () => worker.request('feishu.project.told', HERE)
const own = async (): Promise<Sub | undefined> => (await told()).subs.find(({ kind }) => kind === 'session')
/** As by a press on the page of the iteration. */
const set = (edit: SubEdit) => worker.request('feishu.project.setSub', { ...HERE, name: '第一个迭代', id: null, kind: 'session', edit })
async function choose(title: string, edit: SubEdit = {}): Promise<OwnPlace> {
  const { follows: _, ...session } = (await worker.request('feishu.project.sessions')).find((one) => one.title === title)!
  await set({ on: true, session, ...edit })
  return session
}
/** The next look at Feishu, which else comes a minute later. */
async function looks(): Promise<void> {
  const before = (await told()).readAt ?? 0
  await new Promise((resolve) => setTimeout(resolve, 1_100)) // Feishu tells the time to the second
  await set({})
  await until(async () => ((await told()).readAt ?? 0) > before)
}
/** Whoever tests writes one and gives it to 小李. */
const gives = (about = {}) => feishu.put({ reporter: WANG, roles: { [FIXER]: [LI] }, ...about })

test('只告诉我: what is given to them, sent back or moved on gets into the session, once each, whole, and with the word to leave the hands off; what is for others does not', async () => {
  const claude = await opens(LOGIN)
  assert.deepEqual((await worker.request('feishu.project.sessions')).map(({ title, readers }) => [title, readers]).toSorted(), [['修导出', 0], ['修登录', 0]], 'nobody has to share anything first')
  await choose('修登录')
  assert.equal((await own())?.mode, 'tell', 'where nothing else was chosen')
  await looks()
  const [number, other] = [gives({ title: '登录报 500', note: '1. 打开首页\n2. 点登录' }), feishu.put({ title: '别人的', roles: { [FIXER]: [ZHOU] } })]
  await looks()
  await until(async () => (await linesOf(claude)).length === 1)
  const [{ line, file }] = await heardBy(claude)
  assert.ok(/^飞书里的缺陷 …\d{4} 有动静：小王 .*指给了 小李/.test(line) && !line.includes('登录报 500') && line.includes(HANDS_OFF), line)
  for (const words of [number, '登录报 500', '点登录', '小王', 'https://project.feishu.cn/demo/bug/detail/', '飞书里的单子、评论、状态，不要自己去改']) assert.ok(file.includes(words), words)

  feishu.does(WANG, number, { to: '重新打开', comment: '第二步还是报错' })
  feishu.does(WANG, other, { to: '重新打开' })
  await looks()
  await until(async () => (await linesOf(claude)).length === 2)
  const back = (await heardBy(claude))[1]
  assert.ok(back.line.includes('退回来了') && back.line.includes(HANDS_OFF) && back.file.includes('第二步还是报错'), back.line)

  feishu.does(WANG, number, { to: '已修复' })
  await looks()
  await until(async () => (await linesOf(claude)).length === 3)
  assert.match((await linesOf(claude))[2], /把状态改成了 已修复/)

  for (let turn = 0; turn < 2; turn++) await looks()
  assert.equal((await linesOf(claude)).length, 3, 'nothing is there twice')
  assert.ok(!(await titlesOf(claude)).includes('别人的'))
})

test('直接开始修: what is given to them is begun, and what else happens is only told', async () => {
  const claude = await opens(LOGIN)
  await choose('修登录', { mode: 'fix' })
  await looks()
  const number = gives({ title: '登录报 500' })
  await looks()
  await until(async () => (await linesOf(claude)).length === 1)
  assert.ok((await linesOf(claude))[0].includes(BEGINS))
  feishu.does(WANG, number, { to: '已修复' })
  await looks()
  await until(async () => (await linesOf(claude)).length === 2)
  assert.ok((await linesOf(claude))[1].includes(HANDS_OFF))
})

test('a closed session is opened first; one that is at work gets nothing until it rests, and then one defect after the other', async () => {
  await choose('修登录')
  await looks()
  assert.equal(running.length, 0)
  gives({ title: '第一张' })
  await looks()
  const claude = await until(() => running.at(0))
  await until(async () => (await linesOf(claude)).length === 1)
  assert.deepEqual(host.callsOf('agent.resume'), [{ workspaceId: 'here', agent: 'claude', sessionId: LOGIN }])

  await claude.become('busy')
  gives({ title: '第二张' })
  gives({ title: '第三张', updatedAt: Date.now() + 1 }) // of two that came in the very same moment nobody knows which was first
  await looks()
  await new Promise((resolve) => setTimeout(resolve, 7_000)) // longer than what went in last counts
  assert.equal((await linesOf(claude)).length, 1)
  await claude.become('idle')
  await until(async () => (await linesOf(claude)).length === 2)
  await claude.become('busy')
  await new Promise((resolve) => setTimeout(resolve, 7_000))
  assert.equal((await linesOf(claude)).length, 2, 'the third one waits for the second')
  await claude.become('idle')
  await until(async () => (await linesOf(claude)).length === 3)
  assert.deepEqual(await titlesOf(claude), ['第一张', '第二张', '第三张'])
})

test('another session takes the place of the one before, and hears of it from then on; once it is turned off, neither does', async () => {
  const [login, forExport] = [await opens(LOGIN), await opens(EXPORT)]
  await choose('修登录')
  await looks()
  gives({ title: '给第一个' })
  await looks()
  await until(async () => (await linesOf(login)).length === 1)
  await choose('修导出')
  assert.equal((await told()).subs.filter(({ kind }) => kind === 'session').length, 1, 'one person has one session on an iteration')
  gives({ title: '给第二个' })
  await looks()
  await until(async () => (await linesOf(forExport)).length === 1)
  await set({ on: false })
  gives({ title: '谁也不给' })
  await new Promise((resolve) => setTimeout(resolve, 7_000))
  await set({ on: true })
  await looks()
  await looks()
  assert.deepEqual([await titlesOf(login), await titlesOf(forExport)], [['给第一个'], ['给第二个']], 'what happened while it was off is not told afterwards')
})

test('two people have a session of their own on the same iteration: each gets what is about them', async () => {
  const claude = await opens(LOGIN)
  const { code } = await worker.request('team.invite', { self: false })
  const zhou = new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '小周', code })).token })
  const theirs = computerOf(zhou, feishu, ZHOU)
  await zhou.call('POST', '/api/feishu/project/subs', { ...HERE, id: null, kind: 'session', name: '第一个迭代', link: '', edit: { place: 'place-of-zhou' } })
  await choose('修登录')
  await theirs.round()
  await looks()
  gives({ title: '小李的' })
  feishu.put({ title: '小周的', reporter: WANG, roles: { [FIXER]: [ZHOU] } })
  await theirs.round()
  await looks()
  await until(async () => (await linesOf(claude)).length === 1)
  assert.deepEqual(await titlesOf(claude), ['小李的'])
  const { news } = await theirs.mine()
  assert.deepEqual(news.map(({ change }: { change: { title: string } }) => change.title), ['小周的'])
  assert.deepEqual((await told()).subs.map(({ session }) => session?.title), ['修登录'], 'that 小周 has one is not said')
})

// The clock of the server goes on for good: this one stands last.
test('somebody only writes a comment, on one that was there before: that gets in with the next look, a minute later', async () => {
  const claude = await opens(LOGIN)
  const number = gives({ title: '早就有的', updatedAt: Date.now() - 3_600_000 })
  await choose('修登录')
  await looks()
  feishu.does(WANG, number, { comment: '这张什么时候改' })
  pass(60_000)
  await looks()
  await until(async () => (await linesOf(claude)).length === 1)
  const [{ line, file }] = await heardBy(claude)
  assert.ok(line.includes(' 有动静：小王 写了评论') && file.includes('早就有的') && line.includes(HANDS_OFF) && file.includes('这张什么时候改'), line)
})
