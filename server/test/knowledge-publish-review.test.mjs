/**
 * What the review of publishing found (`review #1` to `review #15`), each as it would happen: something goes out that nobody
 * has looked at, reaches somebody that it was not written for, or does not come back with the rest.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { pass } from '../clock.mjs'
import { filesOf, laidOut, numbersIn } from '../knowledge/skill-text.mjs'
import { wordsAlone } from '../skills/rules.mjs'
import { Store } from '../store.mjs'
import { DAY, looksAt, MINUTE, proposes, publishes, shares, stopsSharing, teamWithKnowledge, WHOLE } from './knowledge-play.mjs'
import { refused, teamServer } from './team-server.mjs'
import { removeMember } from './removing.mjs'

const team = teamServer()
const LINES = ['人 数据库端口又被占了', '报错 Error: port 5433 already in use', 'AI 关掉以后，同一条命令过了']
const QUOTE = 'Error: port 5433 already in use'
const WORDS = { description: '碰到报错、要发布之前先来查。', when: ['一条命令报错的时候'], topics: [], note: '写清楚了什么时候来查', why: '三个会话报错以后没有来查' }

/** The skill as it lies on everybody's computer; '' while there is none. */
async function skillText(on) {
  const found = (await on.bob.call('GET', '/api/skills')).skills.find(({ name }) => name === 'team-knowledge')
  if (!found) return ''
  return (await on.bob.call('GET', `/api/skills/${found.id}/files`)).files.map(({ data }) => Buffer.from(data, 'base64').toString('utf8')).join('\n')
}
async function night(on, changes, more = {}) {
  on.agents.claude.play({ put: [{ do: 'puts', result: { changes, ...more } }] })
  const shared = await on.quietly(on.bob, LINES)
  const { why } = await on.night()
  assert.equal(why, '')
  return { shared, all: (await on.page()).proposals }
}
test('a session is not shared any more after the night: what the agent would have the skill say is nobody’s to read or to publish any more', async () => {
  // Guards: review #1.
  const on = await teamWithKnowledge(team)
  await on.holds({})
  const { shared } = await night(on, [], { skill: { ...WORDS, why: '博的会话里说过青松商行' } })
  const looked = await looksAt(on, [])
  await stopsSharing(on.bob, shared.id)
  for (const person of [on.ann, on.cat]) assert.ok(!JSON.stringify(await on.page(person)).includes('青松商行'))
  assert.ok(!JSON.stringify(await on.ask(on.ann, 'POST', '/proposals/preview', { ids: [] })).includes('青松商行'))
  await assert.rejects(publishes(on, looked), refused('gone'))
  const [{ id, rev }] = (await on.page()).entries
  await on.ask(on.ann, 'PUT', `/entries/${id}`, { when: '要登录预发', rev })
  assert.ok(!(await skillText(on)).includes(WORDS.description))
})

test('a change has no tick: nor does the list of the skill say of that entry what the agent wrote for the change, until it goes out as well', async () => {
  // Guards: review #2.
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({ when: '客户要对账单' })
  const topics = [{ name: '对账', repository: '', lines: [{ entry: id, line: '青松商行要对账单，先问老赵' }, { change: 1, line: '登录预发' }] }]
  const { all: [change, other] } = await night(on, [proposes(QUOTE, { what: 'change', entry: id, when: '青松商行要对账单' }), proposes(QUOTE, { when: '要登录预发' })], { skill: { ...WORDS, topics } })
  await publishes(on, await looksAt(on, [other.id]))
  const now = await skillText(on)
  assert.ok(!now.includes('青松商行') && now.includes('客户要对账单') && now.includes('登录预发'), now)
  await publishes(on, await looksAt(on, [change.id]))
  assert.ok((await skillText(on)).includes('青松商行要对账单，先问老赵'))
})

test('a database in which what an agent wrote was put where the words in use are now: nothing of it goes out by itself', async () => {
  // Guards: review #4.
  const on = await teamWithKnowledge(team)
  await on.holds({})
  const before = await skillText(on)
  await team.end()
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  db.prepare('INSERT INTO knowledge_skill (only, json) VALUES (1, ?) ON CONFLICT (only) DO UPDATE SET json = excluded.json').run(JSON.stringify({ ...WORDS, runId: 1 }))
  db.close()
  await team.start()
  await on.page()
  assert.equal(await skillText(on), before)
})

test('somebody is removed and comes back as a member like any other: they do not take back what they published as an administrator', async () => {
  // Guards: review #5.
  const on = await teamWithKnowledge(team)
  const [entry] = await on.holds({})
  await on.ann.call('POST', `/api/users/${on.cat.user.id}/promote`)
  const { undo } = await on.ask(on.cat, 'POST', `/entries/${entry}/withdraw`)
  await removeMember(on.ann, on.cat.user.id)
  const back = await team.join('', (await on.ann.call('POST', `/api/users/${on.cat.user.id}/relogin`)).code)
  assert.deepEqual([back.user.id, back.user.isAdmin], [on.cat.user.id, false])
  await assert.rejects(on.ask(back, 'POST', '/undo', { undo }), refused('forbidden'))
  assert.equal((await on.page()).entries.length, 0)
})

