/**
 * People update their plugin when they like, and the team server is updated later: this plugin's worker has to work with
 * the server that is released. The released server runs as a program of its own, from the code in Git; the worker is the
 * one here, as Orca runs it.
 */
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { afterEach, assert, mockHost, type MockHost } from 'orca/testing'
import { ServerLink } from '../host/link.mjs'
import { startProgram } from '../server/test/team-server.mjs'
import { needsOlder, needsReleased, OLDER, RELEASED, releasedInto } from '../test/released.mjs'
import { startClaude } from '../test/stand-ins.mjs'
import type { Job, Shared, TakenOver, Work } from './protocol'
import * as main from './worker'
import { mountPlain, type PlainWorker } from './worker/testing'

/** What there are still servers of. */
const RELEASES = [[OLDER, needsOlder], [RELEASED, needsReleased]] as const
const SESSION = '11111111-2222-4333-8444-555555555555'
const run = promisify(execFile)

let root: string
/** The released server, as a program of its own. */
let released: Awaited<ReturnType<typeof startProgram>> | undefined
let server: string
let host: MockHost
let worker: PlainWorker
/** `web` is open as a workspace in her Orca; `sessions` is where Claude Code keeps the ones that began there. */
let ann: { home: string; web: string; sessions: string }

async function until<T>(check: () => Promise<T> | T, limit = 15_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + limit; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}`)
}

/** 安 has this plugin and joins a team whose server is that release. Without its commit in this copy of the repository there is nothing to try with: the test is skipped, and says so. */
async function begin(release: string) {
  root = mkdtempSync(path.join(tmpdir(), 'team-sessions-versions-'))
  await releasedInto(path.join(root, 'released'), release)
  released = await startProgram(path.join(root, 'released'), path.join(root, 'data'))
  server = released.address

  const [home, web] = [path.join(root, 'ann'), path.join(root, 'ann', 'web')]
  ann = { home, web, sessions: path.join(home, '.claude', 'projects', web.replace(/[^a-zA-Z0-9]/g, '-')) }
  for (const folder of [path.join(home, '.claude', 'sessions'), web, ann.sessions]) mkdirSync(folder, { recursive: true })
  const record = { type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd: ann.web, sessionId: SESSION, version: '1', message: { role: 'user', content: '修登录' } }
  writeFileSync(path.join(ann.sessions, `${SESSION}.jsonl`), `${JSON.stringify(record)}\n`)
  // The worker must not touch this person's own files.
  process.env.HOME = process.env.USERPROFILE = ann.home
  delete process.env.CLAUDE_CONFIG_DIR
  host = mockHost({
    results: {
      'secrets.protection': { status: 'unavailable' },
      'workspace.list': { truncated: false, workspaces: [{ id: 'here', kind: 'worktree', name: 'main', project: 'web', projectId: 'p', path: web, branch: 'main', hostId: 'local' }] },
      'agent.resume': { terminalId: 'resumed', started: true },
      'terminal.focus': { focused: true }
    }
  })
  worker = await mountPlain(main, { host })
  await worker.request('team.join', { server, name: '安', code: 'setup' })
}

afterEach(async () => {
  if (!released) return
  await worker.deactivate()
  await released.end()
  released = undefined
  rmSync(root, { recursive: true, force: true })
})

for (const [release, needed] of RELEASES) test(`with the released server (${release}), which cannot be asked whose a code is, a colleague’s code connects nothing until its owner is confirmed; “不是我” leaves no login behind`, needed, async () => {
  await begin(release)
  const bob = await colleague()
  const { id } = await bob.call('GET', '/api/me')
  const { code } = await worker.request('team.relogin', { userId: id })
  assert.equal(await worker.request('team.checkCode', { server, code }), null)
  await worker.request('team.leave')
  const { me, unsure } = await worker.request('team.join', { server, name: '丹', code })
  assert.deepEqual([me, unsure], [null, { name: '博', server, connect: true }])
  const after = await worker.request('team.settle', { isMine: false })
  assert.deepEqual([after.me, after.unsure], [null, undefined])
  assert.match(after.problem, /已经用掉了/)
  await until(() => !Object.keys(host.data().storage).some((name) => ['login', 'somebodys', 'left', 'unconnected'].includes(name)))
})

/** What the server calls 安's computer, once it is connected. */
const annsComputer = () => until(async () => (await worker.request('computers.list')).find(({ place, online }) => place === 'local' && online)?.hostId)

/** What became of something that takes long. */
async function jobDone(work: Work): Promise<Job> {
  const { id } = await worker.request('jobs.start', work)
  return until(async () => (await worker.request('jobs.list')).find((job) => job.id === id && job.state !== 'running'))
}

/** 博 joins somewhere else. */
async function colleague(): Promise<ServerLink> {
  const { code } = await worker.request('team.invite', { self: false })
  return new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '博', code })).token })
}

/** A session of his that the team may see. @returns what the server calls it */
async function sessionOf(bob: ServerLink): Promise<string> {
  const { id: hostId } = await bob.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const { id } = await bob.call('POST', '/api/sessions', { hostId, sourceId: 's', title: '博的', project: 'web', shared: true, access: { visibility: 'team', role: 'view' } })
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [{ id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '先跑测试' }] }, { id: 'j', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '【安】再试一次' }] }] })
  return id
}

test(`with the released server (${OLDER}), opening the panel lists everyone by name, and nothing it does not say`, needsOlder, async () => {
  await begin(OLDER)
  const id = await sessionOf(await colleague())
  const answer = await worker.answer('panel.open', { filter: { limit: 40 } })
  assert.ok(answer.ok && answer.value.team?.ok, JSON.stringify(answer))
  const { people, sessions } = answer.value.team.value
  assert.deepEqual(people.map(({ id: _, ...rest }) => rest).sort((a, b) => a.name.localeCompare(b.name)), [{ name: '博' }, { name: '安' }].sort((a, b) => a.name.localeCompare(b.name)))
  assert.deepEqual(sessions.map(({ title }) => title), ['博的'])
  assert.deepEqual(sessions.map(({ composer }) => composer), [{ kind: 'none', why: 'view' }], 'whether one may write into a session is said of it all the same')
  const { turns } = await worker.request('session.page', { id })
  assert.deepEqual(turns.map(({ text, by }) => [text, by?.name]), [['再试一次', '安'], ['先跑测试', undefined]], 'and a colleague’s session can be read, with who wrote what into it')
})

for (const [release, needed] of RELEASES) test(`with the released server (${release}), a session is shared as a job and is then in the lists`, needed, async () => {
  await begin(release)
  const hostId = await annsComputer()
  const ended = await jobDone({ kind: 'share', title: '修登录', hostId, sessionId: SESSION, access: { visibility: 'team', role: 'view', grants: [] } })
  assert.deepEqual([ended.state, ended.failure], ['done', undefined])
  const answer = await worker.answer('panel.open', { filter: { limit: 40 } })
  assert.ok(answer.ok && answer.value.team?.ok)
  assert.deepEqual(answer.value.team.value.sessions.map(({ title, mine }) => [title, mine]), [['修登录', true]])
  assert.deepEqual((await worker.request('computers.allSessions', { hostId })).sessions.map(({ title, visibility }) => [title, visibility]), [['修登录', 'team']])
  const details = await worker.request('session.get', { id: (ended.result as Shared).id! })
  assert.deepEqual(details?.grants, [])
})

for (const [release, needed] of RELEASES) test(`with the released server (${release}), a message to a closed session has this Orca open it, once, and is typed in: its owner's own, sent as a job, and then a colleague's`, needed, async () => {
  await begin(release)
  const { id } = await worker.finish('share', { hostId: await annsComputer(), sessionId: SESSION, access: { visibility: 'team', role: 'edit', grants: [] } })
  let claude: Awaited<ReturnType<typeof startClaude>> | undefined
  host.respond('agent.resume', async () => {
    claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'resumed' } })
    await claude.become('idle')
    return { terminalId: 'resumed', started: true }
  })
  const typed = async () => (await claude!.commands()).filter((what: string) => what.includes('【'))
  try {
    const own = await jobDone({ kind: 'say', title: '修登录', id: id!, text: '接着做', messageId: 'm1' })
    assert.deepEqual([own.state, own.result], ['done', { outcome: 'sent', why: '' }])
    assert.deepEqual(await typed(), ['send 【安】接着做'])
    await (await colleague()).call('POST', `/api/sessions/${id}/messages`, { text: '好了吗' })
    assert.deepEqual(await typed(), ['send 【博】好了吗'])
    assert.deepEqual(host.callsOf('agent.resume'), [{ workspaceId: 'here', agent: 'claude', sessionId: SESSION }])
  } finally {
    claude?.end()
  }
})

test(`with the released server (${OLDER}), a colleague's session is copied into a workspace as a job, and opened there`, needsOlder, async () => {
  await begin(OLDER)
  await annsComputer()
  const bob = await colleague()
  const id = await sessionOf(bob)
  const { state, result, failure } = await jobDone({ kind: 'takeOver', title: '博的', id, workspaceId: 'here' })
  const { place, ...came } = result as TakenOver
  assert.deepEqual([state, came, failure], ['done', { warnings: [], opened: 'terminal' }, undefined])
  const [{ sessionId, ...where }, ...more] = host.callsOf('agent.resume') as { sessionId: string }[]
  assert.deepEqual([where, more], [{ workspaceId: 'here', agent: 'claude' }, []])
  // What is said to the copy later has to find it.
  assert.ok(place && 'session' in place)
  assert.deepEqual(place.session, { workspaceId: 'here', agent: 'claude', sessionId })
  const copy = readFileSync(path.join(ann.sessions, `${sessionId}.jsonl`), 'utf8')
  for (const words of ['先跑测试', '再试一次', '这个会话接自 博']) assert.ok(copy.includes(words), words)
  assert.deepEqual((await bob.call('GET', `/api/sessions/${id}`)).visits.map(({ name, kind }: { name: string; kind: string }) => [name, kind]), [['安', 'takeover']], 'and its owner hears of it')
})

