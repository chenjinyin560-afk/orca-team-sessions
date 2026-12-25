/**
 * Joining with a code that is a login of somebody else: the worker as Orca runs it, against a real team server, and against
 * one that cannot be asked yet. Reviews: Codex, accounts, 3 (by a code that was pasted by mistake this computer was connected
 * in a colleague's name, before anybody was asked); Codex, accounts-fix, 2 (the colleague was signed out everywhere though the
 * answer was “不是我”).
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, mockHost, test, type MockHost } from 'orca/testing'
import { ServerLink } from '../host/link.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'
import * as main from './worker'
import { mountPlain, type PlainWorker } from './worker/testing'

type Member = ServerLink & { user: { id: string; name: string } }

let root: string
let app: ReturnType<typeof createApp>
let server: string
let host: MockHost
let worker: PlainWorker
/** 安 looks after the team; 博 is a colleague who is signed in on a computer of his own. Neither is whoever sits here. */
let ann: Member
let bob: Member
const { fetch } = globalThis

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'team-sessions-whose-'))
  mkdirSync(path.join(root, '.claude', 'projects'), { recursive: true })
  // The worker must not touch this person's own files.
  process.env.HOME = process.env.USERPROFILE = root
  delete process.env.CLAUDE_CONFIG_DIR
  app = createApp({ store: new Store(':memory:'), setupCode: 'setup' })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  ann = await member('安', 'setup')
  bob = await member('博', await invitation())
  host = mockHost({ results: { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': { truncated: false, workspaces: [] } } })
  worker = await mountPlain(main, { host })
})

afterEach(async () => {
  await worker.deactivate()
  globalThis.fetch = fetch
  await app.stop()
  rmSync(root, { recursive: true, force: true })
})

async function member(name: string, code: string): Promise<Member> {
  const { token } = await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name, code })
  const link = new ServerLink({ server, token })
  return Object.assign(link, { user: await link.call('GET', '/api/me') })
}
const invitation = async (): Promise<string> => (await ann.call('POST', '/api/invites', {})).code
/** What 安 makes for a colleague who lost their login: whoever uses it is that colleague, and is signed out everywhere else. */
const loginFor = async (who: Member): Promise<string> => (await ann.call('POST', `/api/users/${who.user.id}/relogin`)).code
const isSignedIn = (who: ServerLink): Promise<boolean> => who.call('GET', '/api/me').then(() => true, () => false)

const status = () => worker.request('team.status')
const join = (code: string, name: string, how: { as?: string; connect?: boolean } = {}) => worker.request('team.join', { server, name, code, ...how })
const settle = (isMine: boolean) => worker.request('team.settle', { isMine })
const refusalOf = (work: Promise<unknown>) => work.then(() => '', (error: Error) => error.message)
/** But for the signs by which this Orca is told from another one, which say nothing of anybody. */
const kept = () => Object.keys(host.data().storage).filter((name) => name !== 'agent-drafts orca')
/** Whether the server has this computer: from then on sessions of it are read. */
const isConnected = async () => (await worker.request('computers.list')).some(({ place, online }) => place === 'local' && online)

/** From here on the server is one from before, which has no answer to whose a code is. */
function isFromBefore(): void {
  globalThis.fetch = ((url: string, how: RequestInit) => fetch(url.replace('/api/join/whose', '/api/not-there-yet'), how)) as typeof globalThis.fetch
}

async function restart(): Promise<void> {
  await worker.deactivate()
  worker = await mountPlain(main, { host })
}

