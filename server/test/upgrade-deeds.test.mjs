/**
 * The server is updated on the data of the released one, taken back to that, and updated again: what becomes of what
 * people did, which the released server wrote into two tables of its own, and of those tables.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { needsOlder as needsReleased } from '../../test/released.mjs'
import { releasedServer } from './released-server.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({}, { started: false })
const { onReleased, update, join, invite } = releasedServer(team)
const item = (id, text) => ({ id, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text }] })

/** As the Orca on someone's own computer does it, with either server. */
async function share(owner, title) {
  owner.hostId ??= (await owner.call('POST', '/api/hosts', { name: `${owner.user.name}的电脑`, place: 'local' })).id
  const { id } = await owner.call('POST', '/api/sessions', { hostId: owner.hostId, sourceId: title, title, project: 'web', branch: 'main', commit: '', remote: '', version: '1', shared: true, access: { visibility: 'team', role: 'view' } })
  await owner.call('PUT', `/api/sessions/${id}/items`, { hostId: owner.hostId, items: [item(`${title} 1`, '先跑测试')], currentFrom: 0 })
  return id
}

const read = (person, id) => person.call('GET', `/api/sessions/${id}/items`)

async function takeOver(person, id) {
  person.hostId ??= (await person.call('POST', '/api/hosts', { name: `${person.user.name}的电脑`, place: 'local' })).id
  await person.call('POST', `/api/sessions/${id}/takeover`, { hostId: person.hostId, sourceId: `copy of ${id}` })
}

/** Who came to a session, as the released server tells its owner and this one keeps it; those of the same moment in an order that is always the same. */
const visitsOf = async (owner, id) => (team.store ? team.store.visitsOf(id).map((visit) => ({ ...visit })) : (await owner.call('GET', `/api/sessions/${id}`)).visits).sort((a, b) => b.at - a.at || a.kind.localeCompare(b.kind))
/** Without the codes by which these people came in: the released server did not write those down. */
const withoutCodes = (deeds) => deeds.filter(({ text }) => text !== '生成了一个邀请码')
const inWords = (deeds) => withoutCodes(deeds).map(({ name, kind, title, text }) => [name, kind, title, text].filter(Boolean).join(' ')).sort()
const allDeeds = async (admin) => inWords(await admin.call('GET', '/api/deeds?limit=200'))

function inDatabase(work) {
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  try {
    return work((sql) => database.prepare(sql).all())
  } finally {
    database.close()
  }
}

test('after the update, all that the released server wrote down of what people did is there: administrators and owners read what they read before, and nothing is there twice when the server starts again', needsReleased, async () => {
  const people = []
  const before = await onReleased(people, async (server) => {
    const ann = await join(server, '安', 'setup')
    const [bob, cat] = [await join(server, '小李', await invite(ann)), await join(server, '小王', await invite(ann))]
    people.push(ann, bob, cat)
    const [login, pay] = [await share(bob, '修登录'), await share(bob, '修支付')]
    await read(cat, login)
    await takeOver(cat, login)
    await read(ann, pay)
    await ann.call('POST', `/api/users/${cat.user.id}/promote`)
    await ann.call('POST', `/api/users/${bob.user.id}/relogin`)
    return { login, pay, log: await ann.call('GET', '/api/log'), visits: [await visitsOf(bob, login), await visitsOf(bob, pay)] }
  })
  const [ann, bob] = people
  assert.deepEqual([before.log.length, before.visits.map((visits) => visits.length)], [2, [2, 1]])

  for (const start of ['the update', 'the next start']) {
    await update(people)
    assert.deepEqual(await ann.call('GET', '/api/log'), before.log, start)
    assert.deepEqual([await visitsOf(bob, before.login), await visitsOf(bob, before.pay)], before.visits, start)
    assert.deepEqual(await allDeeds(ann), ['安 manage 把 小王 设为管理员', '安 manage 给 小李 生成了重新登录的邀请码', '安 view 修支付', '小王 takeover 修登录', '小王 view 修登录'], start)
    await team.end()
  }
})

