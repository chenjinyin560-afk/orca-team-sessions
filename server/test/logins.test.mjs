/** Where each person is signed in: what they see of that, and ending one of their logins. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { CAN, RELEASE } from '../../host/release.mjs'
import { pass } from '../clock.mjs'
import { refused, startProgram, teamServer, until } from './team-server.mjs'

const HERE = fileURLToPath(new URL('../..', import.meta.url))
const HOUR = 3_600_000
const DAY = 24 * HOUR
process.env.BEHIND_PROXY = '1'
const team = teamServer()
const { join, guest, from } = team
const invite = async (admin) => (await admin.call('POST', '/api/invites')).code
const logins = (person) => person.call('GET', '/api/logins')
/** The login that this person asks with, as a request from `address` finds it. */
const loginFrom = async (address, person, says) => (await from(address, person, '/api/logins', says)).find(({ current }) => current)

test('everyone sees where they are signed in: since when, when it was used last and from where, on which computer and with which program', async () => {
  const before = Date.now()
  const ann = await join('安', 'setup')
  const [first] = await logins(ann)
  assert.deepEqual({ ...first, id: '', createdAt: 0, usedAt: 0 }, { id: '', kind: 'app', createdAt: 0, usedAt: 0, address: '127.0.0.1', release: RELEASE, can: CAN, computer: null, current: true })
  assert.ok(first.createdAt >= before && first.usedAt >= first.createdAt && first.id.length >= 32)

  const { id: hostId } = await ann.call('POST', '/api/hosts', { name: '台式机', place: 'local' })
  await team.listening(ann, `/api/hosts/${hostId}/events`)
  const laptop = await team.another(ann)
  const remote = await team.computer(ann, '开发机')
  await team.listening(remote, `/api/hosts/${remote.hostId}/events`)
  await from('203.0.113.7', laptop, '/api/me', '7 search,files')
  await from('203.0.113.8', remote, '/api/me') // an older program, which says nothing about itself

  const all = await logins(ann)
  assert.deepEqual(all.map(({ kind, computer, address, release, can, current }) => ({ kind, computer, address, release, can, current })), [
    { kind: 'host', computer: '开发机', address: '203.0.113.8', release: null, can: [], current: false },
    { kind: 'app', computer: null, address: '203.0.113.7', release: 7, can: ['search', 'files'], current: false },
    { kind: 'app', computer: '台式机', address: '127.0.0.1', release: RELEASE, can: CAN, current: true }
  ], 'the one that was used last comes first')
  assert.equal(new Set(all.map(({ id }) => id)).size, 3)
  assert.deepEqual((await logins(laptop)).filter(({ current }) => current).map(({ kind, computer }) => [kind, computer]), [['app', null]], 'each of them hears which one it is')
})

test('where a login is used from is what the reverse proxy saw; without one, nothing that a program says about that counts', async () => {
  const ann = await join('安', 'setup')
  const seen = async (said) => (await loginFrom(said, ann)).address
  assert.equal(await seen('203.0.113.7'), '203.0.113.7')
  assert.equal(await seen('10.0.0.1, 198.51.100.4'), '198.51.100.4', 'a program can put an address there itself; the proxy adds what it saw at the end')
  assert.equal(await seen('2001:db8::7'), '2001:db8::7')
  assert.equal(await seen('<b>, no address'), '127.0.0.1', 'what is no address is not kept')

  delete process.env.BEHIND_PROXY
  try {
    await team.end()
    await team.start()
    assert.equal(await seen('203.0.113.7'), '127.0.0.1')
  } finally {
    process.env.BEHIND_PROXY = '1'
  }
})

test('whoever starts the server says with BEHIND_PROXY that a reverse proxy stands before it', async () => {
  const ann = await join('安', 'setup')
  await team.end() // the same data, in the program as it is started for real
  for (const [settings, seen] of [[{ BEHIND_PROXY: '1' }, '203.0.113.7'], [{}, '127.0.0.1']]) {
    const program = await startProgram(HERE, team.folder, settings)
    try {
      ann.server = program.address
      assert.equal((await loginFrom('203.0.113.7', ann)).address, seen)
    } finally {
      await program.end()
    }
  }
})