for (const [release, needed] of RELEASES) test(`with the released server (${release}), a computer that Orca reaches over SSH is connected: the plugin knows the program that this server hands out, and the terminal says nothing about a newer one`, needed, async () => {
  await begin(release)
  const box = path.join(root, 'box')
  mkdirSync(path.join(box, '.claude', 'projects'), { recursive: true })
  const env = { HOME: box, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin` }
  host.respond('workspace.list', { truncated: false, workspaces: [{ id: 'there', kind: 'worktree', name: 'fix', project: 'api', projectId: 'q', path: '/srv/api', branch: 'fix', hostId: 'ssh:box' }] })
  host.respond('terminal.close', { closed: true })
  let terminal: Promise<string> | undefined
  host.respond('terminal.create', ({ command }: { command: string }) => {
    terminal = new Promise((resolve) => execFile('sh', ['-c', command], { env }, (_error, output, errors) => resolve(output + errors)))
    return { terminalId: 'connecting' }
  })
  try {
    await worker.finish('connect', { place: 'ssh:box' })
    assert.equal(await terminal, '团队会话：这台电脑已经连上，可以关掉这个终端了。\n')
    assert.deepEqual((await worker.request('computers.list')).filter(({ place }) => place === 'ssh:box').map(({ online, outdated }) => [online, outdated]), [[true, false]])
  } finally {
    await run(process.execPath, [path.join(box, '.orca-team-sessions', 'host', 'main.mjs'), '--stop'], { env }).catch(() => {})
  }
})
