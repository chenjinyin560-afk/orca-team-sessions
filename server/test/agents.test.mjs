/** Sessions of another agent than Claude on the server: whose they are is told of each, and what cannot be done with them is refused. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { agentOf, sourceIdOf, sourceOf } from '../../host/agents.mjs'
import { RELEASE } from '../../host/release.mjs'
import { needsOlder as needsReleased } from '../../test/released.mjs'
import { Store } from '../store.mjs'
import { releasedServer } from './released-server.mjs'
import { refused, teamServer } from './team-server.mjs'

const run = promisify(execFile)
const team = teamServer({}, { started: false })
const { onReleased, invite } = releasedServer(team)
const CODEX = agentOf('codex')
const THREAD = '01a00000-1111-7222-8333-444444444444'
/** A command that is run next to the server of this test. @returns what it says */
const command = async (name, ...how) => (await run(process.execPath, [fileURLToPath(new URL(`../${name}.mjs`, import.meta.url)), ...how], { env: { DATA: team.folder } })).stdout.trim()

/** 安, whose computer has a session of Codex's and one of Claude's, both shared with the team, and 博. */
async function shared() {
  await team.start()
  const ann = await team.join('安', 'setup')
  const bob = await team.join('博', await invite(ann))
  const { id: hostId } = await ann.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const add = async (sourceId, title, more = { shared: true, access: { visibility: 'team', role: 'edit' } }) => {
    const { id } = await ann.call('POST', '/api/sessions', { hostId, sourceId, title, project: 'web', remote: 'git.example.com/team/web', ...more })
    if (id) await bring(id, [title])
    return id
  }
  const bring = (id, texts) => ann.call('PUT', `/api/sessions/${id}/items`, {
    hostId, currentFrom: 0, items: texts.map((text, at) => ({ id: `${id} ${at}`, kind: 'user', at: '2026-12-23T08:00:00.000Z', blocks: [{ t: 'text', text }] }))
  })
  const codex = sourceIdOf(CODEX, THREAD)
  return { ann, bob, hostId, add, bring, codex, id: await add(codex, '修支付'), claudes: await add('11111111-2222-4333-8444-555555555555', '修登录') }
}

test('the name of a session says of which agent it is, and Claude’s is the plain one that it always was', () => {
  const [codexs, claudes] = [sourceIdOf(CODEX, THREAD), sourceIdOf(agentOf('claude'), THREAD)]
  assert.deepEqual([codexs, claudes], [`codex:${THREAD}`, THREAD])
  assert.deepEqual([sourceOf(codexs), sourceOf(claudes)], [{ agent: { kind: 'codex', name: 'Codex' }, id: THREAD }, { agent: { kind: 'claude', name: 'Claude' }, id: THREAD }])
  assert.deepEqual(sourceOf('brand-new:7').agent, { kind: 'brand-new', name: 'brand-new' }, 'one that this program does not know goes by what Orca calls it')
})

test('everyone who is told of a session is told of which agent it is, in every list and by itself', async () => {
  const { ann, bob, id, claudes } = await shared()
  for (const one of [ann, bob]) {
    const listed = new Map((await one.call('GET', '/api/sessions')).map((session) => [session.id, session.agent]))
    assert.deepEqual([listed.get(id), listed.get(claudes)], [CODEX, agentOf('claude')])
    assert.deepEqual((await one.call('GET', `/api/sessions/${id}`)).agent, CODEX)
  }
  assert.equal((await bob.call('GET', '/api/sessions')).some((session) => 'sourceId' in session), false, 'what it is called in its owner’s files is still theirs to know')
})

test('of no agent anything is stored by itself, and when its owner stops sharing a session, it is gone', async () => {
  const { ann, bob, add, id, claudes } = await shared()
  assert.equal(await add('codex:01a00000-1111-7222-8333-555555555555', '没共享过', { shared: false }), null)
  assert.equal(await add('22222222-2222-4333-8444-555555555555', 'Claude 的也一样', { shared: false }), null)
  for (const one of [id, claudes]) await ann.call('PATCH', `/api/sessions/${one}`, { visibility: 'private' })
  assert.deepEqual(await ann.call('GET', '/api/sessions'), [])
  await assert.rejects(bob.call('GET', `/api/sessions/${id}`), refused('not_found'))
})

test('a program that takes every session for one of Claude’s is told to be updated when it wants to copy this one', async () => {
  const { ann, bob, id, claudes } = await shared()
  const { id: hostId } = await bob.call('POST', '/api/hosts', { name: '博的电脑', place: 'local' })
  const copy = (one) => bob.call('POST', `/api/sessions/${one}/takeover`, { hostId, sourceId: crypto.randomUUID() })
  await assert.rejects(copy(id), refused('other_agent', /^这是 Codex 的会话，请先更新插件$/))
  assert.equal((await copy(claudes)).items.length, 1)
  await assert.rejects(bob.call('POST', `/api/sessions/${claudes}/messages`, { text: '在吗' }), refused('offline'))
})

