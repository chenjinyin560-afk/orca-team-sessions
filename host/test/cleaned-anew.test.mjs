/**
 * What this computer brought before is brought once more when the rules have changed by which it is cleaned: also a session in
 * which nothing was said since, a few at a time. And the title of a session, which no `.env` explains any more, against one
 * that its owner has changed. Reviews: Codex, accounts-fix, 4 and 1; Gemini, all agents, 6.
 */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { until } from '../../server/test/team-server.mjs'
import { ALL } from '../../test/agent-own.mjs'
import { put } from '../../test/agent-sample.mjs'
import { CLEANING } from '../clean.mjs'
import { isFilledIn } from '../left-out.mjs'
import { ServerError } from '../link.mjs'
import { A_LOOK_AROUND, agentComputer } from './agent-computer.mjs'

const it = await agentComputer()
const notesFile = () => path.join(it.home, '.orca-team-sessions', 'desktop.json')
const noted = () => JSON.parse(readFileSync(notesFile(), 'utf8')).known
const idOf = (nth) => `a0b2c3d4-0000-4000-8000-${String(nth).padStart(12, '0')}`
const begin = (nth, words) => {
  const session = ALL.claude.begin({ home: it.home, cwd: it.cwd, id: idOf(nth) })
  session.person(words)
  session.agent('好')
  return session
}
test('a session that nobody touched since an older program brought it is cleaned by the rules of now, with the keys that those know', async () => {
  const secret = 'Rt7-Qx81-Lm44-Zp90-Late01'
  const session = begin(1, `打印出来的是 ${secret}`)
  await it.start()
  const { sharedId } = await it.share(session.id)
  assert.equal((await it.read(sharedId))[0].includes(secret), true, 'nothing said so far that it is a key')
  await until(() => noted()[session.id]?.size > 0)
  await restarted((known) => {
    known[session.id].cleaned = CLEANING - 1
    put(path.join(it.home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: secret } }))
  })
  await until(async () => !(await it.read(sharedId))[0].includes(secret), 20_000)
  await until(async () => !(await it.seen(sharedId)).title.includes(secret), 20_000) // nor in the title, which is what was said first
  await until(() => noted()[session.id].cleaned === CLEANING)
  // What people did stays as it was written down, by a rule of the database itself, and so does what the session was called then.
  assert.equal(it.stored({ but: ['deeds'] }).includes(secret), false)
})

// Against: what was said was there without the password, and that was noted; Orca was closed before the title was. Nobody brought that any more.
test('the program ends between what was said and the title: after the next start the title is cleaned as well', async () => {
  const secret = 'Rt7-Qx81-Lm44-Zp90-Late02'
  const session = begin(3, `打印出来的是 ${secret}`)
  await it.start()
  const { sharedId } = await it.share(session.id)
  await until(() => noted()[session.id]?.cleaned === CLEANING)
  const { link } = it
  link.call = function (method, where, ...rest) {
    if (method === 'PUT' && where.endsWith('/state')) return Promise.reject(new ServerError(0, 'unreachable', '连不上服务器'))
    return Object.getPrototypeOf(this).call.call(this, method, where, ...rest)
  }
  await restarted((known) => {
    known[session.id].cleaned = CLEANING - 1
    put(path.join(it.home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: secret } }))
  })
  await until(async () => !(await it.read(sharedId))[0].includes(secret), 20_000)
  await sleep(1_000)
  assert.deepEqual([(await it.seen(sharedId)).title.includes(secret), noted()[session.id].cleaned], [true, CLEANING - 1])
  delete link.call
  await restarted(() => {})
  await until(async () => !(await it.seen(sharedId)).title.includes(secret), 20_000)
  await until(() => noted()[session.id].cleaned === CLEANING)
})

/** Starts the program anew; `change` happens while it does not run, and can change what it noted. */
async function restarted(change) {
  await it.end()
  const state = JSON.parse(readFileSync(notesFile(), 'utf8'))
  await change(state.known)
  writeFileSync(notesFile(), JSON.stringify(state))
  it.link.uploads = []
  await it.start()
}

