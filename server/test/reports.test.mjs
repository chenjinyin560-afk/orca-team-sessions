/** What went wrong at people's computers and at the server: who may report and read it, what is kept of it, and that nothing else suffers when it cannot be kept. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { idForReport, REPORT } from '../../host/report-words.mjs'
import { needsOlder as needsReleased } from '../../test/released.mjs'
import { now, pass } from '../clock.mjs'
import { createKept } from '../reports/kept.mjs'
import { releasedServer } from './released-server.mjs'
import { removeMember } from './removing.mjs'
import { refused, startProgram, teamServer } from './team-server.mjs'

const [MINUTE, DAY] = [60_000, 86_400_000]
/** What the server wrote into its own log. */
let printed = []
const team = teamServer({ log: (line) => printed.push(line) }, { started: false })
const old = releasedServer(team)
const run = promisify(execFile)
const from = { place: 'local', computer: 'a1b2c3d4e5f60718', plugin: '0.2.0-beta.7', program: 3, orca: '1.4.320', os: 'win32 x64 10.0', tools: { claude: '2.1.358', codex: '0.180.0' } }
const entry = (id, about) => ({ id, at: now() - 1_000, where: 'panel', level: 'error', code: 'panel.draw', text: '画不出来', stack: '', times: 1, trail: [], ...about })
const report = (person, entries, about = from) => person.call('POST', '/api/reports', { from: about, entries })
const read = async (person, query = '') => (await person.call('GET', `/api/reports?${query}`)).reports
/** Without what the server says of itself. */
const ofPeople = async (person, query = '') => (await read(person, query)).filter(({ where }) => where !== 'server')
const invite = async (admin) => (await admin.call('POST', '/api/invites')).code
const file = () => path.join(team.folder, 'reports.db')
/** The command, run next to the server of this test. */
const look = (...how) => run(process.execPath, [fileURLToPath(new URL('../reports.mjs', import.meta.url)), ...how], { env: { DATA: team.folder, TZ: 'Asia/Shanghai' } })

/** The team server, with 小李 who runs it and 小王. */
async function together() {
  printed = []
  await team.start()
  const li = await team.join('小李', 'setup')
  return { li, wang: await team.join('小王', await invite(li)) }
}

test('what a plugin reports is there with all that helps to find it, and the same one brought again is not there twice', async () => {
  const { li, wang } = await together()
  const at = now() - 5_000
  const trail = [{ at: at - 200, what: 'panel.page skills' }, { at: at - 100, what: 'GET /api/skills', ms: 5_200, ok: false }]
  const one = entry('one', { at, text: 'TypeError: x is not a function', stack: 'TypeError: x\n    at draw (/srv/a/src/view/page.ts:12:3)', times: 3, ms: 5_200, trail })
  assert.deepEqual(await report(wang, [one, entry('two')]), { taken: 2 })
  assert.deepEqual(await report(wang, [one, entry('three')]), { taken: 1 }, 'as when the answer to the first time got lost')
  const reports = await ofPeople(li)
  assert.deepEqual(reports.map(({ id }) => id), ['three', 'two', 'one'], 'the newest first')
  const { seq, came, ...rest } = reports[2]
  assert.ok(seq > 0 && came >= at)
  assert.deepEqual(rest, { id: 'one', person: { id: wang.user.id, name: '小王' }, at, where: 'panel', level: 'error', code: 'panel.draw', text: 'TypeError: x is not a function', stack: 'at draw (src/view/page.ts:12:3)', times: 3, ms: 5_200, trail, from })
  assert.deepEqual(await report(li, [entry('one')]), { taken: 1 }, 'somebody else can have the same id')
})

