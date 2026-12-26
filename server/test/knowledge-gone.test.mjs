/**
 * A session is shared no longer, or deleted: what the knowledge had written down of it goes in the same moment, wherever that
 * stood, and what was published stays. Looked for in the database itself, as nobody sees all of it on a page.
 *
 * Guards what was decided: 会话一停止共享或者删掉，出处里的原话、会话号、标题、主人一起清掉，历史版本、处理过的提议、每晚整理的
 * 记录里都清；已经发布的知识本身留着. And: 给每晚那个 AI 的目录里，不写会话是谁的、知识是谁发布的.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { looksAt, proposes, publishes, shares, standsIn, teamWithKnowledge } from './knowledge-play.mjs'
import { teamServer } from './team-server.mjs'

const team = teamServer()
const [HERS, HIS] = ['青松商行的单子导出来是空的', '发布前那一步老是卡住']
const TITLE = '青松商行对账'

/**
 * One night over a session of 博's and one of 晨's. Of what came from hers, one is published and then changed, one is not
 * wanted, and one waits; from his, one is published and one is not wanted.
 */
async function afterANight(on) {
  const from = (quote, when) => proposes(quote, { when })
  on.agents.claude.play({ put: [{ do: 'puts', note: `「${TITLE}」里有一处没弄清`, result: { changes: [
    from(HERS, '单子导出来是空的'), from(HERS, '要重启导出'), from(HERS, '要补一张单子'), from(HIS, '发布前卡住'), from(HIS, '要跳过一步')
  ] } }] })
  const { id: his } = await shares(on.cat, [`人 ${HIS}`], { title: '发布' })
  const { id: hers } = await on.quietly(on.bob, [`人 ${HERS}`], { title: TITLE })
  await on.night()
  const { proposals } = await on.page()
  const idOf = (words) => proposals.find(({ when }) => when === words).id
  await publishes(on, await looksAt(on, [idOf('单子导出来是空的'), idOf('发布前卡住')]))
  for (const words of ['要重启导出', '要跳过一步']) await on.ask(on.ann, 'POST', `/proposals/${idOf(words)}/leave`)
  const entry = (await on.page()).entries.find(({ when }) => when === '单子导出来是空的')
  await on.ask(on.ann, 'PUT', `/entries/${entry.id}`, { good: '单子里有数了', rev: entry.rev })
  return { hers, his, entry: entry.id }
}

/** Where the knowledge has something written down that was from her session: its words, its name, its number, or whose it was. */
const leftOf = (id, owner) => Object.fromEntries(Object.entries({ quote: HERS, title: TITLE, id, owner }).map(([what, words]) => [what, standsIn(team.folder, words).filter((table) => table.startsWith('knowledge_'))]))
const NOTHING = { quote: [], title: [], id: [], owner: [] }

const WAYS = {
  'its owner stops sharing it': (on, id) => on.bob.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' }),
  'an administrator deletes it': (on, id) => on.ann.call('DELETE', `/api/sessions/${id}`)
}
for (const [how, goes] of Object.entries(WAYS)) {
  test(`${how}: nothing of it is written down in the knowledge any more, what was published stays, and other sessions are as they were`, async () => {
    const on = await teamWithKnowledge(team)
    const { hers, his, entry } = await afterANight(on)
    const before = leftOf(hers, on.bob.user.id)
    for (const table of ['knowledge_entries', 'knowledge_history', 'knowledge_proposals']) assert.ok(before.quote.includes(table), table)
    assert.ok(before.title.includes('knowledge_runs') && before.owner.includes('knowledge_runs'))

    await goes(on, hers)
    assert.deepEqual(leftOf(hers, on.bob.user.id), NOTHING)
    const page = await on.page(on.cat)
    assert.deepEqual([page.entries.map(({ when }) => when).sort(), page.proposals], [['单子导出来是空的', '发布前卡住'], []])
    assert.deepEqual((await on.finds(on.cat, '单子导出来是空的')).map(({ good }) => good), ['单子里有数了'])
    assert.deepEqual(page.entries.flatMap(({ places }) => places.flatMap(({ sessionId, quote }) => (sessionId ? [[sessionId, quote]] : []))), [[his, HIS]])
    assert.ok(page.night.last.notOpen, 'and of that night nothing is told any more')
    // Going back to an earlier writing of it brings its words back, and not where they were from.
    const [now, first] = (await on.ask(on.ann, 'GET', `/entries/${entry}`)).history
    await on.ask(on.ann, 'POST', `/entries/${entry}/back`, { to: first.id, rev: now.id })
    assert.deepEqual(leftOf(hers, on.bob.user.id), NOTHING)

    // The agent of the next night hears what was not wanted, but not of what was from her session.
    await on.quietly(on.cat, ['人 今天没有别的事'])
    await on.night()
    const last = on.agents.claude.given('LAST.md')
    assert.ok(last.includes('要跳过一步') && !last.includes('要重启导出') && !last.includes('要补一张单子'), last)
  })
}