test('a plugin from before there were other agents than Claude is not told of theirs, in no list, no search and not by name: it would show them as Claude’s', async () => {
  const { bob, id, claudes, bring, ann } = await shared()
  const old = (where) => team.from('203.0.113.7', bob, where, String(RELEASE))
  for (const query of ['', '?search=修', '?running=1']) {
    const wanted = query === '?running=1' ? [] : [claudes]
    assert.deepEqual((await old(`/api/sessions${query}`)).map((session) => session.id), wanted)
  }
  for (const where of ['', '/items']) assert.equal((await old(`/api/sessions/${id}${where}`)).code, 'not_found')
  assert.equal((await bob.call('GET', '/api/sessions')).length, 2, 'and one that knows them is')
  await bring(id, ['修支付', '新说的'])
  assert.equal((await ann.call('GET', `/api/sessions/${id}`)).agent.kind, 'codex')
})

test('nor is it told of a project in which there are only sessions of such an agent (Gemini, all agents, 12)', async () => {
  const { ann, bob, add } = await shared()
  await add(sourceIdOf(CODEX, '01a00000-1111-7222-8333-555555555555'), '只有它', { project: 'only-codex', remote: 'git.example.com/team/only-codex', shared: true, access: { visibility: 'team', role: 'view' } })
  const projects = async (who, says) => (await team.from('203.0.113.7', who, '/api/projects', says)).toSorted()
  assert.deepEqual([await projects(bob, String(RELEASE)), await projects(ann, String(RELEASE))], [['web'], ['web']])
  assert.deepEqual((await bob.call('GET', '/api/projects')).toSorted(), ['only-codex', 'web'])
})

test('words get into one from whoever its owner lets; one that is closed is opened first, once for all that come meanwhile, and one that cannot be says why', async () => {
  // Guards: every closed session of Codex' refused all words, from the panel and from Feishu, as only one that was in a chat already was even asked (2026-12-24, on the first beta).
  const { ann, bob, hostId, id } = await shared()
  const typed = []
  let [isInChat, opened, whyNot] = [false, 0, '']
  const adds = []
  const stop = new AbortController()
  await new Promise((resolve) => {
    void ann.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type !== 'call') return
      const isIn = data.method !== 'say' || isInChat
      if (data.method === 'say' && isIn) typed.push(data.params.text)
      void ann.call('POST', `/api/calls/${data.callId}`, isIn ? { value: null } : { error: { code: 'closed', message: '这个会话没有打开' } }).catch(() => {})
    }, stop.signal)
  })
  try {
    const say = (who, text) => who.call('POST', `/api/sessions/${id}/messages`, { text })
    const at = (state, inChat) => ann.call('PUT', `/api/sessions/${id}/state`, { hostId, state, inChat })
    await assert.rejects(say(ann, '在吗'), refused('closed'), 'her Orca is not there to open it')
    await new Promise((resolve) => void ann.listen('/api/events', ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type !== 'call') return
      if (data.method !== 'open') return void ann.call('POST', `/api/calls/${data.callId}`, { value: null }).catch(() => {})
      opened++
      adds.push(data.params.addsFolder ?? false)
      setTimeout(() => {
        isInChat = whyNot === ''
        void ann.call('POST', `/api/calls/${data.callId}`, whyNot ? { error: { code: 'no_way_in', message: whyNot } } : { value: data.params.addsFolder ? { addedFolder: 'pay' } : {} }).catch(() => {})
      }, 100)
    }, stop.signal))
    whyNot = '这个会话正开在主人的一个终端里'
    await assert.rejects(say(bob, '在吗'), refused('no_way_in', /正开在主人的一个终端里/))
    ;[whyNot, opened] = ['', 0]
    await Promise.all(['一', '二', '三'].map((text) => say(bob, text)))
    assert.deepEqual([opened, typed.splice(0).sort()], [1, ['一', '三', '二'].sort()])
    await at('idle', true)
    assert.equal((await bob.call('GET', `/api/sessions/${id}`)).inChat, true)
    await say(bob, '在吗')
    await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'view' })
    await assert.rejects(say(bob, '还在吗'), refused('forbidden'))
    await say(ann, '我自己的')
    await at('unknown', false)
    isInChat = false
    await say(ann, '关了以后的')
    assert.deepEqual([opened, typed.splice(0)], [2, ['在吗', '我自己的', '关了以后的']])

    // Where its folder has to be added to Orca first, its owner's plugin does that whoever wrote (item 9); which one it was, only they are told.
    const asks = (who, text) => who.call('POST', `/api/sessions/${id}/messages`, { text, addsFolder: true })
    await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'edit' })
    adds.length = 0
    isInChat = false
    assert.equal((await asks(bob, '同事的')).addedFolder, undefined)
    isInChat = false
    assert.equal((await asks(ann, '本人的')).addedFolder, 'pay')
    assert.deepEqual([adds, typed], [[false, true], ['同事的', '本人的']])
  } finally {
    stop.abort()
  }
})