async function until<T>(check: () => Promise<T> | T): Promise<NonNullable<T>> {
  for (const end = Date.now() + 8_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}`)
}

test('a colleague’s code with another name: they are asked first, and until then nothing is done with it', async () => {
  const { me, unsure, problem } = await join(await loginFor(bob), '丹')
  assert.deepEqual([me, unsure, problem], [null, { name: '博', server, connect: true }, ''], 'and the panel is not given the code')
  assert.equal(await isSignedIn(bob), true, 'the colleague works on')
  assert.deepEqual(kept(), [], 'nothing of it is on this computer')
  await restart()
  assert.equal((await status()).unsure, undefined, 'whoever closes Orca instead has said nothing, and nothing is asked again')
  assert.equal(await isSignedIn(bob), true)
})

test('if it is not theirs, the code stays good for the one whose it is, and they are told what to do', async () => {
  const code = await loginFor(bob)
  await join(code, '丹')
  const { me, unsure, problem } = await settle(false)
  assert.deepEqual([me, unsure], [null, undefined])
  assert.match(problem, /^没有登录成 博，那个码还能用。.*贴错了/)
  assert.deepEqual([await isSignedIn(bob), kept()], [true, []])
  assert.equal((await member('博', code)).user.id, bob.user.id, '博 uses it himself after that')
})

test('if it is theirs, they are signed in, and only then is this computer connected', async () => {
  await join(await loginFor(bob), '小博')
  assert.equal(await isConnected().catch(() => false), false)
  const { me, unsure } = await settle(true)
  assert.deepEqual([me?.id, me?.name, unsure], [bob.user.id, '博', undefined], 'by the name that they have in the team')
  await until(isConnected)
  assert.deepEqual([await isSignedIn(bob), kept()], [false, ['login']], 'what they had before ends with that, as they were told')
  await settle(false)
  assert.equal((await status()).me?.name, '博', 'a second press on another button changes nothing any more')
})

test('who wanted to join without connecting this computer is asked with that in mind, and it is not connected after a yes either', async () => {
  assert.equal((await join(await loginFor(bob), '小博', { connect: false })).unsure?.connect, false)
  const { me, connects } = await settle(true)
  assert.deepEqual([me?.name, connects, kept()], ['博', false, ['unconnected']])
})

test('nobody is asked who gave their own name, or has said already whose it is', async () => {
  const code = await loginFor(bob)
  assert.equal((await join(code, ' 博 ')).me?.id, bob.user.id)
  await worker.request('team.leave')

  const again = await loginFor(bob)
  const whose = await worker.request('team.checkCode', { server, code: again })
  assert.deepEqual(whose, { id: bob.user.id, name: '博' })
  assert.equal((await join(again, '', { as: whose!.id })).me?.id, bob.user.id)
  assert.equal(await worker.request('team.checkCode', { server, code: await invitation() }), null, 'an invitation is nobody’s')
})

test('what they said about one code does not count for the next: that one is asked about by its own name', async () => {
  const cat = await member('晨', await invitation())
  const { me, unsure } = await join(await loginFor(cat), '博', { as: bob.user.id })
  assert.deepEqual([me, unsure?.name], [null, '晨'])
  assert.equal(await isSignedIn(cat), true)
})

test('a code that ends while they are asked is refused in words of its own, and signs nobody in', async () => {
  const code = await loginFor(bob)
  await join(code, '小博')
  const other = await member('小博', code) // it works once, and by now another Orca has used it
  assert.match(await refusalOf(settle(true)), /^这个码不能用/)
  assert.deepEqual([(await status()).me, kept(), await isSignedIn(other)], [null, [], true])
  await settle(false)
  assert.equal((await status()).unsure, undefined, 'and they get out of the question')
})

test('a server from before says whose it is only by signing in: nothing of this computer is read until they say that it is theirs, also after Orca was closed', async () => {
  isFromBefore()
  assert.equal(await worker.request('team.checkCode', { server, code: await loginFor(bob) }), null, 'the panel gets no name to show')
  const { me, unsure } = await join(await loginFor(bob), '小博')
  assert.deepEqual([me, unsure], [null, { name: '博', server, connect: true }])
  assert.deepEqual(kept(), ['somebodys'], 'the plugin from before, put back, finds no login that it would connect with')
  await restart()
  assert.deepEqual(await until(async () => (await status()).unsure), { name: '博', server, connect: true })
  assert.deepEqual((await bobsComputers()), [], 'nothing has been connected in his name')
  await settle(true)
  await until(isConnected)
  assert.deepEqual([(await status()).me?.name, kept()], ['博', ['login']])
})

/** What the server knows of computers of 博. He is signed out by then, so the login that is kept here is asked. */
async function bobsComputers(): Promise<unknown[]> {
  const { login } = JSON.parse(host.data().storage.somebodys as string) as { login: { token: string } }
  return new ServerLink({ server, token: login.token }).call('GET', '/api/hosts')
}

test('with such a server, a login that is not theirs ends there too, and they are told that the code is used up', async () => {
  isFromBefore()
  await join(await loginFor(bob), '丹')
  const { login } = JSON.parse(host.data().storage.somebodys as string) as { login: { token: string } }
  const { me, unsure, problem } = await settle(false)
  assert.deepEqual([me, unsure], [null, undefined])
  assert.match(problem, /^已经退出 博 的登录，.*一个都没有读。.*已经用掉了.*再生成一个/)
  await until(async () => !(await isSignedIn(new ServerLink({ server, token: login.token }))))
  await until(() => kept().length === 0)
})

test('with such a server, who gives the name that the code is for, or is new, is in at once as before', async () => {
  isFromBefore()
  assert.equal((await join(await loginFor(bob), '博')).me?.name, '博')
  await worker.request('team.leave')
  assert.equal((await join(await invitation(), '丹')).me?.name, '丹')
  await until(isConnected)
})
