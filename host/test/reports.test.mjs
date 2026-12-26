/** What goes wrong is told to the team's server: once, without what is not to leave this computer, and in nobody's way. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { ServerError } from '../link.mjs'
import { nameOfCall } from '../reports/call-names.mjs'
import { CODES } from '../reports/codes.mjs'
import { Reports } from '../reports/reports.mjs'
import { MOST_STEPS, Steps } from '../reports/steps.mjs'
import { wentWrong, whyOf } from '../reports/why.mjs'
import { codeOk, REPORT } from '../report-words.mjs'

const [SECOND, MINUTE, HOUR] = [1_000, 60_000, 3_600_000]
const ANN = { server: 'https://team.example.com', token: 'ann' }
const AWAY = () => new ServerError(0, 'unreachable', '连不上服务器')

let root
beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'reports-')) })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

/** Lets go on what is ready. */
const settle = async () => { for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setImmediate(resolve)) }

/** The time, which the test moves on. */
function aClock(now = Date.UTC(2026, 11, 25, 6)) {
  let waiting = []
  const clock = {
    now: () => now,
    later(ms, work) {
      const one = { at: now + ms, work }
      waiting.push(one)
      return () => { waiting = waiting.filter((other) => other !== one) }
    },
    async tick(ms) {
      await settle()
      const end = now + ms
      for (;;) {
        const [next] = waiting.filter(({ at }) => at <= end).sort((one, other) => one.at - other.at)
        if (!next) break
        waiting = waiting.filter((one) => one !== next)
        now = Math.max(now, next.at)
        next.work()
        await settle()
      }
      now = end
    }
  }
  return clock
}

/** A team's server, as far as this needs one. `answers`: what it does with the next requests, in the place of taking them. */
function aServer({ features = ['reports'] } = {}) {
  const server = {
    features, taken: new Map(), requests: [], calls: [], isAway: false, answers: [],
    linkTo: (login) => ({
      async call(method, way, body) {
        server.calls.push(`${method} ${way}`)
        if (server.isAway) throw AWAY()
        if (way === '/api/features') return { features: server.features, off: [] }
        assert.equal(`${method} ${way}`, 'POST /api/reports')
        assert.ok(body.entries.length <= REPORT.entries && Buffer.byteLength(JSON.stringify(body)) <= REPORT.bytes, 'too much at once')
        server.requests.push({ login, ...structuredClone(body) })
        const answer = server.answers.shift()
        if (answer instanceof Error) throw answer
        if (answer) return answer
        for (const entry of body.entries) server.taken.set(entry.id, { ...entry, from: body.from })
        return { taken: body.entries.length }
      }
    }),
    all: () => [...server.taken.values()].filter(({ code }) => code !== 'env.now')
  }
  return server
}

const FILE = () => path.join(root, 'reports.json')
const reportsOf = (server, clock, more = {}) => new Reports({ where: 'worker', place: 'local', file: FILE(), now: clock.now, later: clock.later, linkTo: server.linkTo, ...more })

async function begun(more) {
  const [clock, server] = [aClock(), aServer()]
  const reports = reportsOf(server, clock, more)
  reports.begin(ANN)
  await clock.tick(2 * MINUTE)
  assert.deepEqual([...server.taken.values()].map(({ code }) => code), ['env.now'])
  return { clock, server, reports }
}

test('an error is there after three seconds, with what was done before it; anything else within a minute', async () => {
  const { clock, server, reports } = await begun()
  reports.step('link GET /api/me', 40, true)
  reports.line('没能读 /home/xiaoli/secret/a.txt：x', { what: '没能读会话的记录', error: Object.assign(new Error("ENOENT: no such file, open '/home/xiaoli/secret/a.txt'"), { code: 'ENOENT', syscall: 'open' }) })
  reports.line('已经好了')
  await clock.tick(3 * SECOND)
  const [error] = server.all()
  assert.equal(server.all().length, 1)
  assert.deepEqual([error.where, error.level, error.code, error.text, error.times], ['worker', 'error', 'log.line', '没能读会话的记录：open ENOENT', 1])
  assert.deepEqual(error.trail.map(({ what, ms, ok }) => [what, ms, ok]), [['link GET /api/me', 40, true]])
  assert.match(error.stack, /^at .*reports\.test\.mjs/)
  await clock.tick(MINUTE)
  const [, other] = server.all()
  assert.deepEqual([other.level, other.text, 'trail' in other], ['warn', '已经好了', false])
})