test('it is only for some of the team from now on: whoever may not open it sees nothing of it, and it is still written down where it was from; once it is not shared at all, no more', async () => {
  const on = await teamWithKnowledge(team)
  const { hers, entry } = await afterANight(on)
  await on.bob.call('PATCH', `/api/sessions/${hers}`, { visibility: 'people', role: 'view', grants: [{ userId: on.ann.user.id, role: 'view' }] })
  const quotes = async (person) => (await on.ask(person, 'GET', `/entries/${entry}`)).places.map(({ quote }) => quote)
  assert.deepEqual([await quotes(on.ann), await quotes(on.cat)], [[HERS], ['']])
  await WAYS['its owner stops sharing it'](on, hers)
  const { quote, title } = leftOf(hers, on.bob.user.id)
  assert.deepEqual([await quotes(on.ann), quote, title], [[''], [], []])
})

test('an administrator takes back what they did a moment ago, and the session has gone in between: its words do not come back with it', async () => {
  const on = await teamWithKnowledge(team)
  const { hers, entry } = await afterANight(on)
  const { undo } = await on.ask(on.ann, 'POST', `/entries/${entry}/withdraw`)
  await WAYS['its owner stops sharing it'](on, hers)
  await on.ask(on.ann, 'POST', '/undo', { undo })
  assert.ok((await on.page()).entries.some(({ id }) => id === entry))
  assert.deepEqual(leftOf(hers, on.bob.user.id), NOTHING)
})

test('the server is updated: what earlier versions had kept of a session that nobody shares any more goes at its start, and so do the tables of what there is no more', async () => {
  const on = await teamWithKnowledge(team)
  const { hers } = await afterANight(on)
  const GONE = ['lookups', 'votes', 'trials', 'checked', 'log', 'roots', 'standard_ideas'].map((name) => `knowledge_${name}`)
  await team.end()
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  for (const table of GONE) db.exec(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, user_id TEXT, json TEXT); INSERT INTO ${table} VALUES (1, 'bob', '{}')`)
  db.prepare(`UPDATE sessions SET visibility = 'private' WHERE id = ?`).run(hers)
  db.close()
  await team.start()
  const { quote, title } = leftOf(hers, on.bob.user.id)
  assert.deepEqual([quote, title], [[], []])
  const after = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  const tables = after.prepare(`SELECT name FROM sqlite_master WHERE name LIKE 'knowledge_%'`).all().map(({ name }) => name)
  after.close()
  assert.deepEqual(GONE.filter((table) => tables.includes(table)), [])
  assert.equal((await on.page()).entries.length, 2, 'what was published is there')
})

test('the agents of the night are not told whose a session is, nor who has published an entry', async () => {
  const on = await teamWithKnowledge(team)
  await on.holds({})
  await on.quietly(on.bob, ['人 今天没有别的事'], { title: '杂事' })
  await on.night()
  const [index, entry, read] = [on.agents.claude.given('sessions-INDEX.md'), on.agents.claude.given('knowledge-1.md'), on.agents.claude.read()]
  assert.ok(index.includes('杂事') && index.includes('git.example.com/shop/web') && entry.includes('port 5433'))
  assert.ok(![index, entry, read].some((text) => /[安博晨]/.test(text)), [index, entry].join('\n'))
})
