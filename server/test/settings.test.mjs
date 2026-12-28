/** What people change in the settings: their own name, and as administrators which pages the team has. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { refused, teamServer, until } from './team-server.mjs'
import { removeMember } from './removing.mjs'

const team = teamServer()
const { join } = team
const invited = async (admin, name) => join(name, (await admin.call('POST', '/api/invites')).code)
const namesFor = async (who) => (await who.call('GET', '/api/users')).map(({ name }) => name).sort()

test('whoever takes another name is called so everywhere, stays who they are, and their Orcas hear it', async () => {
  const ann = await join('安', 'setup')
  const bob = await invited(ann, '博')
  const there = await team.listening(bob, '/api/events')
  assert.deepEqual(await bob.call('PUT', '/api/settings/name', { name: ' 小博\u200b ' }), { name: '小博' }, 'as every name is cleaned')
  assert.deepEqual([await bob.call('GET', '/api/me'), await namesFor(ann)], [{ ...bob.user, name: '小博' }, ['安', '小博'].sort()])
  await until(() => there.heard.some(({ type }) => type === 'me'))
  assert.deepEqual((await ann.call('GET', '/api/log')).map(({ name, text }) => `${name} ${text}`).filter((line) => line.includes('名字')), ['小博 改了名字，原来叫 博'])
})

test('nobody gets a name that somebody has, or that looks the same, nor that of somebody who left; one that says nothing is none', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await invited(ann, 'Bob'), await invited(ann, '晨')]
  await removeMember(ann, cat.user.id)
  for (const name of ['安', 'Ｂob', '晨']) await assert.rejects(ann.call('PUT', '/api/settings/name', { name: name === '安' ? 'Bob' : name }), refused('name_taken'), name)
  for (const name of ['', '  ', '【】', 7, undefined, '长'.repeat(41)]) await assert.rejects(ann.call('PUT', '/api/settings/name', { name }), refused('bad_input'), String(name))
  assert.deepEqual(await bob.call('PUT', '/api/settings/name', { name: 'Ｂob' }), { name: 'Bob' }, 'their own is nobody else’s')
  assert.deepEqual(await namesFor(ann), ['Bob', '安'].sort())
})

// Against: 小王 took another name, 小周 took his; 小王's old computer lost its login and was told to ask for a code by its old name, and got one that made it 小周.
test('what somebody was called before goes to nobody else, whether they take it or join with it; asked for by it, the code for signing in again is for whoever had it', async () => {
  const li = await join('小李', 'setup')
  const [wang, zhou] = [await invited(li, '小王'), await invited(li, '小周')]
  const isCalled = (who, name) => who.call('PUT', '/api/settings/name', { name })
  await isCalled(wang, '王工')
  await assert.rejects(isCalled(zhou, '小王'), refused('name_taken', /以前用过/))
  await assert.rejects(invited(li, '小王'), refused('name_taken', /如果就是你，请管理员在“成员”里给你“重新登录码”/))
  assert.equal(team.store.findUserByName('小王').id, wang.user.id, 'also for the command on the server')
  assert.deepEqual(await isCalled(wang, '小王'), { name: '小王' }, 'they can have it back')
  await assert.rejects(isCalled(zhou, '王工'), refused('name_taken'))
})

test('names from before this was kept apart are known from what people did', async () => {
  const li = await join('小李', 'setup')
  const [wang, zhou] = [await invited(li, '小王'), await invited(li, '小周')]
  await wang.call('PUT', '/api/settings/name', { name: '王工' })
  await team.end()
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  db.exec('DROP TABLE former_names')
  db.close()
  await team.start()
  await assert.rejects(zhou.call('PUT', '/api/settings/name', { name: '小王' }), refused('name_taken'))
  assert.equal(team.store.findUserByName('小王').name, '王工')
})

test('an administrator turns a page off and on again: it is there for nobody meanwhile, everybody hears it, and what is in it stays', async () => {
  const ann = await join('安', 'setup')
  const bob = await invited(ann, '博')
  const pages = async () => (await ann.call('GET', '/api/settings/pages')).map(({ label, isOn }) => [label, isOn])
  assert.deepEqual(await pages(), [['飞书', true], ['知识', true], ['技能', true]])
  const there = await team.listening(bob, '/api/events')
  const heard = (type) => there.heard.filter((one) => one.type === type)
  await ann.call('PUT', '/api/settings/pages/knowledge', { isOn: false })
  await until(() => heard('features').length === 1)
  assert.deepEqual([await pages(), (await bob.call('GET', '/api/features')).off], [[['飞书', true], ['知识', false], ['技能', true]], ['knowledge']])
  assert.deepEqual(heard('notice').map(({ data }) => data.text), ['管理员 安 关掉了知识，以前的都还在，再打开就有'])
  await ann.call('PUT', '/api/settings/pages/knowledge', { isOn: false })
  await ann.call('PUT', '/api/settings/pages/knowledge', { isOn: true })
  await until(() => heard('features').length === 2)
  assert.deepEqual([(await bob.call('GET', '/api/features')).off, heard('notice').length], [[], 2], 'what is so already is no news')
})

test('only administrators do that, and only with what is a page', async () => {
  const ann = await join('安', 'setup')
  const bob = await invited(ann, '博')
  await assert.rejects(bob.call('GET', '/api/settings/pages'), refused('forbidden'))
  await assert.rejects(bob.call('PUT', '/api/settings/pages/feishu', { isOn: false }), refused('forbidden'))
  for (const [name, isOn] of [['queue', false], ['settings', false], ['nothing', false], ['feishu', 'no'], ['feishu', undefined]]) await assert.rejects(ann.call('PUT', `/api/settings/pages/${name}`, { isOn }), refused('bad_input'), `${name} ${isOn}`)
  assert.deepEqual((await ann.call('GET', '/api/features')).off, [])
})