test('the same error within a minute is one with a number, and one that does not end is told of less and less often', async () => {
  const { clock, server, reports } = await begun()
  for (let time = 0; time < 200; time++) reports.line('同步出错')
  const wrong = () => wentWrong((line, about) => reports.line(line, about), '同步会话时出错', new ServerError(500, 'error', '服务器出错了'))
  for (let time = 0; time < 24 * 60 * 6; time++) {
    wrong()
    await clock.tick(10 * SECOND)
  }
  const [lines, errors] = [server.all().filter(({ text }) => text === '同步出错'), server.all().filter(({ level }) => level === 'error')]
  assert.deepEqual(lines.map(({ times }) => times), [200])
  assert.ok(errors.length < 40, `${errors.length} in a day`)
  await clock.tick(2 * HOUR)
  assert.equal(server.all().filter(({ level }) => level === 'error').reduce((sum, { times }) => sum + times, 0), 24 * 60 * 6)
})

test('an hour without a connection: all of it comes once the server is back, each once, and not more than fits', async () => {
  const { clock, server, reports } = await begun()
  server.isAway = true
  reports.connection('Orca', false, 'unreachable')
  for (let nth = 0; nth < 40; nth++) {
    reports.line(`第 ${nth} 种错`, { level: 'error' })
    await clock.tick(90 * SECOND)
  }
  const tried = server.calls.length
  assert.ok(tried < 60, `it was tried ${tried} times`)
  server.isAway = false
  reports.connection('Orca', true)
  await clock.tick(2 * MINUTE)
  const texts = server.all().map(({ text }) => text)
  for (let nth = 0; nth < 40; nth++) assert.equal(texts.filter((text) => text === `第 ${nth} 种错`).length, 1)
  const back = server.all().find(({ code }) => code === 'link.back')
  assert.equal(back.ms, 40 * 90 * SECOND)
  assert.equal(server.all().filter(({ code }) => code === 'link.lost').length, 1)
  await clock.tick(HOUR)
  assert.equal(server.requests.length, new Set(server.requests.flatMap(({ entries }) => entries.map(({ id }) => id))).size > 0 ? server.requests.length : 0)
  assert.equal(server.requests.flatMap(({ entries }) => entries).length, server.taken.size)
})

test('an answer that got lost: the same comes again under the same id, and what happened meanwhile is another one', async () => {
  const { clock, server, reports } = await begun()
  server.answers.push(AWAY())
  reports.line('出错了', { level: 'error' })
  await clock.tick(3 * SECOND)
  reports.line('出错了', { level: 'error' })
  await clock.tick(5 * MINUTE)
  const [first, second, third] = server.requests.slice(-3).map(({ entries }) => entries)
  assert.equal(first[0].id, second[0].id)
  assert.deepEqual([first[0].times, second[0].times], [1, 1])
  assert.deepEqual([third[0].times, third[0].id === first[0].id], [1, false])
})

test('no more is kept than a thousand, or a megabyte, and what only informs goes first', async () => {
  const { clock, server, reports } = await begun()
  server.isAway = true
  for (let nth = 0; nth < 300; nth++) reports.line(`说一声 第 ${nth} 次`, { level: 'info' })
  for (let nth = 0; nth < 900; nth++) reports.line(`错 第 ${nth} 次`, { level: 'error' })
  await clock.tick(MINUTE)
  assert.ok(readFileSync(FILE()).length < 1.2 * 1024 * 1024)
  server.isAway = false
  reports.lookAgain()
  await clock.tick(5 * MINUTE)
  const count = (level) => server.all().filter((one) => one.level === level).length
  assert.deepEqual([count('error'), count('info')], [900, 100])
  assert.ok(server.all().some(({ text }) => text === '说一声 第 299 次') && !server.all().some(({ text }) => text === '说一声 第 0 次'))
})

test('in no team nothing is kept and nothing is told, also not later', async () => {
  const [clock, server] = [aClock(), aServer()]
  const reports = reportsOf(server, clock)
  reports.end()
  reports.line('出错了', { level: 'error' })
  await clock.tick(HOUR)
  assert.deepEqual([server.calls, existsSync(FILE())], [[], false])
  reports.begin(ANN)
  await clock.tick(HOUR)
  assert.deepEqual(server.all(), [])
})