// Against: the workspace was deleted once the work was done, and whoever wrote there heard nothing for good.
test('9 号：the folder of a session is gone: its owner’s Orca has it go on in another file, and the message goes into that, once; only the owner hears where', async () => {
  const { ann, bob, hostId, id } = await shared()
  const [typed, stop] = [[], new AbortController()]
  const { sourceId, title, project } = await ann.call('GET', `/api/sessions/${id}`)
  let [goesOnIn, times] = [null, 0]
  const answers = (where, answer) => new Promise((resolve) => void ann.listen(where, async ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type === 'call') await ann.call('POST', `/api/calls/${data.callId}`, await answer(data)).catch(() => {})
  }, stop.signal))
  try {
    await answers(`/api/hosts/${hostId}/events`, ({ method, params }) => {
      if (method !== 'say') return { value: null }
      if (params.sessionId !== goesOnIn) return { error: { code: 'folder_gone', message: '这个会话的文件夹不在了，话送不进去' } }
      typed.push(params.text)
      return { value: { queued: null } }
    })
    const say = (who, text) => who.call('POST', `/api/sessions/${id}/messages`, { text, addsFolder: true })
    await assert.rejects(say(bob, '在吗'), refused('folder_gone', /文件夹不在了/), 'nobody can have it go on')
    await answers('/api/events', async ({ method, params }) => {
      if (method !== 'open') return { value: null }
      goesOnIn = `${sourceId}-${++times}`
      await ann.call('POST', '/api/sessions', { hostId, sourceId: goesOnIn, title, project, branch: 'main', commit: 'abc', remote: '', version: '1', continues: id })
      return { value: { goesOnIn } }
    })
    assert.deepEqual(await say(bob, '同事的'), { repeated: false })
    goesOnIn = null // and that one is deleted, too
    assert.deepEqual(await say(ann, '本人的'), { repeated: false })
    assert.deepEqual([typed, times, (await ann.call('GET', `/api/sessions/${id}`)).sourceId], [['同事的', '本人的'], 2, `${sourceId}-2`])
  } finally {
    stop.abort()
  }
})

test('where nobody knows whether one is open, that is what everybody is told; it does not count as running, and after its computer was away it is that again', async () => {
  const { ann, bob, hostId, id, claudes } = await shared()
  const at = async (one) => (await bob.call('GET', `/api/sessions/${one}`)).state
  const running = async () => (await bob.call('GET', '/api/sessions?running=1')).map((session) => session.id)
  await ann.call('PUT', `/api/sessions/${id}/state`, { hostId, state: 'unknown' })
  assert.deepEqual([await at(id), await running()], ['unknown', []])
  for (const one of [id, claudes]) await ann.call('PUT', `/api/sessions/${one}/state`, { hostId, state: 'working' })
  assert.equal((await running()).length, 2)
  await team.end()
  const store = new Store(path.join(team.folder, 'team-sessions.db'))
  store.loseSessions(hostId)
  store.closeLostSessions(hostId) // that computer is back, and says nothing of them
  assert.deepEqual([store.getSession(id).state, store.getSession(claudes).state], ['unknown', 'closed'])
  store.close()
})

test('while the block is off, nothing more of Codex is taken in and nobody writes into it; what is stored can be read, and goes on afterwards', async () => {
  const { ann, bob, hostId, id, codex, add, bring } = await shared()
  const titles = async (query = '') => (await bob.call('GET', `/api/sessions${query}`)).map(({ title }) => title).sort()
  assert.match(await command('switch', 'off', 'codex'), /^codex 关掉了/)
  assert.deepEqual([await titles(), await titles('?search=修')], [['修支付', '修登录'].sort(), ['修支付', '修登录'].sort()], 'what is shared already can be read')
  const off = refused('agent_off', /^团队服务器现在不收 Codex 的会话$/)
  await assert.rejects(bring(id, ['修支付', '新说的']), off)
  await assert.rejects(ann.call('POST', `/api/sessions/${id}/items`, { hostId, changes: [] }), off)
  await assert.rejects(ann.call('PUT', `/api/sessions/${id}/state`, { hostId, state: 'idle', title: '新标题' }), off)
  await assert.rejects(add(codex, '修支付'), off)
  await assert.rejects(ann.call('POST', `/api/hosts/${hostId}/call`, { method: 'share', params: { sessionId: codex, access: { visibility: 'team' } } }), off, 'its computer is not even asked')
  await command('switch', 'on', 'codex')
  assert.deepEqual(await titles(), ['修支付', '修登录'].sort())
  await bring(id, ['修支付', '新说的'])
  assert.equal((await bob.call('GET', `/api/sessions/${id}/items`)).length, 2)
})

test('before the update is taken back, they are put by on the server: the released one would show and hand them out as Claude’s', needsReleased, async () => {
  const { ann, bob, claudes } = await shared()
  await team.end()
  assert.match(await command('step-back'), /共享着的 1 个先收起来了/)
  await onReleased([ann, bob], async () => {
    assert.deepEqual((await bob.call('GET', '/api/sessions')).map(({ id }) => id), [claudes])
  })
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  assert.deepEqual({ ...database.prepare(`SELECT count(*) AS items FROM items WHERE json LIKE '%修支付%'`).get() }, { items: 0 })
  database.close()
})
