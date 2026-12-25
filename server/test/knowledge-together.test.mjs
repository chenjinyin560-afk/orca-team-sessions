/**
 * The entries in the hands of several people at once: changed, published and undone; every version there to go back to; and the
 * skill, by which all of it reaches the agents.
 *
 * Behind each test stands what it guards: the review of this block by its number (`codex #5`; `last #3` for the last one),
 * or a line of what was to be tested when it was handed over (`handover`).
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { looksAt, proposes, publishes, teamWithKnowledge, WHOLE } from './knowledge-play.mjs'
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