test('what went wrong before the login was read is told of once it is', async () => {
  const [clock, server] = [aClock(), aServer()]
  const reports = reportsOf(server, clock)
  reports.line('起来的时候出错', { level: 'error' })
  await clock.tick(5 * SECOND)
  reports.begin(ANN)
  await clock.tick(5 * SECOND)
  assert.deepEqual(server.all().map(({ text }) => text), ['起来的时候出错'])
})

test('whoever goes to another team, or leaves, takes nothing of it along', async () => {
  const { clock, server, reports } = await begun()
  server.isAway = true
  reports.step('link GET /api/me', 40, true)
  reports.line('在第一个团队里出的错', { level: 'error' })
  await clock.tick(MINUTE)
  assert.ok(existsSync(FILE()))
  reports.end()
  assert.equal(existsSync(FILE()), false)
  server.isAway = false
  reports.begin({ server: 'https://other.example.com', token: 'ann2' })
  reports.line('在第二个团队里出的错', { level: 'error' })
  await clock.tick(5 * MINUTE)
  assert.deepEqual(server.all().map(({ text, trail }) => [text, trail]), [['在第二个团队里出的错', undefined]])
  assert.ok(server.requests.slice(1).every(({ login }) => login.server === 'https://other.example.com'))
})

test('a program that ends keeps what it could not tell, and the next one does, as it was of the version of then', async () => {
  const clock = aClock()
  const server = aServer()
  const first = reportsOf(server, clock, { versions: async () => ({ plugin: '0.2.0-beta.7' }) })
  first.begin(ANN)
  await clock.tick(2 * MINUTE)
  first.line('正好在退出以前', { level: 'error' })
  first.stop()
  const next = reportsOf(server, clock, { versions: async () => ({ plugin: '0.2.0-beta.8' }) })
  next.begin(ANN)
  await clock.tick(2 * MINUTE)
  assert.deepEqual(server.all().map(({ text, from }) => [text, from.plugin]), [['正好在退出以前', '0.2.0-beta.7']])
  assert.equal(existsSync(FILE()), false)
})

test('what another login kept is not read', async () => {
  const clock = aClock()
  const server = aServer()
  writeFileSync(FILE(), JSON.stringify({ key: 'somebody', waiting: [{ entry: { id: 'x', level: 'error', code: 'log.line', text: '别人的' } }] }))
  reportsOf(server, clock).begin(ANN)
  await clock.tick(5 * MINUTE)
  assert.deepEqual(server.all(), [])
})

test('a file that is broken is as none', async () => {
  const clock = aClock()
  const server = aServer()
  for (const broken of ['', '{', 'null', '[]', '{"key":null,"waiting":[null,{"entry":null}]}', '{"key":null}']) {
    writeFileSync(FILE(), broken)
    const reports = reportsOf(server, clock)
    reports.begin(ANN)
    reports.line('还能报', { level: 'error' })
    await clock.tick(5 * MINUTE)
    reports.end()
  }
  assert.equal(server.all().length, 6)
})

test('a server from before this is asked once what it can do, and told nothing; once it was updated, it is', async () => {
  const [clock, server] = [aClock(), aServer({ features: ['queue'] })]
  const reports = reportsOf(server, clock)
  reports.begin(ANN)
  for (let nth = 0; nth < 50; nth++) {
    reports.line(`错 第 ${nth} 次`, { level: 'error' })
    await clock.tick(MINUTE)
  }
  assert.deepEqual([server.calls, existsSync(FILE())], [['GET /api/features'], false])
  server.features = ['reports']
  reports.lookAgain()
  reports.line('更新以后', { level: 'error' })
  await clock.tick(2 * MINUTE)
  assert.deepEqual([...server.taken.values()].map(({ text }) => text).sort(), ['启动', '更新以后'])
})

test('turned off while it runs, it is as one from before', async () => {
  const { clock, server, reports } = await begun()
  server.answers.push(new ServerError(404, 'no_route', '没有这个接口'))
  reports.line('错', { level: 'error' })
  await clock.tick(MINUTE)
  const { length } = server.calls
  reports.line('又错', { level: 'error' })
  await clock.tick(30 * MINUTE)
  assert.equal(server.calls.length, length)
})

test('a day that is full: nothing more is brought until then, and nothing twice', async () => {
  const { clock, server, reports } = await begun()
  server.answers.push({ taken: 0, until: clock.now() + 6 * HOUR })
  reports.line('错', { level: 'error' })
  await clock.tick(5 * HOUR)
  assert.equal(server.requests.length, 2)
  await clock.tick(2 * HOUR)
  assert.deepEqual([server.requests.length, server.all().length], [3, 1])
})