test('what goes out is what was on screen: another administrator’s words or a newer night in between, and it has to be looked at again', async () => {
  // Guards: review #6.
  const on = await teamWithKnowledge(team)
  const { all: [one] } = await night(on, [proposes(QUOTE)], { skill: WORDS })
  await on.ann.call('POST', `/api/users/${on.cat.user.id}/promote`)
  const fields = { when: one.when, do: '晨改的办法', good: one.good, repository: '', kind: one.kind }
  const nobodyPublishes = async (looked) => {
    await assert.rejects(publishes(on, looked), refused('changed'))
    assert.deepEqual((await on.page()).entries, [])
  }
  const [first, { seal }] = [await looksAt(on, [one.id]), (await on.page()).proposals[0]]
  await on.ask(on.cat, 'PUT', `/proposals/${one.id}`, { fields, seal })
  await nobodyPublishes(first)
  // Nor do words that were begun before go over those that somebody has written meanwhile.
  await assert.rejects(on.ask(on.ann, 'PUT', `/proposals/${one.id}`, { fields: { ...fields, do: '安改的办法' }, seal }), refused('changed'))
  const third = await looksAt(on, [one.id])
  await night(on, [], { skill: { ...WORDS, description: '第二晚写的说法。' } })
  await nobodyPublishes(third)
  await publishes(on, await looksAt(on, [one.id]))
  assert.equal((await on.page()).entries[0].do, '晨改的办法')
})

test('one administrator takes back what they published: how the skill reads by what another one has published since, stays', async () => {
  // Guards: review #7.
  const on = await teamWithKnowledge(team)
  // The first run only reads ten of them: so there is something for another one right after it, while the first can still be taken back.
  for (let nth = 0; nth < 11; nth++) await shares(on.bob, LINES)
  pass(31 * MINUTE)
  const finds = async (change, description) => {
    on.agents.claude.play({ put: [{ do: 'puts', result: { changes: [change], skill: { ...WORDS, description } } }] })
    assert.equal((await on.night()).why, '')
    return (await on.page()).proposals[0].id
  }
  const { undo } = await publishes(on, await looksAt(on, [await finds(proposes(QUOTE), '第一次写的说法。')]))
  await on.ann.call('POST', `/api/users/${on.cat.user.id}/promote`)
  const other = await finds(proposes(QUOTE, { when: '要登录预发' }), '第二次写的说法。')
  await publishes(on, await looksAt(on, [other], on.cat), on.cat)
  await on.ask(on.ann, 'POST', '/undo', { undo })
  const now = await skillText(on)
  assert.ok(now.includes('第二次写的说法。') && now.includes('要登录预发') && !now.includes(WHOLE.when), now)
})

test('back to an earlier version: the skill reads as it did then, and it goes back in no other place on its own', async () => {
  // Guards: review #8.
  const on = await teamWithKnowledge(team)
  const { all: [one] } = await night(on, [proposes(QUOTE)], { skill: WORDS })
  await publishes(on, await looksAt(on, [one.id]))
  const { id: version } = (await on.page()).version
  const then = await skillText(on)
  const { all: [other] } = await night(on, [proposes(QUOTE, { when: '要登录预发' })], { skill: { ...WORDS, description: '第二晚写的说法。' } })
  await publishes(on, await looksAt(on, [other.id]))
  const { undo } = await on.ask(on.ann, 'POST', `/versions/${version}`)
  assert.equal(await skillText(on), then)
  await on.ask(on.ann, 'POST', '/undo', { undo })
  assert.ok((await skillText(on)).includes('第二晚写的说法。'))
  const { id } = (await on.ann.call('GET', '/api/skills')).skills.find(({ name }) => name === 'team-knowledge')
  await assert.rejects(on.ann.call('POST', `/api/skills/${id}/back`, { version: 1 }), refused('goes_with', /回到这一版/))
})

test('“都不要” is about what was on screen: what came in since waits', async () => {
  // Guards: review #10.
  const on = await teamWithKnowledge(team)
  await night(on, [proposes(QUOTE)], { skill: WORDS })
  const { proposals, skill } = await on.page()
  const seen = Object.fromEntries(proposals.map(({ id, seal }) => [id, seal]))
  await night(on, [proposes(QUOTE, { when: '要登录预发' })], { skill: { ...WORDS, description: '第二晚写的说法。' } })
  await assert.rejects(on.ask(on.ann, 'POST', '/proposals/leave', { seen, draft: skill.draft }), refused('changed'))
  assert.equal((await on.page()).proposals.length, 2)
  await on.ask(on.ann, 'POST', '/proposals/leave', { seen, draft: (await on.page()).skill.draft })
  assert.deepEqual((await on.page()).proposals.map(({ when }) => when), ['要登录预发'])
})