test('a use is written down once a minute, and at once when it is from somewhere else or with another program', async () => {
  const ann = await join('安', 'setup')
  const used = async (address, says) => {
    const { usedAt, release } = await loginFrom(address, ann, says)
    return { usedAt, release }
  }
  const first = await used('203.0.113.7')
  pass(59_000)
  assert.deepEqual(await used('203.0.113.7'), first)
  pass(1_000)
  const second = await used('203.0.113.7')
  assert.ok(second.usedAt - first.usedAt >= 60_000)
  pass(5_000)
  const third = await used('203.0.113.8')
  assert.ok(third.usedAt - second.usedAt >= 5_000)
  pass(5_000)
  const fourth = await used('203.0.113.8', '3')
  assert.deepEqual([fourth.usedAt - third.usedAt >= 5_000, fourth.release], [true, 3])
  assert.equal((await used('203.0.113.8', 'newest <b>')).release, null, 'what is no release counts like saying nothing')
  const later = await loginFrom('203.0.113.8', ann, '12 search,files and=more')
  assert.deepEqual([later.release, later.can], [12, ['search', 'files']], 'a later release may say more about itself than this server knows of')
})

test('only its owner learns where a login is used from, and only they can end it: nobody else, an administrator neither', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await join('博', await invite(ann)), await join('晨', await invite(ann))]
  const { id, address } = await loginFrom('203.0.113.7', bob)
  assert.equal(address, '203.0.113.7')

  for (const other of [ann, cat]) {
    assert.deepEqual((await logins(other)).map(({ current }) => current), [true], 'their own, and no more')
    assert.equal((await other.call('GET', `/api/logins?userId=${bob.user.id}`)).length, 1, 'whatever they add to the question')
    await assert.rejects(other.call('GET', `/api/users/${bob.user.id}/logins`), refused('no_route'))
    await assert.rejects(other.call('GET', `/api/logins/${id}`), refused('no_route'))
    await assert.rejects(other.call('DELETE', `/api/logins/${id}`), refused('not_found', /没有找到你的这个登录/))
  }
  assert.equal((await bob.call('GET', '/api/me')).name, '博', 'nobody signed him out')
  const forAdmins = await Promise.all(['/api/overview', '/api/users', '/api/log', '/api/sessions?everyones=1', '/api/hosts', '/api/me'].map((where) => ann.call('GET', where)))
  assert.equal(JSON.stringify(forAdmins).includes('203.0.113'), false, 'nothing that an administrator can read says where from')
  assert.equal(JSON.stringify(forAdmins).includes(id), false)
})

test('nobody hears of logins without one, nor does a computer with its own', async () => {
  const ann = await join('安', 'setup')
  const [{ id }] = await logins(ann)
  await assert.rejects(guest().call('GET', '/api/logins'), refused('signed_out'))
  await assert.rejects(guest().call('DELETE', `/api/logins/${id}`), refused('signed_out'))
  const remote = await team.computer(ann, '开发机')
  await assert.rejects(remote.call('GET', '/api/logins'), refused('forbidden'), 'a computer may be in other hands')
  await assert.rejects(remote.call('DELETE', `/api/logins/${id}`), refused('forbidden'))
  assert.equal((await logins(ann)).length, 2)
})

test('ending a login signs it out where it is used: that Orca is cut off at once, the others of the same person go on', async () => {
  const ann = await join('安', 'setup')
  const laptop = await team.another(ann)
  const [here, there] = [await team.listening(ann, '/api/events'), await team.listening(laptop, '/api/events')]
  const lost = (await logins(ann)).find(({ current }) => !current)
  assert.deepEqual(await ann.call('DELETE', `/api/logins/${lost.id}`), {})

  await until(() => there.ended)
  assert.equal(there.heard.at(-1).data.code, 'signed_out', 'it does not get back in')
  await assert.rejects(laptop.call('GET', '/api/me'), refused('signed_out'))
  await until(() => here.heard.filter(({ type }) => type === 'connected').length === 2)
  assert.equal(here.ended, false, 'hers is back in a moment')
  assert.deepEqual((await logins(ann)).map(({ id, current }) => [id === lost.id, current]), [[false, true]])
  await assert.rejects(ann.call('DELETE', `/api/logins/${lost.id}`), refused('not_found'))
  await assert.rejects(ann.call('DELETE', '/api/logins/nothing'), refused('not_found'))
})

