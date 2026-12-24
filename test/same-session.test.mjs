/**
 * One session on two computers of the same person, with real programs: a home folder that was copied
 * to another computer, and one that several computers share.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { appendFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { connectCommand } from '../host/connect-command.mjs'
import { ServerLink } from '../host/link.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'
import { startClaude } from './stand-ins.mjs'

const run = promisify(execFile)
const SOURCE = '11111111-2222-4333-8444-555555555555'
/** Computers look every five seconds for sessions that changed. */
const A_LOOK_AROUND = 6_500
let root
let app
let server
let ann
let bob
let computers
let claudes

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'team-same-session-'))
  app = createApp({ store: new Store(':memory:'), setupCode: 'setup', log: console.error })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${app.server.address().port}`
  const join = async (name, code) => new ServerLink({ server, token: (await new ServerLink({ server }).call('POST', '/api/join', { name, code })).token })
  ann = await join('ann', 'setup')
  bob = await join('bob', (await ann.call('POST', '/api/invites')).code)
  ;[computers, claudes] = [[], []]
})

afterEach(async () => {
  await Promise.allSettled(computers.map((computer) => computer.stop()))
  for (const claude of claudes) claude.end()
  await app.stop()
  await rm(root, { recursive: true, force: true })
})

/** Whether no program runs that was started from this file. */
const isGone = (file) => run('pgrep', ['-f', file]).then(() => false, () => true)

/** A computer of ann's. With `filesOf`, its session files are the ones of that other computer. */
async function computer(name, { filesOf } = {}) {
  const home = path.join(root, name, 'home')
  const env = { HOME: home, PATH: process.env.PATH }
  const projects = path.join(home, '.claude', 'projects')
  await mkdir(path.join(home, '.claude', 'sessions'), { recursive: true })
  if (filesOf) await symlink(filesOf.projects, projects)
  else await mkdir(path.join(projects, '-web'), { recursive: true })
  const place = `ssh:${name}`
  const one = {
    name, projects,
    connect: async () => {
      const { code } = await ann.call('POST', '/api/host-codes')
      await run('sh', ['-c', connectCommand(server, code, place)], { env })
      one.id = await until(async () => (await ann.call('GET', '/api/hosts')).find((host) => host.place === place && host.online)?.id)
    },
    stop: async () => {
      await run(process.execPath, [path.join(home, '.orca-team-sessions', 'host', 'main.mjs'), '--stop'], { env })
      await until(async () => !(await ann.call('GET', '/api/hosts')).some(({ id, online }) => online && id === one.id))
      await until(() => isGone(path.join(home, '.orca-team-sessions', 'host', 'main.mjs'))) // until then it can write to its folder
    },
    /** Its program stands still, as when that computer is busy, until `resume`. */
    pause: () => run('pkill', ['-STOP', '-f', path.join(home, '.orca-team-sessions', 'host', 'main.mjs')]),
    resume: () => run('pkill', ['-CONT', '-f', path.join(home, '.orca-team-sessions', 'host', 'main.mjs')]),
    write: (...lines) => appendFile(path.join(projects, '-web', `${SOURCE}.jsonl`), lines.join('')),
    openClaude: async () => {
      const claude = await startClaude({ root: path.join(root, name), home, sessionId: SOURCE, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: `chat on ${name}` }, startedByOrca: true })
      claudes.push(claude)
      await claude.become('idle')
      return claude
    }
  }
  computers.push(one)
  return one
}

/** The record of what ann says after `after`; its name is what she says. */
function said(words, after = null) {
  return `${JSON.stringify({
    parentUuid: after, isSidechain: false, type: 'user', message: { role: 'user', content: words }, uuid: words,
    timestamp: new Date().toISOString(), cwd: root, sessionId: SOURCE, version: '1'
  })}\n`
}

async function until(check, limit = 20_000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(100)) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen within ${limit} ms: ${check}`)
}

const share = async (from) => (await ann.call('POST', `/api/hosts/${from.id}/call`, { method: 'share', params: { sessionId: SOURCE, access: { visibility: 'team', role: 'edit' } } })).value.sharedId
/** What bob reads, whether it is open, and which computer his messages go to. */
async function seen(id) {
  const texts = (await bob.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text).join()
  const { state, hostId } = await ann.call('GET', `/api/sessions/${id}`)
  return `${texts} ${state} ${computers.find((one) => one.id === hostId)?.name}`
}
const isSeen = (id, expected) => until(async () => await seen(id) === expected).catch(async () => assert.equal(await seen(id), expected))
async function staysSeen(id, expected, time = A_LOOK_AROUND) {
  for (const end = Date.now() + time; Date.now() < end; await sleep(100)) assert.equal(await seen(id), expected)
}
async function reaches(id, claude, text) {
  await bob.call('POST', `/api/sessions/${id}/messages`, { text })
  assert.equal((await claude.heard())[5], `【bob】${text}`)
}

