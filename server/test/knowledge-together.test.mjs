/**
 * The entries in the hands of several people at once: changed, published and undone; every version there to go back to; and the
 * skill, by which all of it reaches the agents.
 *
 * Behind each test stands what it guards: the review of this block by its number (`codex #5`; `last #3` for the last one),
 * or a line of what was to be tested when it was handed over (`handover`).
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { looksAt, proposes, publishes, shares, standsIn, stopsSharing, teamWithKnowledge, WHOLE } from './knowledge-play.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer()
const LINES = ['人 数据库端口又被占了', '报错 Error: port 5433 already in use', 'AI 关掉以后，同一条命令过了']
const QUOTE = 'Error: port 5433 already in use'
const fieldsOf = ({ when, do: act, good, repository, kind }) => ({ when, do: act, good, repository, kind })
const textOf = ({ data }) => Buffer.from(data, 'base64').toString('utf8')
const theEntry = async (on, id) => (await on.page()).entries.find((one) => one.id === id)

// ----- two at once -----

test('two change different fields of the same entry: both stand there afterwards', async () => {
  // Guards: codex #11 (第二次保存盖掉对方改的字段); handover (两个人同时改一条).
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({})
  const seen = await theEntry(on, id)
  await on.ask(on.ann, 'PUT', `/entries/${id}`, { ...fieldsOf(seen), do: '换一个端口：PORT=5434', rev: seen.rev })
  await on.ann.call('POST', `/api/users/${on.bob.user.id}/promote`)
  await on.ask(on.bob, 'PUT', `/entries/${id}`, { ...fieldsOf(seen), good: '日志里是 5434', rev: seen.rev })
  const { do: act, good, when } = await theEntry(on, id)
  assert.deepEqual([when, act, good], [WHOLE.when, '换一个端口：PORT=5434', '日志里是 5434'])
})

test('two change the same field: the second one is told which, nothing is written over, and what they send after they have seen it counts', async () => {
  // Guards: codex #11 (撞上的让他挑).
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({})
  const seen = await theEntry(on, id)
  await on.ask(on.ann, 'PUT', `/entries/${id}`, { ...fieldsOf(seen), do: '甲的办法', rev: seen.rev })
  const mine = { ...fieldsOf(seen), do: '乙的办法', good: '乙看到的结果' }
  await on.ann.call('POST', `/api/users/${on.bob.user.id}/promote`)
  await assert.rejects(on.ask(on.bob, 'PUT', `/entries/${id}`, { ...mine, rev: seen.rev }), refused('changed', /“照这个做”/))
  const now = await theEntry(on, id)
  assert.equal(now.do, '甲的办法')
  await on.ask(on.bob, 'PUT', `/entries/${id}`, { ...mine, rev: now.rev })
  const { do: act, good } = await theEntry(on, id)
  assert.deepEqual([act, good], ['乙的办法', '乙看到的结果'])
})

test('somebody changes an entry that another one has taken out of use meanwhile: it does not come back into use by that', async () => {
  // Guards: codex #11, for what is no field.
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({})
  const seen = await theEntry(on, id)
  await on.ask(on.ann, 'POST', `/entries/${id}/withdraw`)
  await assert.rejects(on.ask(on.ann, 'PUT', `/entries/${id}`, { ...fieldsOf(seen), good: '别的', rev: seen.rev }), refused('changed'))
  assert.equal(await theEntry(on, id), undefined)
})

test('two administrators take the same thing: it is done once, and the second one hears that', async () => {
  // Guards: handover (发布、退回).
  const on = await teamWithKnowledge(team)
  on.agents.claude.play({ put: [{ do: 'puts', result: { changes: [proposes(QUOTE)] } }] })
  await on.quietly(on.bob, LINES)
  await on.night()
  await on.ann.call('POST', `/api/users/${on.cat.user.id}/promote`)
  const [{ id }] = (await on.page()).proposals
  const looked = await looksAt(on, [id])
  const came = await Promise.allSettled([publishes(on, looked), publishes(on, looked, on.cat), on.ask(on.cat, 'POST', `/proposals/${id}/leave`, { why: '太琐碎' })])
  assert.deepEqual(came.map(({ status }) => status).sort(), ['fulfilled', 'rejected', 'rejected'])
  assert.ok((await on.page()).entries.length <= 1)
})

test('what was found is about an entry that somebody has changed since: it is not taken along with the others, and not without its being seen', async () => {
  // Guards: handover (整理以后又有人改过那一条).
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({})
  on.agents.claude.play({ put: [{ do: 'puts', result: { changes: [proposes(QUOTE, { what: 'change', entry: id, do: '整理说的办法' }), proposes(QUOTE, { when: '要登录预发' })] } }] })
  await on.quietly(on.bob, LINES)
  await on.night()
  const { rev } = await theEntry(on, id)
  await on.ask(on.ann, 'PUT', `/entries/${id}`, { do: '人改的办法', rev })
  const [other] = (await on.page()).proposals.filter(({ isOutdated }) => !isOutdated)
  await publishes(on, await looksAt(on, [other.id]))
  assert.equal((await theEntry(on, id)).do, '人改的办法')
  const [waits] = (await on.page()).proposals
  assert.equal(waits.isOutdated, true)
  const looked = await looksAt(on, [waits.id])
  await on.ask(on.ann, 'PUT', `/entries/${id}`, { good: '人看到的', rev: (await theEntry(on, id)).rev })
  await assert.rejects(publishes(on, looked), refused('changed'))
  await publishes(on, await looksAt(on, [waits.id]))
  assert.equal((await theEntry(on, id)).do, '整理说的办法')
})

// ----- versions -----

test('whatever the others are given is a version of its own, however soon after the one before; going back to it gives just that', async () => {
  // Guards: codex #12 (同一个版本号之后变成另一份内容).
  const on = await teamWithKnowledge(team)
  on.agents.claude.play({ put: [{ do: 'puts', result: { changes: ['甲', '乙', '丙', '丁'].map((name) => proposes(QUOTE, { when: `看到第 ${name} 种报错` })) } }] })
  await on.quietly(on.bob, LINES)
  await on.night()
  const [first, second] = (await on.page()).proposals
  await publishes(on, await looksAt(on, [first.id]))
  const { id: version } = (await on.page()).version
  await publishes(on, await looksAt(on, [second.id]))
  assert.equal((await on.page()).version.id, version + 1)
  await publishes(on, await looksAt(on, (await on.page()).proposals.map((one) => one.id)))
  assert.deepEqual([(await on.page()).version.id, (await on.page()).entries.length], [version + 2, 4], 'two in one press are one version')
  await on.ask(on.ann, 'POST', `/versions/${version}`)
  const page = await on.page()
  assert.deepEqual([page.entries.map(({ when }) => when), page.version.id], [[first.when], version + 3], 'and that is a version as well')
})

test('what was just done is taken back with one press, but not over what somebody else has made of it since', async () => {
  // Guards: handover (撤销).
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({})
  const { rev } = await theEntry(on, id)
  const { undo } = await on.ask(on.ann, 'PUT', `/entries/${id}`, { do: '改错了', rev })
  await assert.rejects(on.ask(on.bob, 'POST', '/undo', { undo }), refused('forbidden'), 'by nobody else')
  await on.ask(on.ann, 'POST', '/undo', { undo })
  assert.equal((await theEntry(on, id)).do, WHOLE.do)
  const again = await on.ask(on.ann, 'PUT', `/entries/${id}`, { do: '又改错了', rev: (await theEntry(on, id)).rev })
  await on.ann.call('POST', `/api/users/${on.cat.user.id}/promote`)
  await on.ask(on.cat, 'PUT', `/entries/${id}`, { good: '晨看到的', rev: (await theEntry(on, id)).rev })
  await assert.rejects(on.ask(on.ann, 'POST', '/undo', { undo: again.undo }), refused('changed'))
  assert.equal((await theEntry(on, id)).good, '晨看到的')
})

// ----- the skill -----

test('the skill says when an entry is for, and not what to do; going back to an earlier version of the entries brings its list back as well', async () => {
  // Guards: codex #15 (技能的目录和现在的条目对不上).
  const on = await teamWithKnowledge(team)
  await on.holds({})
  const { id: version } = (await on.page()).version
  await on.holds({ when: '要登录预发' })
  const text = async () => {
    const { id } = (await on.bob.call('GET', '/api/skills')).skills.find(({ name }) => name === 'team-knowledge')
    return (await on.bob.call('GET', `/api/skills/${id}/files`)).files.map(textOf).join('\n')
  }
  const both = await text()
  assert.ok(both.includes(WHOLE.when) && both.includes('要登录预发') && !both.includes(WHOLE.do), 'what to do is asked for at the server, and is what it is then')
  await on.ask(on.ann, 'POST', `/versions/${version}`)
  const now = await text()
  assert.ok(now.includes(WHOLE.when) && !now.includes('要登录预发'))
})

test('one entry goes back to an earlier writing of it, and only that one; not over what somebody else has written since, and not to when it was taken out', async () => {
  // Guards: what was decided (每一条自己的“退回这一版”，只动这一条).
  const on = await teamWithKnowledge(team)
  const [id, other] = await on.holds({}, { when: '要登录预发' })
  const detail = () => on.ask(on.ann, 'GET', `/entries/${id}`)
  await on.ask(on.ann, 'PUT', `/entries/${id}`, { do: '换一个端口' })
  await on.ask(on.ann, 'PUT', `/entries/${other}`, { do: '跑 make login' })
  const { rev, history } = await detail()
  assert.deepEqual(history.map(({ do: act }) => act), ['换一个端口', WHOLE.do])
  await assert.rejects(on.ask(on.ann, 'POST', `/entries/${id}/back`, { to: history[1].id, rev: history[1].id }), refused('changed'))
  const { undo } = await on.ask(on.ann, 'POST', `/entries/${id}/back`, { to: history[1].id, rev })
  const { entries } = await on.page()
  assert.deepEqual([entries.find((one) => one.id === id).do, entries.find((one) => one.id === other).do], [WHOLE.do, '跑 make login'])
  await on.ask(on.ann, 'POST', '/undo', { undo })
  assert.equal((await detail()).do, '换一个端口')

  await on.ask(on.ann, 'POST', `/entries/${id}/withdraw`)
  const out = await detail()
  await assert.rejects(on.ask(on.ann, 'POST', `/entries/${id}/back`, { to: out.history[0].id, rev: out.rev }), refused('not_found'), 'it was not there then')
  await on.ask(on.ann, 'POST', `/entries/${id}/back`, { to: history[0].id, rev: out.rev })
  assert.deepEqual([(await detail()).state, (await detail()).do], ['on', '换一个端口'], 'and one that was taken out is there again by that')
})

test('who has used an entry is told with it, but of a session that somebody may not open nothing is', async () => {
  // Guards: the picture that he took (用过它的会话); 写给谁看就只能谁看到.
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({})
  const used = (number) => [`AI 用了团队知识 #${number}。先停掉再起。`]
  await shares(on.bob, used(id), { title: '修登录' })
  const closed = await shares(on.bob, used(id), { title: '对账' })
  await shares(on.bob, used(`${id}0`), { title: '用的是别的一条' })
  const usedBy = async (person) => (await on.ask(person, 'GET', `/entries/${id}`)).usedBy.map(({ title }) => title)
  assert.deepEqual(await usedBy(on.cat), ['对账', '修登录'])
  const all = JSON.stringify(await on.ask(on.cat, 'GET', `/entries/${id}`))
  assert.ok(!all.includes('博') && !all.includes(on.bob.user.id), 'and whose sessions these are stands on them, and not here')
  await stopsSharing(on.bob, closed.id)
  assert.deepEqual([await usedBy(on.cat), await usedBy(on.bob)], [['修登录'], ['对账', '修登录']])
})

test('who looks something up is noted nowhere, nor from which session, nor how often; and what earlier versions had noted goes with the next start', async () => {
  // Guards: what was decided (AI 查知识，服务器不记是谁、哪个会话、查了几次；旧的记录升级时清掉).
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({})
  const rows = () => {
    const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
    try {
      const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'words%'").all().map(({ name }) => name)
      return Object.fromEntries(names.map((name) => [name, db.prepare(`SELECT count(*) AS count FROM "${name}"`).get().count]))
    } finally {
      db.close()
    }
  }
  const before = rows()
  // As the program of an earlier version asks, too: it says from which session, also of one that nobody has shared.
  assert.equal((await on.ask(on.bob, 'POST', '/fetch', { ids: [id, 999], session: 'source-of-nobody-else' })).found.length, 1)
  assert.equal((await on.ask(on.bob, 'POST', `/show/${id}`, { session: 'source-of-nobody-else' })).found.length, 1)
  assert.deepEqual([rows(), standsIn(team.folder, 'source-of-nobody-else')], [before, []])

  await team.end()
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  db.exec("CREATE TABLE knowledge_lookups (id INTEGER PRIMARY KEY, at INTEGER, user_id TEXT, session_id TEXT, what TEXT, words TEXT, entries TEXT, version INTEGER); INSERT INTO knowledge_lookups VALUES (1, 1, 'bob', 's1', 'find', '', '[1]', 1)")
  db.close()
  await team.start()
  assert.ok(!('knowledge_lookups' in rows()))
  // Plugins of before go through these numbers as they draw the page: they are there, and always 0 (for-older.mjs).
  assert.ok(!/"(?:looked|rank)":(?!0[,}])/.test(JSON.stringify([await on.page(on.bob), await on.ask(on.bob, 'GET', '/handed')])))
})

test('anybody writes at the standard, a section at a time: two at different ones both count, at the same one the second is told; and it goes back by itself', async () => {
  // Guards: what was decided (标准：团队的人都能改，有历史，能退回); codex #11.
  const on = await teamWithKnowledge(team)
  const now = () => on.ask(on.cat, 'GET', '/standard')
  const history = async (repository = '') => (await on.ask(on.cat, 'GET', `/standard/history?repository=${encodeURIComponent(repository)}`)).changes
  const { standard: first } = await now()
  const put = (person, section, text, was) => on.ask(person, 'PUT', '/standard', { repository: '', section, text, was })
  await put(on.bob, 'leave', '- 只跑一次的命令', first.leave)
  await put(on.cat, 'focus', '- 发布的步骤', first.focus)
  await assert.rejects(put(on.cat, 'leave', '- 今天的进度', first.leave), refused('changed'))
  assert.deepEqual([(await now()).standard.leave, (await now()).standard.focus], ['- 只跑一次的命令', '- 发布的步骤'])
  await assert.rejects(put(on.bob, 'keep', '随便', first.keep), refused('bad_input'), 'at least one kind has to be left')

  const WEB = 'git.example.com/shop/web'
  await on.ask(on.bob, 'PUT', '/standard', { repository: WEB, section: null, text: '价格以分为单位', was: '' })
  const [focus, leave] = await history()
  assert.deepEqual([[focus, leave].map(({ nth, name, words }) => [nth, name, words]), leave.after.includes('只跑一次的命令'), leave.before.includes('只跑一次的命令')], [[[3, '晨', '改了“重点看什么”'], [2, '博', '改了“不留什么”']], true, false])
  await on.ask(on.cat, 'POST', '/standard/back', { repository: '', id: leave.id })
  const after = await now()
  assert.deepEqual([after.standard.focus, after.standard.leave, after.additions], [first.focus, '- 只跑一次的命令', [{ repository: WEB, text: '价格以分为单位' }]], 'what a repository adds stays')
  await on.ask(on.bob, 'POST', '/standard/back', { repository: '', id: 0 })
  assert.deepEqual([(await now()).standard, (await history()).length, (await history(WEB)).map(({ nth }) => nth)], [first, 4, [1]])
})