test('the block for skills is turned off: what is known goes on being published, nothing is written there, and it has all of it once it is on again', async () => {
  // Guards: review #12.
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({})
  const file = path.join(team.folder, 'team-sessions.db')
  const [db, store] = [new DatabaseSync(file), new Store(file)]
  const versions = () => db.prepare(`SELECT count(*) AS count FROM skill_versions v JOIN skills s ON s.id = v.skill_id WHERE s.name = 'team-knowledge'`).get().count
  store.turnFeature('skills', false) // as the command next to the server does
  await on.ask(on.ann, 'PUT', `/entries/${id}`, { when: '要登录预发', rev: (await on.page()).entries[0].rev })
  assert.deepEqual([(await on.page()).entries[0].when, (await on.page()).skill, versions()], ['要登录预发', null, 1])
  store.turnFeature('skills', true)
  pass(2 * MINUTE)
  assert.ok((await skillText(on)).includes('要登录预发'))
  for (const one of [db, store]) one.close()
})

test('the agent only calls a part of the list something else: that is among what is read before it goes out', async () => {
  // Guards: review #14.
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({})
  const words = (name) => ({ ...WORDS, topics: [{ name, repository: '', lines: [{ entry: id, line: WHOLE.when }] }] })
  await night(on, [], { skill: words('端口') })
  await publishes(on, await looksAt(on, []))
  await night(on, [], { skill: words('青松商行的端口') })
  const { version, lines } = await on.ask(on.ann, 'POST', '/proposals/preview', { ids: [] })
  assert.equal(version, 3)
  assert.deepEqual(lines, [{ how: 'out', line: '分组“端口”' }, { how: 'in', line: '分组“青松商行的端口”' }])
})

test('more repositories than a skill can have files: all of the entries are in its list, and it can be published', () => {
  // Guards: review #13.
  const all = Array.from({ length: 700 }, (_, nth) => ({ id: nth + 1, when: `第 ${nth + 1} 种报错`, repository: `git.example.com/shop/r${nth}` }))
  const files = filesOf({ description: '先来查', when: ['报错的时候'] }, laidOut([], all, { entryOf: () => null, isTaken: () => false }))
  assert.ok(files.length < 300, String(files.length))
  assert.equal(numbersIn(files).size, 700)
  assert.doesNotThrow(() => wordsAlone({ name: 'team-knowledge', files, note: '' }))
})

test('the very first that was published was wrong: there is a way back to before it, also after the press on top has gone', async () => {
  // Guards: function #12.
  const on = await teamWithKnowledge(team)
  await on.holds({})
  pass(11 * MINUTE)
  const { undo } = await on.ask(on.ann, 'POST', '/versions/0')
  assert.deepEqual((await on.page()).entries, [])
  await on.ask(on.ann, 'POST', '/undo', { undo })
  assert.equal((await on.page()).entries.length, 1)
})

test('something found stands on two sessions, and one of them is not shared any more: it is gone, for whoever looks and for whoever would publish it', async () => {
  // Guards: function #23.
  const on = await teamWithKnowledge(team)
  const second = '登录预发时又碰到 port 5433'
  on.agents.claude.play({ put: [{ do: 'puts', result: { changes: [proposes(QUOTE, { places: [{ at: '?', quote: QUOTE }, { at: '?', quote: second }] })] } }] })
  await shares(on.bob, LINES)
  const { id: his } = await on.quietly(on.cat, [`人 ${second}`])
  await on.night()
  const [one] = (await on.page()).proposals
  assert.deepEqual([one.places.length, one.until - one.at], [2, 7 * DAY])
  const looked = await looksAt(on, [one.id])
  await stopsSharing(on.cat, his)
  assert.deepEqual([(await on.page()).proposals, (await on.page(on.bob)).proposals], [[], []])
  await assert.rejects(publishes(on, looked), refused('changed'))
})

test('somebody has shared more sessions than fit on a page: each of them can be kept from being read', async () => {
  // Guards: function #18; 待办 #28.
  const on = await teamWithKnowledge(team, { connected: false })
  const { id: oldest } = await shares(on.bob, LINES, { title: '最早的那个' })
  for (let nth = 0; nth < 55; nth++) await shares(on.bob, LINES)
  const { sessions } = await on.ask(on.bob, 'GET', '/reading')
  assert.deepEqual([sessions.length, sessions.some(({ id }) => id === oldest)], [56, true])
})

test('older versions than are shown at first can be read as well, and gone back to', async () => {
  // Guards: function #29.
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({ do: '第 0 种办法' })
  const theEntry = async () => (await on.page()).entries[0]
  for (let nth = 1; nth <= 104; nth++) await on.ask(on.ann, 'PUT', `/entries/${id}`, { do: `第 ${nth} 种办法`, rev: (await theEntry()).rev })
  const { versions, hasMore } = await on.ask(on.ann, 'GET', '/versions')
  const older = await on.ask(on.ann, 'GET', `/versions?before=${versions.at(-1).id}`)
  assert.deepEqual([versions.length, hasMore, older.versions.at(-1).id, older.hasMore], [100, true, 1, false])
  await on.ask(on.ann, 'POST', '/versions/1')
  assert.equal((await theEntry()).do, '第 0 种办法')
})
