/** A plugin from before draws the page 知识 with a newer server: what it goes through is there, though nothing comes in it any more. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { teamWithKnowledge } from './knowledge-play.mjs'
import { teamServer } from './team-server.mjs'

const team = teamServer()

// Against: with a plugin of 0.2.0-beta.3 or beta.4 none of the three lists of 知识 could be drawn once the server was a newer one.
test('the page, an entry and the standard have what the plugins up to 0.2.0-beta.4 read of them', async () => {
  const on = await teamWithKnowledge(team)
  const [entry] = await on.holds({ when: '要登录预发' })
  const page = await on.page()
  assert.deepEqual(page.roots, [])
  const [{ counts, wrong, cured, trial, doubt, isCuring, origin }] = page.entries
  assert.deepEqual({ counts, wrong, cured, trial, doubt, isCuring, origin }, { counts: { looked: 0, useful: 0, wrong: 0 }, wrong: null, cured: null, trial: null, doubt: null, isCuring: false, origin: 'night' })
  const { said, seen, history } = await on.ann.call('GET', `/api/knowledge/entries/${entry}`)
  assert.deepEqual([said, seen, history.map(({ black }) => black)], [[], [], history.map(() => null)])
  const { trials, sessions } = await on.ann.call('GET', '/api/knowledge/standard')
  assert.deepEqual([trials, sessions], [[], []])
})
