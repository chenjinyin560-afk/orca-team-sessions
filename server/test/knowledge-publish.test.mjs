/**
 * What was found at night goes out in one press: the entries that are ticked and the new version of the skill together, or
 * neither; what is not ticked waits; what others say is wrong stands on it; and nobody is asked a second time among the skills.
 *
 * Behind each test stands what it guards, of the four points that were settled with the prototype (`publish 1` to `publish 4`).
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { looksAt, proposes, publishes, teamWithKnowledge, wantsNone, WHOLE } from './knowledge-play.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer()
const LINES = ['人 数据库端口又被占了', '报错 Error: port 5433 already in use', 'AI 关掉以后，同一条命令过了']
const QUOTE = 'Error: port 5433 already in use'
const WORDS = { description: '碰到报错、要发布之前先来查。', when: ['一条命令报错的时候'], topics: [], note: '写清楚了什么时候来查', why: '三个会话报错以后没有来查' }

const textOf = ({ data }) => Buffer.from(data, 'base64').toString('utf8')
const entryOf = async (on, id) => (await on.page()).entries.find((one) => one.id === id)
/** The skill as everybody has it, with its text; null while there is none. */
async function skillOf(on, version) {
  const found = (await on.bob.call('GET', '/api/skills')).skills.find(({ name }) => name === 'team-knowledge')
  if (!found) return null
  const { files } = await on.bob.call('GET', `/api/skills/${found.id}/files?version=${version ?? found.version}`)
  return { ...found, text: files.map(textOf).join('\n') }
}
const listOf = ({ text }) => text.split('\n').flatMap((line) => /^- #\d+ (.*)$/.exec(line)?.[1] ?? [])
/** A night in which the agent finds these. @returns what waits then, as `person` sees it */
async function night(on, changes, more = {}, person = on.ann) {
  on.agents.claude.play({ put: [{ do: 'puts', result: { changes, ...more } }] })
  await on.quietly(on.bob, LINES)
  const { why } = await on.night()
  assert.equal(why, '')
  return (await on.page(person)).proposals
}
const publish = async (on, proposals) => publishes(on, await looksAt(on, proposals.map(({ id }) => id)))
const comesOf = (on, proposals) => on.ask(on.ann, 'POST', '/proposals/preview', { ids: proposals.map(({ id }) => id) })

test('one press: what is ticked holds and stands in the skill, in the name of whoever pressed; what is not ticked waits, and nothing waits among the skills', async () => {
  // Guards: publish 1 (一个“发布 N 处”，知识和技能新的一版一起换；不勾的不发；不用另外到技能里再点一次).
  const on = await teamWithKnowledge(team)
  const all = await night(on, ['甲', '乙', '丙'].map((name) => proposes(QUOTE, { when: `看到第 ${name} 种报错` })), { skill: WORDS })
  const { version: next, hasWords, why, lines } = await comesOf(on, all.slice(0, 2))
  assert.deepEqual([(await on.page()).skill.version, next, hasWords, why], [0, 1, true, WORDS.why])
  assert.deepEqual(lines.map(({ how, line }) => `${how} ${line}`), [
    `in 什么时候用它：${WORDS.description}`, `in 什么时候来查：${WORDS.when[0]}`, 'in 分组“还没归类的”', 'in 看到第 乙 种报错', 'in 看到第 甲 种报错'
  ])
  const { count, version } = await publish(on, all.slice(0, 2))
  assert.deepEqual([count, version], [2, 1])
  const skill = await skillOf(on)
  assert.deepEqual([skill.version, skill.publisher, listOf(skill).sort()], [1, '安', ['看到第 乙 种报错', '看到第 甲 种报错']])
  assert.ok(skill.text.includes(WORDS.description) && skill.text.includes(WORDS.when[0]))
  const page = await on.page()
  assert.deepEqual([page.entries.length, page.proposals.map(({ when }) => when), page.version.words], [2, ['看到第 丙 种报错'], '发布了 2 处'])
  assert.deepEqual((await on.ann.call('GET', '/api/skills')).waiting, [])
  // The one that waited goes out later, and what else was published stays.
  assert.equal((await publish(on, page.proposals)).version, 2)
  assert.equal(listOf(await skillOf(on)).length, 3)
})

test('the skill cannot be written: nothing of the entries is published either, all of it waits as before, and the next press does both', async () => {
  // Guards: publish 1 (同一个事务，或一个成另一个必成).
  const on = await teamWithKnowledge(team)
  const all = await night(on, [proposes(QUOTE)], { skill: WORDS })
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  db.exec(`CREATE TRIGGER in_the_way BEFORE INSERT ON skill_versions BEGIN SELECT RAISE(ABORT, 'no room'); END`)
  await assert.rejects(publish(on, all))
  const page = await on.page()
  assert.deepEqual([page.entries, page.version, page.proposals.map(({ id }) => id), page.skill.version, page.skill.draft !== ''], [[], null, all.map(({ id }) => id), 0, true])
  db.exec('DROP TRIGGER in_the_way')
  db.close()
  assert.equal((await publish(on, all)).version, 1)
  assert.equal((await on.page()).entries.length, 1)
})

test('only what an entry says is another: it is found as it reads now, and the skill has no new version', async () => {
  // Guards: publish 1 (只改内容、目录没变的，技能不出新版).
  const on = await teamWithKnowledge(team)
  const id = await on.writes({})
  assert.equal((await skillOf(on)).version, 1, 'an entry that is written down brings the skill along at once')
  const all = await night(on, [proposes(QUOTE, { what: 'change', entry: id, do: '换一个端口：PORT=5434' })])
  const { version: next, lines } = await comesOf(on, all)
  assert.deepEqual([next, lines], [null, []])
  const { count, version } = await publish(on, all)
  assert.deepEqual([count, version, (await entryOf(on, id)).do, (await skillOf(on)).version], [1, 0, '换一个端口：PORT=5434', 1])
})

test('all that an administrator does with an entry brings the skill along in the same step; its other words do not', async () => {
  // Guards: publish 1 (每一处改动都不用再到技能里点一次).
  const on = await teamWithKnowledge(team, { connected: false })
  const id = await on.writes({ when: '要登录预发' })
  const seen = async () => ({ ...await entryOf(on, id) })
  await on.ask(on.ann, 'PUT', `/entries/${id}`, { do: '先跑 make login', rev: (await seen()).rev })
  assert.equal((await skillOf(on)).version, 1)
  await on.ask(on.ann, 'PUT', `/entries/${id}`, { when: '要登录预发或者测试环境', rev: (await seen()).rev })
  assert.deepEqual([(await skillOf(on)).version, listOf(await skillOf(on))], [2, ['要登录预发或者测试环境']])
  const { undo } = await on.ask(on.ann, 'POST', `/entries/${id}/withdraw`, { why: '' })
  assert.deepEqual([(await skillOf(on)).version, listOf(await skillOf(on))], [3, []])
  await on.ask(on.ann, 'POST', '/undo', { undo })
  assert.deepEqual([(await skillOf(on)).version, listOf(await skillOf(on))], [4, ['要登录预发或者测试环境']])
  await on.ask(on.bob, 'POST', '/entries', { ...WHOLE, when: '博想记的' })
  assert.equal((await skillOf(on)).version, 4, 'what waits for an administrator is not in it')
  await on.ask(on.ann, 'POST', `/proposals/${(await on.page()).proposals[0].id}/take`, {})
  assert.deepEqual(listOf(await skillOf(on)).sort(), ['博想记的', '要登录预发或者测试环境'])
  assert.deepEqual((await on.ann.call('GET', '/api/skills')).waiting, [])
})

test('what the agent would have the skill say goes out with that press alone: not with an entry that somebody writes down meanwhile, and not when it is not wanted', async () => {
  // Guards: publish 1 (没发布以前，整理的 AI 写的说法不出去).
  const on = await teamWithKnowledge(team)
  await on.writes({})
  await night(on, [], { skill: WORDS })
  await on.writes({ when: '要登录预发' })
  assert.ok(!(await skillOf(on)).text.includes(WORDS.description))
  const { version, lines } = await comesOf(on, [])
  assert.ok(version === 3 && lines.some(({ how, line }) => how === 'in' && line.includes(WORDS.when[0])), JSON.stringify(lines))
  assert.equal((await on.page(on.bob)).skill.draft, '', 'nobody else is offered it')
  const { undo } = await wantsNone(on)
  assert.equal((await on.page()).skill.draft, '')
  await assert.rejects(publish(on, []), refused('gone'))
  await on.ask(on.ann, 'POST', '/undo', { undo })
  assert.equal((await publish(on, [])).version, 3)
  assert.ok((await skillOf(on)).text.includes(WORDS.description))
})

test('it is taken back in one press as well: the entries, the skill, and all of it waits again', async () => {
  // Guards: publish 1 (撤销).
  const on = await teamWithKnowledge(team)
  await on.writes({ when: '要登录预发' })
  const all = await night(on, [proposes(QUOTE)], { skill: WORDS })
  const { undo } = await publish(on, all)
  assert.deepEqual(listOf(await skillOf(on)).sort(), ['要登录预发', WHOLE.when].sort())
  await on.ask(on.ann, 'POST', '/undo', { undo })
  const [page, skill] = [await on.page(), await skillOf(on)]
  assert.deepEqual([page.entries.length, page.proposals.length, page.skill.draft !== '', skill.version, listOf(skill)], [1, 1, true, 3, ['要登录预发']])
  assert.ok(!skill.text.includes(WORDS.description))
})

test('an administrator puts the words of one right before it goes out: a name that the agent had taken over stands nowhere in the skill, as they have written another “什么时候”', async () => {
  // Guards: publish 1 (在卡片上改；“看一眼有没有人名、客户、地址”).
  const on = await teamWithKnowledge(team)
  const [one] = await night(on, [proposes(QUOTE, { when: '青松商行要对账单的时候' })], { skill: { ...WORDS, topics: [{ name: '对账', repository: '', lines: [{ change: 0, line: '青松商行：对账单' }] }] } })
  const listed = async () => (await comesOf(on, [one])).lines.at(-1).line
  assert.equal(await listed(), '青松商行：对账单')
  const fields = { when: '客户要对账单的时候', do: one.do, good: one.good, repository: one.repository, kind: one.kind }
  await assert.rejects(on.ask(on.bob, 'PUT', `/proposals/${one.id}`, { fields, seal: one.seal }), refused('forbidden'))
  await on.ask(on.ann, 'PUT', `/proposals/${one.id}`, { fields, seal: one.seal })
  const [now] = (await on.page(on.bob)).proposals
  assert.deepEqual([now.when, now.editedBy, await listed()], ['客户要对账单的时候', '安', '客户要对账单的时候'])
  await publish(on, [now])
  const skill = await skillOf(on)
  assert.ok(!skill.text.includes('青松商行') && skill.text.includes('### 对账'), skill.text)
  assert.deepEqual(listOf(skill), ['客户要对账单的时候'])
})

test('an entry with characters that nobody sees, or with what some agents run at once, does not keep the skill from being published, and is not in there like that', async () => {
  // Guards: publish 1 (一条里的怪字符不会让整晚的都发不出去).
  const on = await teamWithKnowledge(team)
  const all = await night(on, [proposes(QUOTE, { when: '跑 !`npm run e2e` 报\u200b错的时候' })], { skill: { ...WORDS, when: ['看到 \ufeff报错'] } })
  assert.equal((await publish(on, all)).version, 1)
  assert.deepEqual(listOf(await skillOf(on)), ['跑 ！`npm run e2e` 报错的时候'])
})

test('whoever is no administrator says what is wrong with one: administrators read it on the card, it is gone once the words were put right, and publishing is not theirs', async () => {
  // Guards: publish 2 (别人能说“不对”，写在管理员那张卡上).
  const on = await teamWithKnowledge(team)
  const [one] = await night(on, [proposes(QUOTE)], {}, on.bob)
  await assert.rejects(on.ask(on.bob, 'POST', `/proposals/${one.id}/wrong`, { why: ' ' }), refused('bad_input'))
  await on.ask(on.bob, 'POST', `/proposals/${one.id}/wrong`, { why: '没说清楚' })
  await on.ask(on.bob, 'POST', `/proposals/${one.id}/wrong`, { why: '照做还是报错' })
  await on.ask(on.cat, 'POST', `/proposals/${one.id}/wrong`, { why: '过时了' })
  const doubtsFor = async (person) => (await on.page(person)).proposals[0].doubts
  assert.deepEqual(await doubtsFor(on.ann), [{ by: '博', isMine: false, why: '照做还是报错' }, { by: '晨', isMine: false, why: '过时了' }], 'the last word of each')
  assert.deepEqual(await doubtsFor(on.bob), [{ by: '博', isMine: true, why: '照做还是报错' }], 'their own, and nobody else’s')
  await assert.rejects(publishes(on, await looksAt(on, [one.id]), on.bob), refused('forbidden'))
  await assert.rejects(on.ask(on.bob, 'POST', '/proposals/leave', {}), refused('forbidden'))
  await on.ask(on.ann, 'PUT', `/proposals/${one.id}`, { fields: { when: one.when, do: 'make db-stop && make db-start', good: one.good, repository: '', kind: one.kind }, seal: (await on.page()).proposals[0].seal })
  assert.deepEqual(await doubtsFor(on.ann), [])
})

test('somebody proposes one, or another standard: every administrator is told, and whoever has not looked by the time that one of them has decided is not told any more', async () => {
  // Guards: found by these tests (没有一个管理员收得到通知；处理过了还说“等你看”).
  const on = await teamWithKnowledge(team, { connected: false })
  assert.deepEqual((await on.page(on.bob)).night.admins, ['安'], 'a member reads whom to ask')
  await on.ann.call('POST', `/api/users/${on.cat.user.id}/promote`)
  const told = async (person) => (await person.call('GET', '/api/session-circle/inbox')).filter(({ block }) => block === 'knowledge').map(({ kind, by }) => `${by.name} ${kind}`)
  await on.ask(on.bob, 'POST', '/entries', WHOLE)
  const { standard, additions, id: basedOn } = await on.ask(on.bob, 'GET', '/standard')
  await on.ask(on.bob, 'PUT', '/standard', { standard: { ...standard, leave: `${standard.leave}\n- 只跑一次的命令。` }, additions, basedOn, why: '太琐碎' })
  assert.deepEqual([await told(on.ann), await told(on.cat), await told(on.bob)], [['博 asked', '博 asked'], ['博 asked', '博 asked'], []])
  await on.ask(on.ann, 'POST', `/proposals/${(await on.page()).proposals[0].id}/take`, {})
  await on.ask(on.ann, 'POST', `/standard/ideas/${(await on.page()).ideas[0].id}`, { isTaken: true })
  assert.deepEqual([await told(on.cat), await told(on.bob)], [[], ['安 settled', '安 settled']])
})

test('two administrators at once: what one of them has published or changed meanwhile, the other one sees before anything of theirs goes out', async () => {
  // Guards: publish 1 (看见的是什么，发出去的就是什么).
  const on = await teamWithKnowledge(team)
  const id = await on.writes({})
  const all = await night(on, [proposes(QUOTE, { what: 'change', entry: id, do: '整理说的办法' }), proposes(QUOTE, { when: '要登录预发' })])
  await on.ann.call('POST', `/api/users/${on.cat.user.id}/promote`)
  const [change, other] = all.map((one) => one.id)
  const [both, second] = [await looksAt(on, [change, other]), await looksAt(on, [other], on.cat)]
  await on.ask(on.cat, 'PUT', `/entries/${id}`, { do: '晨改的办法', rev: (await entryOf(on, id)).rev })
  await assert.rejects(publishes(on, both), refused('changed'))
  assert.deepEqual([(await on.page()).entries.length, (await on.page()).proposals.map(({ isOutdated }) => isOutdated)], [1, [true, false]])
  await publishes(on, second, on.cat)
  await assert.rejects(publishes(on, both), refused('changed', /再看一眼/))
  assert.equal((await entryOf(on, id)).do, '晨改的办法')
  await publish(on, [all[0]])
  assert.equal((await entryOf(on, id)).do, '整理说的办法')
})

test('the server starts again: nobody gets a new version of the skill by that', async () => {
  // Guards: publish 1 (没有人发布，就没有新的一版).
  const on = await teamWithKnowledge(team, { connected: false })
  await on.writes({})
  await on.writes({ when: '要登录预发' })
  await team.end()
  await team.start()
  assert.equal((await skillOf(on)).version, 2)
})