test('when the update is taken back for some days and made again, nothing fails, and what people did meanwhile is added once: the released server reads and writes its own tables as before', needsReleased, async () => {
  const people = []
  await update(people)
  const ann = await team.join('安', 'setup')
  const [bob, cat, dan] = [await team.join('小李', await invite(ann)), await team.join('小王', await invite(ann)), await team.join('丹', await invite(ann))]
  people.push(ann, bob, cat, dan)
  const login = await share(bob, '修登录')
  await read(cat, login)
  await ann.call('POST', `/api/users/${cat.user.id}/promote`)
  const atFirst = ['安 manage 把 小王 设为管理员', '小王 view 修登录', '小李 share 修登录 共享给 全团队（能看）'].sort()
  assert.deepEqual(await allDeeds(ann), atFirst)
  await team.end()

  const pay = await onReleased(people, async () => {
    assert.deepEqual(await ann.call('GET', '/api/log'), [], 'what was done since the update is not for the released server to show')
    assert.deepEqual(await visitsOf(bob, login), [], 'nor does it take an entry of a kind that it does not know for somebody who came by')
    const shared = await share(bob, '修支付')
    await read(cat, shared)
    await takeOver(cat, shared)
    await read(dan, login)
    await ann.call('POST', `/api/users/${dan.user.id}/remove`, { successorId: bob.user.id })
    await cat.call('DELETE', `/api/sessions/${login}`) // an administrator by now; what is written down of the session must not be in the way
    await assert.rejects(read(bob, login), refused('not_found'))
    assert.deepEqual([(await ann.call('GET', '/api/log')).map(({ text }) => text), (await visitsOf(bob, shared)).map(({ kind }) => kind)], [['删除了 小李 的会话「修登录」', '移除了 丹，会话交给 小李'], ['takeover', 'view']])
    return shared
  })

  // What people did with the session that was deleted there nobody reads any more, and what it was called stands nowhere.
  const meanwhile = ['安 manage 把 小王 设为管理员', '安 manage 移除了 丹，会话交给 小李', '小王 manage 删除了 小李 的会话', '小王 takeover 修支付', '小王 view 修支付']
  for (const start of ['the update made again', 'the next start']) {
    await update(people)
    assert.deepEqual(await allDeeds(ann), meanwhile.toSorted(), start)
    assert.deepEqual(withoutCodes(await ann.call('GET', '/api/log')).map(({ text }) => text), ['删除了 小李 的会话', '移除了 丹，会话交给 小李', '把 小王 设为管理员'], start)
    assert.deepEqual((await visitsOf(bob, pay)).map(({ name, kind }) => [name, kind]), [['小王', 'takeover'], ['小王', 'view']], start)
    await team.end()
  }
})

test('the update adds tables and leaves those of the released server as they are, but for the three that may get more columns', needsReleased, async () => {
  const people = []
  await onReleased(people, async (server) => people.push(await join(server, '安', 'setup')))
  const tables = (all) => all(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'words_%' ORDER BY name`).map(({ name }) => name)
  const columns = (all, names) => Object.fromEntries(names.map((name) => [name, all(`SELECT name FROM pragma_table_info('${name}') ORDER BY cid`).map((column) => column.name).join()]))
  const released = inDatabase((all) => columns(all, tables(all)))
  await update(people)
  await team.end()
  const updated = inDatabase((all) => columns(all, tables(all)))

  const mayGrow = ['users', 'sessions', 'items']
  for (const [name, before] of Object.entries(released)) {
    if (mayGrow.includes(name)) assert.ok(updated[name].startsWith(before), name)
    else assert.equal(updated[name], before, `${name}: the released server writes its rows without naming the columns`)
  }
  /** Each block has tables of its own, which are called after it: how many those are is its own affair, see server/blocks.mjs. */
  const isOfBlock = (name) => /^(admin_page|circle|feishu|knowledge|queue|skill)_|^(filed|inbox|my_computers|shelved|shelves|skills)$/.test(name)
  assert.deepEqual(Object.keys(updated).filter((name) => !(name in released) && !isOfBlock(name)).sort(), ['code_makers', 'continued', 'deeds', 'features_off', 'former_names', 'host_programs', 'invitations', 'invited', 'logins', 'put_by', 'session_content', 'session_earlier'], 'what this server added; the released one knows nothing of these')
  await onReleased(people, async () => assert.equal((await people[0].call('GET', '/api/me')).name, '安', 'and that one still runs on it'))
})