test('with many of them, three come each time that it looks, and one in which something was said does not wait for them', async () => {
  const many = Array.from({ length: 8 }, (_, nth) => begin(10 + nth, `第 ${nth} 个会话`))
  await it.start()
  const shared = new Map()
  for (const { id } of many) shared.set(id, (await it.share(id)).sharedId)
  await until(() => many.every(({ id }) => noted()[id]?.size > 0))
  await restarted((known) => {
    for (const one of Object.values(known)) one.cleaned = CLEANING - 1
    many[7].person('刚说的')
  })
  const brought = () => new Set(it.link.uploads.filter(({ method, where }) => method === 'PUT' && where.endsWith('/items')).map(({ where }) => where.split('/')[3]))
  await until(async () => (await it.read(shared.get(many[7].id))).at(-1) === 'user: 刚说的')
  assert.ok(brought().size <= 4, `at first: ${brought().size}`)
  await until(() => brought().size === many.length, 40_000)
  await sleep(A_LOOK_AROUND)
  assert.equal(it.link.uploads.filter(({ method, where }) => method === 'PUT' && where.endsWith('/items')).length, many.length, 'each once')
})

const HIDDEN = '[REDACTED:env:TITLE_PASSWORD]'
test('a title with a password at its end that only the .env told stays without it when that is gone; a new name comes through, also one that begins alike', async () => {
  const password = 'correct horse 9 battery'
  const session = begin(2, '看看部署')
  writeFileSync(path.join(it.cwd, '.env'), `TITLE_PASSWORD="${password}"\n`)
  session.named(`部署口令 ${password}`)
  await it.start()
  const { sharedId } = await it.share(session.id)
  const title = async () => (await it.seen(sharedId)).title
  await until(async () => (await title()) === `部署口令 ${HIDDEN}`)
  await until(() => noted()[session.id]?.called)
  assert.equal(JSON.stringify(noted()).includes('correct horse'), false, 'what is noted of the title does not say it')

  writeFileSync(path.join(it.cwd, '.env'), '')
  await restarted((known) => { known[session.id].cleaned = CLEANING - 1 })
  await until(() => noted()[session.id].cleaned === CLEANING, 20_000)
  await sleep(2_500)
  assert.equal(await title(), `部署口令 ${HIDDEN}`)

  session.named('部署口令 换到新的地方了')
  await until(async () => (await title()) === '部署口令 换到新的地方了', 20_000)
  session.named('线上发布的步骤')
  await until(async () => (await title()) === '线上发布的步骤', 20_000)
})

test('a name that was given while the program did not run comes through as well', async () => {
  const session = begin(3, '看看部署')
  writeFileSync(path.join(it.cwd, '.env'), 'TITLE_PASSWORD="correct horse 9 battery"\n')
  session.named('部署口令 correct horse 9 battery')
  await it.start()
  const { sharedId } = await it.share(session.id)
  await until(() => noted()[session.id]?.called)
  await restarted(() => session.named('部署口令 在密码库里'))
  await until(async () => (await it.seen(sharedId)).title === '部署口令 在密码库里', 20_000)
})

test('whether a title is the one from before with something else in the place of a password', () => {
  const [one, other] = ['[REDACTED:env:A]', '[REDACTED:env:B]']
  const cases = [
    ['部署 correct horse 9', `部署 ${one}`, true], ['部署 s3cretpw-1', `部署 ${one}`, true], ['部署 线上发布的八个步骤', `部署 ${one}`, true],
    ['s3cretpw-1', one, true], ['短', one, false], ['部署 ab', `部署 ${one}`, false], ['别的名字', `部署 ${one}`, false],
    ['用 s3cretpw-1 连', `用 ${one} 连`, true], ['用 自己的账号来连', `用 ${one} 登录`, false],
    ['s3cretpw-1 和 s3cretpw-2 都行', `${one} 和 ${other} 都行`, true], [`部署 ${one}`, `部署 ${one}`, false], ['部署', '部署', false]
  ]
  for (const [title, known, is] of cases) assert.equal(isFilledIn(title, known), is, `${title} | ${known}`)
})