test('everybody reads what came from their own computers, administrators all of it, and the login of a computer behind SSH nothing', async () => {
  const { li, wang } = await together()
  const remote = await team.computer(wang, '开发机')
  await report(li, [entry('of-li')])
  await report(wang, [entry('of-wang', { code: 'panel.slow', level: 'warn' })])
  await report(remote, [entry('of-remote', { where: 'program', code: 'link.lost' })], { ...from, place: 'ssh', plugin: '0.2.0-beta.6' })
  const ids = async (person, query) => (await ofPeople(person, query)).map(({ id }) => id)
  assert.deepEqual(await ids(li), ['of-remote', 'of-wang', 'of-li'])
  assert.deepEqual(await ids(wang), ['of-remote', 'of-wang'])
  assert.deepEqual(await ids(wang, `person=${li.user.id}`), ['of-remote', 'of-wang'], 'also when they ask for somebody else')
  assert.deepEqual(await read(wang, 'where=server'), [], 'nor what the server says of itself')
  await assert.rejects(remote.call('GET', '/api/reports'), refused('forbidden'))
  await assert.rejects(team.guest().call('POST', '/api/reports', { entries: [] }), refused('signed_out'))

  assert.deepEqual([await ids(li, `person=${wang.user.id}`), await ids(li, 'level=warn'), await ids(li, 'code=link.lost'), await ids(li, 'where=program'), await ids(li, 'plugin=0.2.0-beta.6'), await ids(li, `since=${now() + MINUTE}`)],
    [['of-remote', 'of-wang'], ['of-wang'], ['of-remote'], ['of-remote'], ['of-remote'], []])
  const page = await li.call('GET', '/api/reports?where=panel&limit=1')
  assert.deepEqual([page.reports.map(({ id }) => id), page.next], [['of-wang'], page.reports[0].seq])
  assert.deepEqual(await li.call('GET', `/api/reports?where=panel&limit=1&before=${page.next}`).then(({ reports, next }) => [reports.map(({ id }) => id), next]), [['of-li'], null])
  assert.equal((await li.call('GET', '/api/reports?limit=-1&since=x&before=1.5')).reports.length, 4, 'what is no number counts like nothing')
})

test('the server takes out once more what must not be in a report, whatever the plugin did', async () => {
  const { li, wang } = await together()
  const session = '0d1f3c52-6f0e-4b7a-9c1d-2f8e5a7b9c10'
  await report(wang, [entry('dirty', {
    text: `会话 ${session} 的「修登录」：密码：hunter2secret，写信给 wang@example.com`,
    stack: 'Error: 客户名单\n    at open (C:\\Users\\wang\\客户\\src\\worker.ts:1:2)\n  客户名单',
    trail: [{ at: now(), what: `GET /api/sessions/${session}/items?search=客户` }, { at: now(), what: '打开 /home/wang/客户/a.md', extra: '客户' }], secret: '客户'
  })], { ...from, os: 'linux 〈客户〉', orca: '客户', computer: '客户', place: '客户', tools: { claude: '2.1.358', '客户': '1' }, extra: '客户' })
  const [{ text, stack, trail, from: origin }] = await ofPeople(li)
  assert.deepEqual({ text, stack, trail: trail.map(({ what }) => what), origin }, {
    text: `会话 ${idForReport(session)} 的〈…〉：密码：[REDACTED:password]，写信给 〈邮箱〉`, stack: 'at open (src/worker.ts:1:2)',
    trail: [`GET /api/sessions/${idForReport(session)}/items?…`, '打开 〈路径〉'],
    origin: { ...from, place: '', computer: '', orca: '', os: 'linux', tools: { claude: '2.1.358' } }
  })
  const kept = Buffer.concat([file(), `${file()}-wal`].filter(existsSync).map((one) => readFileSync(one))).toString('utf8')
  for (const secret of ['客户', 'hunter2', 'wang@', 'Users', session]) assert.ok(!kept.includes(secret), `${secret} is nowhere in the file`)
})

test('one that is not as it should be is left out and the rest is taken; what is too large is refused, and nothing of it is an error of the server', async () => {
  const { li, wang } = await together()
  const wrong = [null, 7, 'x', [], {}, entry(''), entry('a b'), entry(7), entry('x'.repeat(65)), entry('w1', { where: 'server' }), entry('w2', { where: 'elsewhere' }), entry('w3', { level: 'fatal' }), entry('w4', { code: 'draw' }), entry('w5', { code: null })]
  const odd = entry('odd', { at: 'yesterday', text: { a: 1 }, stack: 7, times: -1, ms: 'slow', trail: [null, 7, { what: 7 }, { what: 'ok', at: null, ms: -1, ok: 'yes' }] })
  assert.deepEqual(await report(wang, [...wrong, odd, entry('late', { at: now() + DAY, times: 1e300, ms: 1e300 }), entry('no-trail', { trail: 'none', text: undefined })], 'nobody'), { taken: 3 })
  const [none, late, kept] = await ofPeople(li)
  assert.deepEqual([kept.text, kept.stack, kept.times, kept.ms, kept.trail.map(({ at, ...step }) => step), kept.from.tools], ['', '', 1, null, [{ what: 'ok' }], {}])
  assert.ok(Math.abs(kept.at - now()) < MINUTE && late.at <= now(), 'a clock that is ahead does not have it stand before everything else for a day')
  assert.deepEqual([none.trail, none.text], [[], ''])

  const long = entry('long', { text: '长'.repeat(5_000), stack: '    at draw (/a/src/page.ts:1:1)\n'.repeat(1_000), trail: Array.from({ length: 80 }, (_, at) => ({ at: at + 1, what: `${at} ${'长'.repeat(300)}` })) })
  await report(wang, [long])
  const [cut] = await ofPeople(li)
  assert.deepEqual([cut.text.length, cut.stack.length <= REPORT.stack, cut.trail.length, cut.trail[0].what.length, cut.trail[0].at], [REPORT.text, true, REPORT.trail, REPORT.what, 31], 'the last steps are the ones that count')

  assert.deepEqual(await report(wang, Array.from({ length: REPORT.entries + 20 }, (_, at) => entry(`many-${at}`))), { taken: REPORT.entries })
  for (const body of [{}, { entries: 'x' }, { entries: null }]) await assert.rejects(wang.call('POST', '/api/reports', body), refused('bad_input'))
  await assert.rejects(report(wang, [entry('large', { text: 'x'.repeat(REPORT.bytes) })]), refused('too_large'))
  assert.deepEqual([printed, (await read(li, 'where=server&level=error'))], [[], []])
})