test('what the server does not want is not brought again, and does not hold up the rest', async () => {
  const { clock, server, reports } = await begun()
  server.answers.push(new ServerError(400, 'bad', '看不懂'))
  reports.line('看不懂的', { level: 'error' })
  await clock.tick(3 * SECOND)
  reports.line('看得懂的', { level: 'error' })
  await clock.tick(MINUTE)
  assert.deepEqual(server.all().map(({ text }) => text), ['看得懂的'])
})

test('what goes wrong with telling is told of nowhere', async () => {
  const { clock, server, reports } = await begun()
  server.isAway = true
  reports.line('错', { level: 'error' })
  await clock.tick(HOUR)
  server.isAway = false
  await clock.tick(HOUR)
  assert.deepEqual(server.all().map(({ text }) => text), ['错'])
})

test('nobody waits: with a server that never answers, a thousand lines take no time, and nothing is thrown', async () => {
  const clock = aClock()
  const reports = reportsOf({ linkTo: () => ({ call: () => new Promise(() => {}) }) }, clock)
  reports.begin(ANN)
  await clock.tick(2 * MINUTE)
  const began = performance.now()
  for (let nth = 0; nth < 1_000; nth++) reports.line(`没能问 Orca 会话 ${nth} 在不在聊天里：没有回音`, { what: `没能问 Orca 会话 ${nth} 在不在聊天里`, error: new Error('没有回音') })
  const ms = performance.now() - began
  assert.ok(ms < 2_000, `${ms} ms for a thousand different ones`)
  const again = performance.now()
  for (let nth = 0; nth < 10_000; nth++) reports.line('同一句')
  assert.ok(performance.now() - again < 1_000, 'the same one over and over')
  for (const odd of [undefined, null, 7, {}, Object.create(null), new Proxy({}, { get() { throw new Error('do not look') } })]) reports.line('怪的', { error: odd })
})

test('names of this computer that it has heard of are not told', async () => {
  const { clock, server, reports } = await begun()
  reports.knows(['acme-shop', '登录重构', undefined])
  reports.line('Workspace acme-shop has no 登录重构', { level: 'error' })
  await clock.tick(3 * SECOND)
  assert.equal(server.all()[0].text, 'Workspace 〈名字〉 has no 〈名字〉')
})

test('which versions there are is told at the beginning, and again when one is another', async () => {
  let codex = '0.180.0'
  const { clock, server, reports } = await begun({ versions: async () => ({ plugin: '0.2.0-beta.7', tools: { codex, meegle: '' } }) })
  const [first] = server.taken.values()
  assert.deepEqual([first.from.place, first.from.plugin, first.from.tools], ['local', '0.2.0-beta.7', { codex: '0.180.0' }])
  assert.match(first.from.computer, /^[0-9a-f]{16}$/)
  codex = '0.181.0'
  await clock.tick(20 * MINUTE)
  reports.line('错', { level: 'error' })
  await clock.tick(2 * MINUTE)
  const told = [...server.taken.values()].filter(({ code }) => code === 'env.now')
  assert.deepEqual(told.map(({ text, from }) => [text, from.tools.codex]), [['启动', '0.180.0'], ['有的版本变了', '0.181.0']])
})

test('a connection that is lost over and over is told of once until it is back', async () => {
  const { clock, server, reports } = await begun()
  for (let time = 0; time < 30; time++) {
    reports.connection('电脑', false, 'unreachable ECONNREFUSED')
    await clock.tick(5 * SECOND)
  }
  reports.connection('电脑', true)
  reports.connection('电脑', true)
  await clock.tick(2 * MINUTE)
  assert.deepEqual(server.all().map(({ code, text, ms }) => [code, text, ms]), [['link.lost', '电脑：unreachable ECONNREFUSED', undefined], ['link.back', '电脑', 150_000]])
})

