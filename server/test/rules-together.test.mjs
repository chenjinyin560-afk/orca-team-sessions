/**
 * Two administrators have the settings open, and each changes something. Function review of 12-24, 待办和加入 1: whoever saved
 * last set all of it back to what they had on screen, and what came next was open to the whole team.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer()
const FIRST = { repositories: ['git.example.com/web'], visibility: 'team', keepDays: 0 }

async function twoAdmins() {
  const ann = await team.join('安', 'setup')
  const bob = await team.join('博', (await ann.call('POST', '/api/invites')).code)
  await ann.call('POST', `/api/users/${bob.user.id}/promote`)
  await ann.call('PUT', '/api/rules', FIRST)
  const saves = (who) => (before, change) => who.call('PUT', '/api/rules', { ...before, ...change, before })
  return { ann: saves(ann), bob: saves(bob), rules: () => ann.call('GET', '/api/rules'), plain: (rules) => bob.call('PUT', '/api/rules', rules) }
}

test('what one has changed stays when the other one saves something else', async () => {
  const { ann, bob, rules } = await twoAdmins()
  await ann(FIRST, { visibility: 'private' })
  assert.deepEqual(await bob(FIRST, { repositories: ['git.example.com/web', 'git.example.com/pay'] }), { repositories: ['git.example.com/web', 'git.example.com/pay'], visibility: 'private', keepDays: 0 })
  await ann(FIRST, { keepDays: 30 })
  assert.deepEqual(await rules(), { repositories: ['git.example.com/web', 'git.example.com/pay'], visibility: 'private', keepDays: 30 })
})

test('where both have changed the same, the second one hears what it is now, and nothing of theirs is saved until they have read that', async () => {
  const { ann, bob, rules } = await twoAdmins()
  await ann(FIRST, { visibility: 'private', keepDays: 30 })
  await assert.rejects(bob(FIRST, { keepDays: 7, repositories: [] }), refused('changed_meanwhile', /多少天没用就删，现在是 30 天。你填的还在/))
  assert.deepEqual(await rules(), { ...FIRST, visibility: 'private', keepDays: 30 }, 'and none of it is')
  await bob(await rules(), { keepDays: 7, repositories: [] })
  assert.deepEqual(await rules(), { repositories: [], visibility: 'private', keepDays: 7 })
  await ann({ ...FIRST, keepDays: 30 }, { keepDays: 7 })
  assert.equal((await rules()).keepDays, 7, 'both want the same: there is nothing to ask')
})

test('a panel from before, which does not say what it had on screen, saves all of it as it always did', async () => {
  const { ann, rules, plain } = await twoAdmins()
  await ann(FIRST, { visibility: 'private' })
  await plain({ ...FIRST, keepDays: 30 })
  assert.deepEqual(await rules(), { ...FIRST, keepDays: 30 })
})