test('of one login come so many a day; the rest hears when, and comes then', async () => {
  const { li, wang } = await together()
  const remote = await team.computer(wang, '开发机')
  const many = (round) => Array.from({ length: 100 }, (_, at) => entry(`${round}-${at}`))
  for (let round = 0; round < 19; round++) assert.deepEqual(await report(wang, many(round)), { taken: 100 })
  const first = now()
  pass(DAY / 2)
  assert.deepEqual(await report(wang, many(19).slice(0, 60)), { taken: 60 })
  const { taken, until } = await report(wang, many(20))
  assert.equal(taken, 40, 'as many as there is room for')
  assert.ok(until > first && until <= first + DAY && until > now(), 'when the first ones are a day old')
  assert.deepEqual(await report(wang, many(20)), { taken: 0, until })
  assert.deepEqual([await report(remote, many(21)), await report(li, many(21))], [{ taken: 100 }, { taken: 100 }], 'each computer has its own, and so has everybody else')
  pass(until - now() + 1_000)
  assert.deepEqual(await report(wang, many(20)), { taken: 60 }, 'those that are here already do not count twice')
})

test('whoever is removed takes along what they reported, also what comes while they are removed', async () => {
  const { li, wang } = await together()
  await report(wang, [entry('before', { text: 'only-of-wang' })])
  await report(li, [entry('mine')])
  await removeMember(li, wang.user.id)
  assert.deepEqual((await ofPeople(li)).map(({ id }) => id), ['mine'])
  await assert.rejects(report(wang, [entry('after')]), refused('signed_out'))
  assert.ok(![file(), `${file()}-wal`].some((one) => readFileSync(one).includes('only-of-wang')), 'nothing of it is left in the file')
})

test('turned off, it is not there, and what the server logs is not kept; what is there stays, and goes with whoever leaves', async () => {
  const { li, wang } = await together()
  await report(wang, [entry('before')])
  team.store.turnFeature('reports', false)
  for (const [method, body] of [['GET'], ['POST', { from, entries: [entry('after')] }]]) await assert.rejects(wang.call(method, '/api/reports', body), refused('no_route', /没有这个接口/))
  assert.deepEqual((await wang.call('GET', '/api/features')).off, ['reports'])
  fail(new Error('while it is off'))
  await assert.rejects(li.call('GET', '/api/log'), refused('error'))
  team.store.turnFeature('reports', true)
  assert.deepEqual([(await ofPeople(li)).map(({ id }) => id), await read(li, 'where=server&level=error')], [['before'], []])
  team.store.turnFeature('reports', false)
  await removeMember(li, wang.user.id)
  team.store.turnFeature('reports', true)
  assert.deepEqual(await ofPeople(li), [])
})

/** The next requests for what administrators read of what people did go wrong inside the server. */
function fail(error) {
  team.store.readLog = () => { throw error }
}