test('of what was done, only the last fifty stay, and what is asked for all the time does not drive out the rest', () => {
  const steps = new Steps(() => 1)
  steps.add('panel.page skills')
  for (let time = 0; time < 500; time++) for (const name of ['panel.ask panel.open', 'panel.ask jobs.list']) steps.add(name, 20, true)
  steps.add('panel.ask skills.list', 30, false)
  assert.deepEqual(steps.list().map(({ what }) => what), ['panel.page skills', 'panel.ask panel.open', 'panel.ask jobs.list', 'panel.ask skills.list'])
  for (let time = 0; time < 200; time++) steps.add('panel.ask skills.list', 30, false)
  assert.equal(steps.list().filter(({ what }) => what === 'panel.ask skills.list').length, 4)
  for (let time = 0; time < 200; time++) steps.add(`panel.page ${time}`)
  assert.deepEqual([steps.list().length, steps.list()[0].what], [MOST_STEPS, 'panel.page 150'])
})

test('a request to the server is noted without what it is about', () => {
  const id = '0b8f2c1e-7d1c-4a55-9c0e-1d2f3a4b5c6d'
  assert.equal(nameOfCall('GET', `/api/sessions/${id}/items?after=3&q=%E5%AF%86`), 'GET /api/sessions/…/items')
  assert.equal(nameOfCall('POST', `/api/hosts/${id}/call`, { method: 'skills.list', params: { name: '小李的' } }), 'POST /api/hosts/…/call skills.list')
  assert.equal(nameOfCall('POST', `/api/hosts/${id}/call`, { method: '小李 的' }), 'POST /api/hosts/…/call')
  assert.equal(nameOfCall('PUT', '/api/my-computers/小李的笔记本/name'), 'PUT /api/my-computers/…/name')
})

test('of what the server or the system says only the code is told; anything else as it says it', () => {
  assert.equal(whyOf(new ServerError(403, 'forbidden', '小李没有让你改《登录重构》')), 'forbidden 403')
  assert.equal(whyOf(new ServerError(0, 'unreachable', '连不上服务器', Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))), 'unreachable ECONNREFUSED')
  assert.equal(whyOf(Object.assign(new Error("EPERM: operation not permitted, rename '/a' -> '/b'"), { code: 'EPERM', syscall: 'rename' })), 'rename EPERM')
  assert.equal(whyOf(new TypeError('x is not a function')), 'TypeError x is not a function')
  assert.equal(whyOf('words'), 'words')
  assert.equal(whyOf(new Error('no such workspace 小李 甲方/发薪 on branch 密送名单')), 'no such workspace 〈…〉 〈…〉/〈…〉 on branch 〈…〉')
  assert.equal(whyOf(new Error('orca repo add：退出码 1，它说的是 not_found')), 'orca repo add：退出码 1，它说的是 not_found')
  assert.equal(whyOf(new Error('Orca 没有及时回答')), 'Orca 没有及时回答')
})

/** A program that ends by `what`, as Orca's worker does (`likeOrca`), or as the program on another computer; and what it kept. */
function endsBy(what, likeOrca) {
  const program = `
    import { Reports, watchUncaught } from ${JSON.stringify(new URL('../reports/reports.mjs', import.meta.url).href)}
    ${likeOrca ? "for (const how of ['uncaughtException', 'unhandledRejection']) process.on(how, () => process.exit(7))" : ''}
    const reports = new Reports({ where: 'program', place: 'ssh', file: ${JSON.stringify(FILE())}, linkTo: () => ({ call: () => new Promise(() => {}) }) })
    reports.begin(${JSON.stringify(ANN)})
    watchUncaught(reports, 'program.uncaught')
    setTimeout(() => {}, 10_000)
    setTimeout(() => { ${what} }, 20)`
  rmSync(FILE(), { force: true })
  const { status } = spawnSync(process.execPath, ['--input-type=module', '-e', program], { timeout: 9_000 })
  const { waiting } = JSON.parse(readFileSync(FILE(), 'utf8'))
  return { status, kept: waiting.map(({ entry }) => entry).filter(({ code }) => code === 'program.uncaught').map(({ text }) => text) }
}
for (const [likeOrca, status] of [[true, 7], [false, 1]]) {
  test(`an error that nobody caught ends the program as before, and is told of when it runs again${likeOrca ? ', also where Orca ends it' : ''}`, () => {
    assert.deepEqual(endsBy("null.x", likeOrca), { status, kept: ["TypeError Cannot read properties of null (reading 〈…〉)"] })
    assert.deepEqual(endsBy("void Promise.reject(new Error('nobody waits'))", likeOrca), { status, kept: [`${likeOrca ? '没有人接的 Promise：' : ''}nobody waits`] })
  })
}

test('each kind has a name that the server takes', () => {
  for (const code of Object.keys(CODES)) assert.ok(codeOk(code), code)
})