test('ending the login of a computer gives that computer up: nobody waits for its sessions, and its system account is free', async () => {
  const ann = await join('安', 'setup')
  const bob = await join('博', await invite(ann))
  const remote = await team.computer(ann, '开发机')
  const program = await team.listening(remote, `/api/hosts/${remote.hostId}/events?claims=1`)
  const { id } = await ann.call('POST', '/api/sessions', {
    hostId: remote.hostId, sourceId: 'one', title: '修登录', project: 'web', branch: 'main', commit: '', remote: '', version: '1', shared: true, access: { visibility: 'team', role: 'view' }
  })
  await ann.call('PUT', `/api/sessions/${id}/items`, { hostId: remote.hostId, items: [{ id: '1', kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: '一' }] }], currentFrom: 0 })
  const seen = async () => (await bob.call('GET', '/api/sessions')).find((session) => session.id === id)
  assert.equal((await seen()).disconnected, undefined)
  const takeAccount = async () => guest().call('POST', '/api/host-login', { code: (await bob.call('POST', '/api/host-codes')).code, id: remote.hostId, name: '开发机', place: 'ssh:开发机' })
  await assert.rejects(takeAccount(), refused('account_in_use'))

  const login = (await logins(ann)).find(({ kind }) => kind === 'host')
  await ann.call('DELETE', `/api/logins/${login.id}`)
  await until(() => program.ended)
  assert.equal(program.heard.at(-1).data.code, 'signed_out')
  assert.equal((await seen()).disconnected, true, 'no message reaches it before it is connected again')
  assert.deepEqual((await ann.call('GET', '/api/hosts')).map(({ online }) => online), [false])
  await takeAccount()
  assert.equal((await ann.call('GET', '/api/me')).name, '安', 'her Orca is still signed in')
})

/** A computer that is connected again while its program still runs: the new program signs in anew, and for a moment both listen. */
async function twoPrograms(owner) {
  const about = { name: '开发机', place: 'ssh:开发机' }
  const older = await team.computer(owner, about.name)
  const first = await team.listening(older, `/api/hosts/${older.hostId}/events`)
  const olderLogin = (await logins(owner)).find(({ kind }) => kind === 'host').id
  const { token } = await guest().call('POST', '/api/host-login', { code: (await owner.call('POST', '/api/host-codes')).code, id: older.hostId, ...about })
  const newer = Object.assign(guest(), { token })
  assert.equal((await newer.call('POST', '/api/hosts', { id: older.hostId, ...about })).id, older.hostId, 'the same computer')
  const second = await team.listening(newer, `/api/hosts/${older.hostId}/events`)
  const newerLogin = (await logins(owner)).find(({ kind, id }) => kind === 'host' && id !== olderLogin).id
  const endedBy = ({ heard }) => heard.filter(({ type }) => type === 'disconnected').length
  return { first, second, olderLogin, newerLogin, endedBy }
}

test('ending the older of two logins that a computer has cuts off the program that uses it, though a newer program of that computer listens, too', async () => {
  const ann = await join('安', 'setup')
  const { first, second, olderLogin, endedBy } = await twoPrograms(ann)
  await ann.call('DELETE', `/api/logins/${olderLogin}`)
  await until(() => first.ended, 5_000) // by itself the server only ends it when it has not said for 45 seconds that it is there
  assert.equal(first.heard.at(-1).data.code, 'signed_out')
  assert.deepEqual([second.ended, endedBy(second)], [false, 0], 'the program that stays is left alone')
})

test('ending the newer of two logins that a computer has leaves the older program of that computer connected', async () => {
  const ann = await join('安', 'setup')
  const { first, second, newerLogin, endedBy } = await twoPrograms(ann)
  await ann.call('DELETE', `/api/logins/${newerLogin}`)
  await until(() => second.ended)
  assert.equal(second.heard.at(-1).data.code, 'signed_out')
  assert.deepEqual([first.ended, endedBy(first)], [false, 0], 'its login is good, and nobody ended that')
})

test('a login that nobody used for 90 days is over, on a computer as well; one that was used on day 89 has 90 days from then', async () => {
  const ann = await join('安', 'setup')
  const bob = await join('博', await invite(ann))
  const [laptop, remote] = [await team.another(ann), await team.computer(ann, '开发机')]
  const program = await team.listening(remote, `/api/hosts/${remote.hostId}/events`) // which is no use of its login: a program that is there answers when it is asked
  const takeAccount = async () => guest().call('POST', '/api/host-login', { code: (await bob.call('POST', '/api/host-codes')).code, id: remote.hostId, name: '开发机', place: 'ssh:开发机' })

  pass(89 * DAY)
  assert.equal((await logins(ann)).length, 3, 'on day 89 none is over')
  await assert.rejects(takeAccount(), refused('account_in_use'))
  pass(DAY + 1_000)
  await assert.rejects(laptop.call('GET', '/api/me'), refused('signed_out', /登录已失效，需要重新加入/))
  await assert.rejects(remote.call('GET', '/api/me'), refused('signed_out'))
  assert.deepEqual((await logins(ann)).map(({ kind, current }) => [kind, current]), [['app', true]], 'what she used the day before still works')
  await until(() => program.ended)
  await takeAccount()

  pass(89 * DAY)
  assert.equal((await ann.call('GET', '/api/me')).name, '安', '89 days after she used it last')
  pass(90 * DAY + 1_000)
  await assert.rejects(ann.call('GET', '/api/me'), refused('signed_out'))
})