test('what the server writes into its own log is there as well, for administrators; the same line within a minute is counted', async () => {
  const { li, wang } = await together()
  fail(new TypeError(`Cannot read properties of undefined (reading '修登录')`))
  for (let time = 0; time < 3; time++) await assert.rejects(li.call('GET', '/api/log?x=客户'), refused('error'))
  const [found, begun, ...more] = await read(li, 'where=server')
  assert.deepEqual([found.level, found.code, found.text, found.times, found.person, more.length], ['error', 'log.line', 'GET /api/log?…: TypeError: Cannot read properties of undefined (reading 〈…〉)', 3, null, 0])
  assert.match(found.stack, /^at .*\(server\/test\/reports\.test\.mjs:\d+:\d+\)\n/)
  assert.ok(!found.stack.includes(team.folder) && !/\/(?:home|srv|root|Users)\//.test(found.stack))
  assert.deepEqual([begun.level, begun.code, begun.from.place, begun.from.tools.node], ['info', 'env.now', 'server', process.version], 'and when it was started, and which version it is')
  assert.deepEqual([printed.length, await read(wang, 'where=server')], [3, []])
  pass(MINUTE + 1_000)
  await assert.rejects(li.call('GET', '/api/log?x=客户'), refused('error'))
  assert.deepEqual((await read(li, 'where=server&level=error')).map(({ times }) => times), [1, 3])
})

test('where the file is broken or cannot be opened, the server starts and does everything else, says so once, and does not report that to itself', async () => {
  for (const [spoil, words] of [[() => writeFileSync(file(), 'this is no database, but it is long enough to look at'.repeat(200)), /坏了：把它删掉/], [() => mkdirSync(file()), /用不了，过一分钟再试/]]) {
    spoil()
    const { li, wang } = await together()
    assert.equal(printed.length, 1)
    assert.match(printed[0], /^运行日志存不了，别的都照常。/)
    assert.match(printed[0], words)
    await assert.rejects(report(wang, [entry('one')]), refused('unavailable'))
    await assert.rejects(read(li), refused('unavailable'))
    fail(new Error('something else'))
    await assert.rejects(li.call('GET', '/api/log'), refused('error'))
    pass(MINUTE + 1_000)
    await assert.rejects(report(wang, [entry('one')]), refused('unavailable'))
    assert.deepEqual([printed.length, /something else/.test(printed[1])], [2, true], 'what goes wrong otherwise is in the log, and this stands there once')
    await removeMember(li, wang.user.id)
    assert.deepEqual((await li.call('GET', '/api/users')).map(({ name }) => name), ['小李'])
    rmSync(file(), { recursive: true })
    pass(MINUTE + 1_000)
    assert.deepEqual(await report(li, [entry('two')]), { taken: 1 }, 'once it is deleted there is a new one, and nobody has to start the server anew')
    await team.end()
    for (const name of ['reports.db', 'team-sessions.db']) rmSync(path.join(team.folder, name))
  }
})

test('what somebody reported who was removed while the file could not be written goes later', async () => {
  const { li, wang } = await together()
  await report(wang, [entry('one')])
  await team.end()
  const data = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  data.prepare('UPDATE users SET left_at = ? WHERE id = ?').run(now(), wang.user.id)
  data.close()
  await team.start()
  li.server = team.address
  assert.deepEqual(await ofPeople(li), [])
})

test('the oldest goes when there is too much or it is too old, and the file gets smaller again', async () => {
  const place = path.join(team.folder, 'small.db')
  const kept = createKept({ file: place, say: assert.fail, limits: { bytes: 2 * 1024 * 1024, aDay: Infinity } })
  const whose = { person: 'one', login: 'one', from: { plugin: '1' } }
  const many = (round) => Array.from({ length: 100 }, (_, at) => ({ ...entry(`${round}-${at}`), ms: null, text: '长'.repeat(1_000) }))
  for (let round = 0; round < 40; round++) assert.equal(kept.add(whose, many(round)).taken, 100)
  const left = kept.list({}, 10_000)
  assert.ok(left.length > 0 && left.length < 1_000 && left[0].id === '39-99' && left.every(({ seq }, at) => at === 0 || seq === left[at - 1].seq - 1), 'the newest are here, all of them')
  const size = () => readFileSync(place).length
  assert.ok(size() < 4 * 1024 * 1024, `${size()} bytes`)
  pass(31 * DAY)
  for (let time = 0; time < 10; time++) kept.tidy(['one'])
  assert.deepEqual(kept.list({}, 1), [])
  const full = size()
  kept.forget('one')
  kept.close()
  assert.ok(size() < full / 2 || size() < 200_000, `${full} bytes, and ${size()} then`)
})

test('the command puts together what is the same: how often, whose, in which versions, where in the code, and what was done before', async () => {
  const { li, wang } = await together()
  const draw = (id, line, at) => entry(id, { at, text: `第 ${line} 行画不出来`, stack: `at draw (src/view/page.ts:${line}:3)\nat run (src/view/run.ts:1:1)`, times: 2, trail: [{ at: at - 5_000, what: 'panel.page skills' }, { at, what: 'GET /api/skills', ms: 5_200, ok: false }] })
  const at = now()
  await report(li, [draw('a', 12, at - 60_000)], { ...from, plugin: '0.2.0-beta.6' })
  await report(wang, [draw('b', 14, at), entry('c', { text: '第 3 行画不出来', stack: 'at other (src/view/page.ts:3:3)' }), entry('d', { level: 'warn', code: 'panel.slow', text: '', ms: 2_100 })])
  const { stdout } = await look('--hours', '2')
  assert.match(stdout, /^最近 2 小时：4 种，7 次，2 个人。时间是 Asia\/Shanghai 的。\n\n1\. error {2}panel\.draw（panel） {2}4 次 {2}2 个人：小/)
  assert.match(stdout, /1\. [^\n]+ {2}版本 0\.2\.0-beta\.6、0\.2\.0-beta\.7 {2}最近 \d\d-\d\d \d\d:\d\d:\d\d\n {3}第 14 行画不出来\n {3}栈：\n {5}at draw \(src\/view\/page\.ts:14:3\)\n[^]+?出错前几步：\n {5}\S+ \S+ {2}panel\.page skills\n {5}\S+ \S+ {2}GET \/api\/skills {2}5200 毫秒 {2}没成\n {3}最近这一次：小王，在 local，/)
  assert.match(stdout, /3\. warn {2}panel\.slow[^\n]+\n {3}（2100 毫秒）/)
  assert.match(stdout, /4\. info {2}env\.now（server） {2}1 次 {2}服务器自己/)

  const kinds = async (...how) => JSON.parse((await look('--json', ...how)).stdout)
  const [worst] = await kinds()
  assert.deepEqual([worst.times, [...worst.people].sort(), worst.versions, worst.newest.id, worst.newest.person, worst.newest.trail.length, worst.last], [4, ['小李', '小王'].sort(), ['0.2.0-beta.6', '0.2.0-beta.7'], 'b', '小王', 2, at])
  assert.deepEqual([(await kinds('--person', '小李')).map(({ times }) => times), (await kinds('--level', 'warn')).length, (await kinds('--code', 'panel.draw')).length], [[2], 1, 2])
  assert.match((await look('--code', 'no.such')).stdout, /没有报上来的/)
  for (const [how, words] of [[['--person', '小赵'], /没有叫「小赵」的人。有：小/], [['--hours', '0'], /^用法/], [['--level', 'fatal'], /^用法/], [['--what'], /^用法/]]) await assert.rejects(look(...how), ({ code, stderr }) => code === 1 && words.test(stderr))
  await team.end()
  assert.match((await look()).stdout, /4 种/, 'also while the server does not run')
  writeFileSync(file(), 'this is no database'.repeat(500))
  for (const end of ['-wal', '-shm']) rmSync(`${file()}${end}`, { force: true })
  await assert.rejects(look(), ({ code, stderr }) => code === 1 && /^读不了 /.test(stderr))
  rmSync(file())
  await assert.rejects(look(), ({ code, stderr }) => code === 1 && /^没有找到 .*reports\.db/.test(stderr))
})

test('an error that ends the server is there afterwards', async () => {
  const program = await startProgram(fileURLToPath(new URL('../..', import.meta.url)), team.folder, { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(`process.on('SIGUSR2', () => { throw new RangeError('the end of it') })`)}` })
  await program.end('SIGUSR2')
  const [found] = JSON.parse((await look('--json')).stdout)
  assert.deepEqual([found.newest.code, found.newest.text, found.newest.level, found.newest.where], ['server.uncaught', 'RangeError: the end of it', 'error', 'server'])
})

test('on the data of the released server it begins empty; that one runs on it again, and what was reported is there after the next update', needsReleased, async () => {
  printed = []
  const people = []
  await old.onReleased(people, async (server) => {
    people.push(await old.join(server, '小李', 'setup'))
    await assert.rejects(report(people[0], [entry('one')]), refused('no_route'), 'a plugin that knows of this hears that there is no such thing')
  })
  const [li] = people
  await old.update(people)
  assert.deepEqual([await ofPeople(li), await report(li, [entry('one')])], [[], { taken: 1 }])
  await team.end()
  await old.onReleased(people, async () => assert.equal((await li.call('GET', '/api/me')).name, '小李'))
  await old.update(people)
  assert.deepEqual([(await ofPeople(li)).map(({ id }) => id), printed], [['one'], []])
})