test('an older copy on another computer changes nothing; whichever computer ann speaks on last counts', async () => {
  const [desk, laptop] = [await computer('desk'), await computer('laptop')]
  const first = said('一')
  await desk.write(first, said('二', '一'), said('三', '二'))
  await laptop.write(first)
  const onDesk = await desk.openClaude()
  await desk.connect()
  const id = await share(desk)
  await isSeen(id, '一,二,三 idle desk')
  await laptop.connect()
  await staysSeen(id, '一,二,三 idle desk')
  assert.equal(await share(laptop), id, 'shared from there, it is the same session')
  await staysSeen(id, '一,二,三 idle desk')
  const { value: onLaptops } = await ann.call('POST', `/api/hosts/${laptop.id}/call`, { method: 'sessions.list' })
  assert.deepEqual(onLaptops.map(({ id: sourceId, sharedId }) => [sourceId, sharedId]), [[SOURCE, id]], 'ann sees there, too, that it is shared')
  await reaches(id, onDesk, '在吗')

  const onLaptop = await laptop.openClaude()
  await staysSeen(id, '一,二,三 idle desk')
  await laptop.write(said('四', '一'))
  await isSeen(id, '一,四 idle laptop')
  await reaches(id, onLaptop, '换电脑了？')
  await onDesk.become('busy')
  await staysSeen(id, '一,四 idle laptop')

  await desk.write(said('五', '三'))
  await isSeen(id, '一,二,三,五 working desk')
  await onLaptop.become('waiting')
  await staysSeen(id, '一,二,三,五 working desk')
})

test('what was said on a computer that was away counts once it is back, though Claude is closed there', async () => {
  const [desk, laptop] = [await computer('desk'), await computer('laptop')]
  const first = said('一')
  await desk.write(first)
  await desk.openClaude()
  await desk.connect()
  const id = await share(desk)
  await laptop.write(first, said('路上说的', '一'))
  await laptop.connect()
  await isSeen(id, '一,路上说的 closed laptop')
})

test('computers that share a home folder leave a session to the one it is open on', async () => {
  const box = await computer('box')
  await box.write(said('一'))
  const twin = await computer('twin', { filesOf: box })
  const onBox = await box.openClaude()
  await box.connect()
  const id = await share(box)
  await isSeen(id, '一 idle box')
  await twin.connect()
  await staysSeen(id, '一 idle box')
  const holders = new Set()
  let last = '一'
  for (let at = 0; at < 20; at++) {
    await box.write(said(`话${at}`, last))
    last = `话${at}`
    await sleep(600)
    const { state, hostId } = await ann.call('GET', `/api/sessions/${id}`)
    holders.add(`${state} ${hostId === box.id ? 'box' : 'twin'}`)
  }
  assert.deepEqual([...holders], ['idle box'], 'all the time that somebody talks there')
  const all = `一,${Array.from({ length: 20 }, (_, at) => `话${at}`).join()} idle box`
  await isSeen(id, all)
  await staysSeen(id, all)
  await reaches(id, onBox, '在吗')

  onBox.end()
  const onTwin = await twin.openClaude()
  await until(async () => (await seen(id)).endsWith(' idle twin'))
  await reaches(id, onTwin, '还在吗')
})

test('a session that is opened on another computer before the first one says that it was closed there is followed all the same', async () => {
  const box = await computer('box')
  await box.write(said('一'))
  const twin = await computer('twin', { filesOf: box })
  const onBox = await box.openClaude()
  await box.connect()
  const id = await share(box)
  await twin.connect()
  await staysSeen(id, '一 idle box')
  await box.pause()
  onBox.end()
  const onTwin = await twin.openClaude()
  await staysSeen(id, '一 idle box')
  await box.resume()
  await isSeen(id, '一 idle twin')
  await reaches(id, onTwin, '在这边吗')

  const again = await box.openClaude()
  await staysSeen(id, '一 idle twin')
  onTwin.end()
  await isSeen(id, '一 idle box')
  await reaches(id, again, '回来了？')
})

test('another computer with the same content takes a session on while the first one is away', async () => {
  const [desk, laptop] = [await computer('desk'), await computer('laptop')]
  const both = [said('一'), said('二', '一')]
  await Promise.all([desk, laptop].map((one) => one.write(...both)))
  const onDesk = await desk.openClaude()
  await desk.connect()
  const id = await share(desk)
  await laptop.connect()
  await staysSeen(id, '一,二 idle desk')
  await desk.stop()
  await isSeen(id, '一,二 closed laptop')
  await desk.connect()
  await isSeen(id, '一,二 idle desk')
  await reaches(id, onDesk, '回来了？')
})