test('a login whose 90 days were up while the server did not run is over when it is asked with, though the server has not looked for unused ones since it started', async () => {
  const ann = await join('安', 'setup')
  const laptop = await team.another(ann)
  pass(89 * DAY)
  assert.equal((await ann.call('GET', '/api/me')).name, '安') // she uses hers; the laptop stays shut
  await team.end()
  pass(2 * DAY) // the server is down for two days; started again, it looks for unused logins an hour later
  await team.start()
  await assert.rejects(laptop.call('GET', '/api/me'), refused('signed_out', /登录已失效，需要重新加入/), 'unused for 91 days: asking now does not give it 90 more')
  assert.equal((await ann.call('GET', '/api/me')).name, '安', 'what she used two days ago still works')
})

test('a login is in use for as long as its Orca is open or its program runs: these say that they are there whenever the server asks', async () => {
  await team.end()
  await team.start({ times: { ping: 30 } })
  const ann = await join('安', 'setup')
  const [bob, remote] = [await join('博', await invite(ann)), await team.computer(ann, '开发机')]
  const [orca, program] = [await team.listening(ann, '/api/events', { present: true }), await team.listening(remote, `/api/hosts/${remote.hostId}/events`, { present: true })]
  for (const day of [89, 178, 267]) {
    pass(89 * DAY)
    const [one, other] = [orca.answered, program.answered]
    await until(() => orca.answered > one && program.answered > other)
    if (day === 178) await assert.rejects(bob.call('GET', '/api/me'), refused('signed_out'), 'his Orca was closed all the time')
  }
  assert.deepEqual([orca.ended, program.ended], [false, false])
  assert.deepEqual((await logins(ann)).map(({ kind }) => kind).sort(), ['app', 'host'])
})

test('when a use cannot be written down, whoever asked still gets their answer; when looking for unused logins fails, the server goes on', async () => {
  const logged = []
  await team.end()
  await team.start({ log: (line) => logged.push(line) })
  const ann = await join('安', 'setup')
  const other = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  other.exec('BEGIN IMMEDIATE') // something else is writing, and does not come to an end: the server waits five seconds for it
  try {
    assert.equal((await from('203.0.113.9', ann, '/api/me')).name, '安')
    pass(HOUR)
  } finally {
    other.exec('ROLLBACK')
    other.close()
  }
  // Each block of the server tidies up its own by now: how many those are is their affair, and one that fails keeps none of the others from its turn.
  assert.deepEqual(logged.filter((line) => !/database is locked/.test(line)), [])
  for (const what of [/endUnused/, /forgetDeedsBefore/]) assert.equal(logged.filter((line) => what.test(line)).length, 1, String(what))
  assert.ok(logged.length > 3, 'the use as well, and what the blocks do')
  assert.equal((await loginFrom('203.0.113.9', ann)).address, '203.0.113.9', 'the next use is written down')
})

/** Does `work` this much later. Codes still go by the time of the system, like all of the server from before it had a clock. */
async function later(time, work) {
  const system = Date.now
  Date.now = () => system() + time
  try {
    return await work()
  } finally {
    Date.now = system
  }
}

test('a code for signing in again is good for an hour: after that its owner reads to ask for another, and that one works', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await join('博', await invite(ann)), await join('晨', await invite(ann))]
  const codeFor = async (person) => (await ann.call('POST', `/api/users/${person.user.id}/relogin`)).code
  const [inTime, late, forSomeoneNew] = [await codeFor(bob), await codeFor(cat), await invite(ann)]
  assert.equal((await later(HOUR - 1_000, () => join('', inTime))).user.id, bob.user.id)
  await later(HOUR + 1_000, () => assert.rejects(join('', late), refused('bad_code', /^这个码不能用：.*已经用过、过期、作废了.*请发码给你的管理员再生成一个$/), 'an hour and a second after it was made'))
  assert.equal((await cat.call('GET', '/api/me')).name, '晨', 'the login that she has still works')
  assert.equal((await join('', await codeFor(cat))).user.id, cat.user.id)
  assert.equal((await later(6 * 24 * HOUR, () => join('新来的', forSomeoneNew))).user.name, '新来的', 'a code for someone new is good for a week, as before')
})
