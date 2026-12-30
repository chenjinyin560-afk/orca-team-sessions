/** Colleagues' sessions on the left of an Orca: that they stand there, that they can be written into, and that nothing else can be done. */
import assert from 'node:assert/strict'
import net from 'node:net'
import { after, test } from 'node:test'
import { newKeys, openMachine, PATIENCE, personFor } from '../orca-side/index.mjs'
import { paneOf } from '../orca-side/machine.mjs'
import { FOLLOWS, NOT_HERE } from '../orca-side/quiet.mjs'
import { openBox, sealBox } from '../orca-side/wire.mjs'
import { orcaWith } from './orca-side-orca.mjs'

const machines = []
after(() => Promise.all(machines.map((one) => one.close())))
PATIENCE.cut = 40
const WANGS = 'a1'.repeat(32)

const LI = { id: 'li-callback', title: '支付回调偶尔丢失', owner: '小李', ownerId: 'u-li', project: 'pay', agent: { kind: 'claude', name: 'Claude' }, state: 'idle', updatedAt: 200, canOpen: true, canEdit: true, mine: false, model: 'claude-opus-5', preview: { from: 'agent', text: '先处理这一处。' }, doing: null }
const text = (seq, kind, words) => ({ seq, id: `i${seq}`, kind, at: new Date(1_800_000_000_000 + seq * 1000).toISOString(), blocks: [{ t: 'text', text: words }] })

/** A team server that has these sessions, and a machine for 小王 with an Orca at it. */
async function scene(sessions, how) {
  const server = {
    sessions: structuredClone(sessions), items: { 'li-callback': [text(1, 'user', '看看回调'), text(2, 'assistant', '先处理这一处。')] }, sent: [],
    /** What the Orca of its owner says; a server from before knows nothing of that. */
    acts: () => { throw Object.assign(new Error('没有这个接口'), { code: 'no_route' }) },
    queue: () => { throw Object.assign(new Error('没有这个接口'), { code: 'no_route' }) },
    call: async (method, path, body) => {
      if (path.startsWith('/api/sessions?')) return structuredClone(server.sessions)
      if (path.startsWith('/api/side-acts/')) return server.acts(body)
      const [, id, what] = /^\/api\/sessions\/([^/]+)\/(\w+)/.exec(path)
      if (what === 'items') return structuredClone(server.items[id] ?? [])
      if (what === 'queue') return server.queue(method, body)
      if (what === 'files') throw Object.assign(new Error('没有这个接口'), { code: 'no_route' }) // a server from before
      server.sent.push({ id, ...body })
      return { repeated: false, ...server.takes }
    }
  }
  const person = personFor({ link: server, me: { id: 'u-wang', name: '小王' }, ...how })
  await person.read()
  const logins = new Map([[WANGS, person]])
  const machine = await openMachine({ port: 0, keys: newKeys(), personOf: (token) => logins.get(token) ?? null, version: '1.4.318' })
  machines.push(machine)
  return { server, person, machine, logins, code: machine.codeFor(WANGS), orca: await orcaWith(machine.codeFor(WANGS)) }
}

test('the encryption is that of NaCl', () => {
  // From the tests of NaCl itself (secretbox.c): the first bytes of what comes out are enough to tell.
  const key = Buffer.from('1b27556473e985d462cd51197a9a46c76009549eac6474f206c4ee0844f68389', 'hex')
  const nonce = Buffer.from('69696ee955b62b73cd62bda875fc73d68219e0036b7a0b37', 'hex')
  const words = Buffer.from('be075fc53c81f2d5cf141316ebeb0c7b5228c52a4c62cbd44b66849b64244ffce5ecbaaf33bd751a1ac728d45e6c61296cdc3c01233561f41db66cce314adb310e3be8250c46f06dceea3a7fa1348057e2f6556ad6b1318a024a838f21af1fde048977eb48f59ffd4924ca1c60902e52f0a089bc76897040e082f937763848645e0705', 'hex')
  const box = sealBox(words, nonce, key)
  assert.equal(box.subarray(0, 32).toString('hex'), 'f3ffc7703f9400e52a7dfb4b3d3305d98e993b9f48681273c29650ba32fc76ce')
  assert.deepEqual(openBox(box, nonce, key), words)
  box[20] ^= 1
  assert.equal(openBox(box, nonce, key), null)
})

test('an Orca gets in in each of the ways that it has, and only with this login', async () => {
  const { code, machine, logins } = await scene([LI])
  for (const framing of ['legacy', 'salsa', 'aes']) {
    const orca = await orcaWith(code, { framing })
    const { runtimeProtocolVersion, appVersion, hostPlatform } = await orca.ask('status.get')
    assert.deepEqual([runtimeProtocolVersion, appVersion, hostPlatform], [3, '1.4.318', 'linux'], framing)
    orca.close()
    await assert.rejects(orcaWith(code, { framing, token: 'b2'.repeat(32) }), /unauthorized/, framing)
  }
  const orca = await orcaWith(code)
  logins.delete(WANGS)
  machine.forgets(WANGS)
  assert.equal((await orca.isClosed()).code, 4001)
  await assert.rejects(orcaWith(code), /unauthorized/)
})

test('nobody gets in with no login, or with something that is none', async () => {
  // Whoever says of everything that it knows it: what is no login does not get that far.
  const { person } = await scene([LI])
  const machine = await openMachine({ port: 0, keys: newKeys(), personOf: () => person, version: '1.4.318' })
  machines.push(machine)
  for (const framing of ['legacy', 'aes']) for (const token of ['', null, 0, [], WANGS.slice(1, 40), `${WANGS} `, WANGS.toUpperCase()]) {
    await assert.rejects(orcaWith(machine.codeFor(WANGS), { framing, token }), /unauthorized/, `${framing} ${JSON.stringify(token)}`)
  }
})

test('a page in a browser does not get in', async () => {
  const { machine } = await scene([LI])
  const answer = fetch(`http://127.0.0.1:${machine.port}/`, { headers: { connection: 'Upgrade' } })
  assert.equal((await answer).status, 404)
  await assert.rejects(new Promise((resolve, reject) => {
    import('node:http').then(({ default: http }) => http.get({ port: machine.port, host: '127.0.0.1', headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-key': 'x', origin: 'https://example.com' } }).on('upgrade', resolve).on('error', reject))
  }))
})

test('what never ends is not gathered up', async () => {
  const { machine } = await scene([LI])
  const tcp = net.connect(machine.port, '127.0.0.1')
  const isOver = new Promise((resolve) => tcp.on('close', resolve))
  tcp.on('error', () => {})
  tcp.write('GET / HTTP/1.1\r\nhost: x\r\nconnection: Upgrade\r\nupgrade: websocket\r\nsec-websocket-key: x\r\n\r\n')
  const part = Buffer.concat([Buffer.from([1, 127]), Buffer.alloc(8), Buffer.alloc(1024 * 1024)])
  part.writeBigUInt64BE(1024n * 1024n, 2)
  for (let n = 0; n < 20; n++) { tcp.write(part); part[0] = 0 }
  await isOver
})

test('on the left stand the colleagues with their projects and the sessions in them, and none of one’s own', async () => {
  const { orca } = await scene([
    LI, { ...LI, id: 'li-refunds', title: '补两条测试', agent: { kind: 'codex' }, updatedAt: 300 }, { ...LI, id: 'li-login', title: '你好', note: '登录报错', project: 'web' },
    { ...LI, id: 'wangs-own-one', title: '我自己的', owner: '小王', ownerId: 'u-wang', mine: true }, { ...LI, id: 'not-for-him', canOpen: false }, { ...LI, id: 'zhang-exports', title: '导出超时', owner: '小张', ownerId: 'u-zhang', project: 'order' }
  ])
  const { repos } = await orca.ask('repo.list', { deferInlineIcons: true })
  assert.deepEqual(repos.map(({ displayName }) => displayName), ['小李', '小张'])
  const { worktrees } = await orca.ask('worktree.detectedList', { repo: repos[0].id })
  assert.deepEqual(worktrees.map(({ displayName, lastActivityAt }) => [displayName, lastActivityAt]), [['pay', 0], ['web', 0]], 'and by what was used last they come after one’s own')
  assert.deepEqual(worktrees.map(({ id }) => id.split('/').at(-1)), ['小李的 pay', '小李的 web'], 'which is all that Orca can call them until it is connected')
  const { snapshots, authoritative } = await orca.ask('session.tabs.listAll', {})
  assert.ok(authoritative)
  assert.deepEqual(snapshots.map(({ tabs }) => tabs.map(({ title, agent }) => `${agent} ${title}`)), [['claude 支付回调偶尔丢失', 'codex 补两条测试'], ['claude 登录报错'], ['claude 导出超时']])
  const { agents } = await orca.ask('agent.list', {})
  assert.ok(agents.some(({ title }) => title === '你好') && !JSON.stringify(agents).includes('登录报错'), 'what this person calls one is for their eyes: what their agents read may be shared with others')
})

test('a name with a slash in it is not cut where Orca takes the last piece of a path for it', async () => {
  const { orca } = await scene([{ ...LI, owner: '小李(外包/测试)', project: 'shop\\web' }])
  const { repos: [{ id, path }] } = await orca.ask('repo.list', {})
  const { worktrees: [worktree] } = await orca.ask('worktree.detectedList', { repo: id })
  assert.deepEqual([path, worktree.path].map((one) => one.split(/[\\/]/).at(-1)), ['小李(外包∕测试)', '小李(外包∕测试)的 shop∕web'])
  assert.equal(worktree.displayName, 'shop\\web')
})

test('14 号: a colleague’s session is at work or at rest; it never asks for this person, and nothing of it is news', async () => {
  const at = (id, more) => ({ ...LI, id, title: id, ...more })
  const { orca, server, person } = await scene([
    at('at-work-now', { state: 'working', doing: { name: 'Bash', about: 'npm test' } }), at('waits-for-li', { state: 'waiting', doing: { name: 'Bash', about: 'npm run deploy' } }),
    at('is-at-rest'), at('is-cut-off', { state: 'closed', lastState: 'working' })
  ])
  const status = orca.follow('agentSession.subscribeStatus', {})
  const { sessions } = await status.came(({ type }) => type === 'snapshot')
  const by = Object.fromEntries(sessions.map((one) => [one.sessionId, one]))
  assert.deepEqual([by['at-work-now'].status, by['at-work-now'].toolName, by['at-work-now'].toolInput], ['working', 'Bash', 'npm test'])
  assert.deepEqual(['waits-for-li', 'is-at-rest', 'is-cut-off'].map((id) => [by[id].status, by[id].conversationName, by[id].lastAssistantMessage]), [
    [null, '在等小李 · waits-for-li', '在等 小李：npm run deploy'], [null, 'is-at-rest', '先处理这一处。'], [null, '没连上 · is-cut-off', '小李 的电脑没连上，现在送不到。']
  ], 'what is the matter comes first, as the row has room for a few words')
  assert.ok(sessions.every(({ keepRunningOnClose }) => keepRunningOnClose), 'closing one’s tab ends nothing')
  const { marks } = await orca.ask('agentActivity.marks', {})
  assert.ok(sessions.every(({ sessionId }) => marks.acknowledgedAgentsByPaneKey[paneOf(sessionId)] > Date.now()))
  server.sessions[2].state = 'working'
  person.hear({ type: 'sessions' })
  assert.equal((await status.came((one) => one.type === 'status' && one.session.sessionId === 'is-at-rest')).session.status, 'working')
})

test('14 号: with the line to the team server gone, none is said to be at work, until it is back; one that is gone for a moment is no news', async () => {
  const { orca, person } = await scene([{ ...LI, state: 'working', doing: { name: 'Bash', about: 'npm test' } }])
  const status = orca.follow('agentSession.subscribeStatus', {})
  await status.came(({ type }) => type === 'snapshot')
  person.hear({ type: 'disconnected' })
  person.hear({ type: 'connected' })
  await new Promise((resolve) => setTimeout(resolve, 80))
  assert.ok(status.all.every(({ session }) => !session || session.status === 'working'))
  for (let n = 0; n < 3; n++) person.hear({ type: 'disconnected' }) // each try that fails
  const cut = await status.came(({ session }) => session?.status === null)
  assert.deepEqual([cut.session.conversationName, cut.session.lastAssistantMessage], ['没连上 · 支付回调偶尔丢失', '你的 Orca 没连上团队服务器，现在送不到。'])
  status.clear()
  person.hear({ type: 'connected' })
  assert.equal((await status.came(({ session }) => session?.status === 'working')).session.conversationName, '支付回调偶尔丢失')
})

test('whatever a title is, Orca takes it as a name', async () => {
  const { orca } = await scene([{ ...LI, title: `看看\n支付\u202e回调${'很长'.repeat(150)}` }])
  const { sessions: [{ conversationName }] } = await orca.follow('agentSession.subscribeStatus', {}).came(({ type }) => type === 'snapshot')
  assert.ok(conversationName.startsWith('看看 支付 回调很长') && conversationName.length === 200, conversationName)
})

test('the place of a chat is what Orca calls it', () => {
  // Worked out with Orca's own chatPaneKey (chat-pane-address.ts) for this name.
  assert.match(paneOf('li-callback'), /^structured-agent-session-li-callback:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/)
})

test('a session opens with what was said in it; what is written goes in and what is answered comes', async () => {
  const { orca, server, person } = await scene([LI])
  const { page } = await orca.ask('agentSession.history', { sessionId: 'li-callback', direction: 'tail', limit: 75 })
  assert.deepEqual(page.items.filter(({ body }) => body.kind === 'message').map(({ body }) => body.blocks[0].text), ['小李：看看回调', '先处理这一处。'])
  const chat = orca.follow('agentSession.subscribe', { sessionId: 'li-callback', cursor: page.liveCursor })
  await chat.came(({ type }) => type === 'snapshot')
  const envelope = { sessionId: 'li-callback', clientOperationId: 'op-1', expectedRuntimeFence: 1, payloadFingerprint: 'f' }
  const { ok, value } = await orca.ask('agentSession.send', { envelope, body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '加个重试' }] } })
  assert.deepEqual([ok, value.clientMessageId], [true, 'op-1'])
  assert.deepEqual(server.sent, [{ id: 'li-callback', text: '加个重试', messageId: 'op-1' }])
  server.items['li-callback'].push(text(3, 'user', '【小王】加个重试'), text(4, 'assistant', '加好了。'))
  person.hear({ type: 'items', data: { sessionId: 'li-callback' } })
  const { batch } = await chat.came((one) => one.type === 'batch' && one.batch.items.some(({ body }) => body.blocks?.[0].text === '加好了。'))
  assert.ok(batch.cursor.sequence >= 4000)
  const all = chat.all.flatMap((one) => one.batch?.items ?? []).filter(({ body }) => body.blocks?.[0].text === '加个重试')
  assert.deepEqual([...new Set(all.map(({ itemId }) => itemId))], ['orca:op-1'], 'one bubble, not two')
})

test('the line that says whom it waits for goes away again: an Orca is never told less than how far it has come', async () => {
  const { orca, server, person } = await scene([{ ...LI, state: 'waiting', doing: { name: 'Bash', about: 'npm run deploy' } }])
  const chat = orca.follow('agentSession.subscribe', { sessionId: 'li-callback' })
  const { page } = await chat.came(({ type }) => type === 'snapshot')
  const line = page.items.find(({ body }) => JSON.stringify(body).includes('小李 在他的电脑上点同意'))
  assert.ok(line, JSON.stringify(page.items))
  server.sessions[0] = { ...LI, updatedAt: 201 }
  person.hear({ type: 'sessions' })
  const { batch } = await chat.came(({ batch: one }) => one?.removedItemIds.includes(line.itemId))
  assert.ok(batch.cursor.sequence >= page.liveCursor.sequence, `${batch.cursor.sequence} after ${page.liveCursor.sequence}`)
})

test('an older page goes to whoever asked for it, and is not told as news besides', async () => {
  const all = Array.from({ length: 100 }, (_, n) => text(n + 1, n % 2 ? 'assistant' : 'user', `第 ${n + 1} 条`))
  const { orca, server, person } = await scene([LI])
  server.call = (answer => async (method, path, body) => {
    const [, limit, before] = /items\?limit=(\d+)(?:&before=(\d+))?/.exec(path) ?? []
    return limit ? structuredClone(all.filter(({ seq }) => !before || seq < Number(before)).slice(-Number(limit))) : answer(method, path, body)
  })(server.call)
  const { page } = await orca.ask('agentSession.history', { sessionId: 'li-callback', direction: 'tail', limit: 75 })
  const chat = orca.follow('agentSession.subscribe', { sessionId: 'li-callback', cursor: page.liveCursor })
  await chat.came(({ type }) => type === 'snapshot')
  let cursor = page.window.nextCursor
  const texts = []
  for (let n = 0; n < 5 && !texts.includes('小李：第 1 条'); n++) {
    const { page: older } = await orca.ask('agentSession.history', { sessionId: 'li-callback', direction: 'before', cursor, limit: 75 })
    texts.push(...older.items.flatMap(({ body }) => (body.kind === 'message' ? [body.blocks[0].text] : [])))
    cursor = older.window.nextCursor
  }
  assert.ok(texts.includes('小李：第 1 条'))
  all.push(text(101, 'user', '新的一句'))
  person.hear({ type: 'items', data: { sessionId: 'li-callback' } })
  await chat.came(({ batch }) => batch?.items.some(({ body }) => body.blocks?.[0].text === '小李：新的一句'))
  assert.ok(!chat.all.some(({ batch }) => batch?.items.some(({ body }) => body.blocks?.[0].text === '小李：第 1 条')))
})

test('only its owner approves, and answers', async () => {
  const { orca, server } = await scene([{ ...LI, state: 'waiting', doing: { name: 'Bash', about: 'npm run deploy' } }])
  const envelope = { sessionId: 'li-callback', clientOperationId: 'op-2', expectedRuntimeFence: 1, payloadFingerprint: 'f' }
  for (const [method, more] of [['respondToApproval', { itemId: 'x', expectedRevision: 1, optionId: 'yes' }], ['respondToQuestion', { itemId: 'x' }]]) {
    const { ok, refusal } = await orca.ask(`agentSession.${method}`, { envelope, ...more })
    assert.equal(ok, false, method)
    assert.match(refusal.message, /只有 小李 本人/)
  }
  assert.deepEqual(server.sent, [])
})

test('whoever may write has it stop, and has it go on with a model that it has; whoever may only read does neither, nor does anybody by way of an older server', async () => {
  const { orca, server } = await scene([LI, { ...LI, id: 'li-other-one', canEdit: false }])
  const change = (sessionId, method, more = {}) => orca.ask(`agentSession.${method}`, { envelope: { sessionId, clientOperationId: `op-${method}`, expectedRuntimeFence: 1, payloadFingerprint: 'f' }, ...more })
  const models = async (sessionId) => (await orca.ask('agentSession.options', { sessionId })).models.map(({ id }) => id)
  assert.deepEqual([await models('li-callback'), (await change('li-callback', 'cancel')).ok], [['claude-opus-5', 'owner'], false], 'the one that it has, and a line that says why there are no others')
  const asked = []
  server.acts = (what) => {
    asked.push(what)
    return what.act === 'options' ? { models: [{ id: 'claude-opus-5', label: 'Opus', isDefault: true, efforts: [] }, { id: 'claude-haiku-5', label: 'Haiku', isDefault: false, efforts: [] }], current: { model: 'claude-opus-5' } } : {}
  }
  assert.deepEqual(await models('li-callback'), ['claude-opus-5', 'claude-haiku-5'])
  assert.deepEqual([(await change('li-callback', 'cancel')).ok, (await change('li-callback', 'setOption', { key: 'model', value: 'claude-haiku-5' })).value.value], [true, 'claude-haiku-5'])
  assert.equal((await change('li-callback', 'setOption', { key: 'permissionMode', value: 'full' })).ok, false, 'whether it asks first is for its owner')
  assert.deepEqual(asked, [{ act: 'options' }, { act: 'stop' }, { act: 'set', key: 'model', value: 'claude-haiku-5' }])
  assert.deepEqual([await models('li-other-one'), (await change('li-other-one', 'cancel')).ok, (await change('li-other-one', 'setOption', { key: 'model', value: 'claude-haiku-5' })).ok], [['claude-opus-5', 'owner'], false, false])
  assert.equal(asked.length, 3, 'nobody is asked for them')
})
test('what others have waiting stands in the queue of Orca with their names; one’s own stands in the conversation, with how many go in before it', async () => {
  const { orca, server, person } = await scene([LI])
  const [zhang, wang] = [{ id: 'u-zhang', name: '小张' }, { id: 'u-wang', name: '小王' }]
  const asked = []
  let entries = [{ id: 'c-1', version: 'v1', by: zhang, text: '先补测试', may: [] }]
  server.queue = (method, body) => {
    if (method === 'GET') return { kind: 'listed', entries: structuredClone(entries), paused: 'stopped' }
    asked.push(body)
    entries = entries.filter(({ id }) => id !== body.id)
    return {}
  }
  const chat = orca.follow('agentSession.subscribe', { sessionId: 'li-callback' })
  const shows = (...cards) => chat.came(({ queuedMessages }) => JSON.stringify(queuedMessages?.map(({ messageId, position, body }) => [messageId, position, body.blocks[0].text])) === JSON.stringify(cards))
  assert.deepEqual((await shows(['c-1', 0, '小张：先补测试'])).queuePause, { reason: 'stopped' })
  const envelope = { sessionId: 'li-callback', clientOperationId: 'op-1', expectedRuntimeFence: 1, payloadFingerprint: 'f' }
  server.takes = { queued: { id: 'c-2' } }
  await orca.ask('agentSession.send', { envelope, body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '加个重试' }] } })
  entries.push({ id: 'c-2', version: 'v2', sentAs: 'op-1', by: wang, text: '加个重试', may: ['now', 'delete'] }, { id: 'c-3', version: 'v3', by: wang, text: '在面板里写的', may: ['now', 'delete'] })
  person.hear({ type: 'queue', data: { sessionId: 'li-callback' } })
  await shows(['c-1', 0, '小张：先补测试'], ['c-3', 2, '在面板里写的'])
  await chat.came(({ batch }) => batch?.items.some(({ body }) => JSON.stringify(body).includes('前面还有 1 条')))
  assert.equal((await orca.ask('agentSession.queuedMessageDelete', { envelope, messageId: 'c-1' })).ok, false)
  await chat.came(({ batch }) => batch?.items.some(({ body }) => JSON.stringify(body).includes('这条是 小张 写的，只有写的人和 小李 能动')))
  assert.deepEqual((await orca.ask('agentSession.queuedMessageDelete', { envelope, messageId: 'c-3' })).value, { deleted: true })
  assert.deepEqual(asked, [{ act: 'delete', id: 'c-3', version: 'v3' }], 'and nobody is asked for what this person may not')
  await chat.came(() => chat.all.findLast(({ queuedMessages }) => queuedMessages).queuedMessages.length === 1)
})

test('an agent of this person’s finds a colleague’s session, writes into it as they may themselves, and reads it', async () => {
  const { orca, server } = await scene([LI, { ...LI, id: 'li-only-read', title: '只能看的', canEdit: false }])
  const { capabilities } = await orca.ask('status.get')
  assert.ok(['orchestration.peer-mail.v1', 'orchestration.peer-mail-types.v1'].every((one) => capabilities.includes(one)), 'or Orca says that this is an old one, and sends nothing')
  const { agents } = await orca.ask('agent.list', {})
  assert.deepEqual(agents.map(({ orcaSessionId, repo, workspace, title, state }) => [orcaSessionId, repo, workspace, title, state]), [['li-callback', '小李', 'pay', '支付回调偶尔丢失', 'done'], ['li-only-read', '小李', 'pay', '只能看的', 'done']])
  const mail = (to, more = {}) => orca.ask('orchestration.peerMailDeliver', { conversationId: 'peerconv_1', messageId: 'msg_1', to: `orca_session_id:${to}`, senderLabel: '我的标题 on 我的电脑', subject: '你好', body: '你好', type: 'status', sender: { name: '我的标题', agent: 'codex' }, ...more })
  server.takes = { queued: { id: 'c-1' } }
  const { message, warnings } = await mail('li-callback')
  assert.equal(message.id, 'msg_1')
  assert.match(warnings[0].message, /先排着.*orca agent read orca_session_id:li-callback/)
  await mail('li-callback')
  assert.deepEqual(server.sent, [{ id: 'li-callback', text: '（我的 Codex 代发）\n你好', messageId: 'msg_1' }], 'once, and nothing of the sender’s own session goes along')
  await assert.rejects(mail('li-only-read', { messageId: 'msg_2' }), /你只能看/)
  await assert.rejects(mail('li-callback', { messageId: 'msg_3', type: 'question' }), /--type status/)
  assert.equal(server.sent.length, 1)
  const { entries, limited } = await orca.ask('agent.read', { id: 'orca_session_id:li-callback', limit: 3 })
  assert.deepEqual([entries.filter(({ kind }) => kind === 'message').map(({ text: said }) => said), limited], [['先处理这一处。', '（我的 Codex 代发）\n你好'], true])
  assert.deepEqual(await orca.ask('orchestration.peerMailPull', { waitMs: 0 }), { items: [] })
})

test('14 号: one that is not shared any more has no row, and says so where it is open, before anything else is said of it', async () => {
  const { orca, server, person } = await scene([LI, { ...LI, id: 'li-other-one', title: '另一个' }])
  const status = orca.follow('agentSession.subscribeStatus', {})
  await status.came(({ type }) => type === 'snapshot')
  const chat = orca.follow('agentSession.subscribe', { sessionId: 'li-callback' })
  await chat.came(({ type }) => type === 'snapshot')
  server.sessions = server.sessions.filter(({ id }) => id !== 'li-callback')
  person.hear({ type: 'sessions' })
  const { page } = await chat.came(({ type }) => type === 'reset')
  assert.match(JSON.stringify(page.items), /小李 不再共享这个会话了/)
  assert.ok(!JSON.stringify(page.items).includes('先处理这一处'))
  const { conversationNames } = await status.came((one) => one.type === 'snapshot' && one.sessions.length === 1)
  assert.deepEqual(conversationNames.map(({ sessionId, conversationName }) => [sessionId, conversationName]), [['li-callback', '已经收回的会话']], 'its tab says no more what it was about')
  const at = (stream, type) => orca.heard.findIndex((one) => one.id === stream.id && one.type === type)
  assert.ok(at(chat, 'reset') < at(status, 'removed'), 'its row goes with that')
})

test('14 号: whoever still asks for one that was taken back reads that it was, however late: an Orca that is refused goes on showing what it had', async () => {
  const { kept } = PATIENCE
  PATIENCE.kept = 300
  try {
    const { orca, server, person } = await scene([LI, { ...LI, id: 'li-other-one', title: '另一个' }])
    const all = async () => (await orca.ask('session.tabs.listAll', {})).snapshots.flatMap(({ tabs }) => tabs.map(({ title }) => title))
    const reads = async () => {
      const chat = orca.follow('agentSession.subscribe', { sessionId: 'li-callback', cursor: { epoch: 'of-before', sequence: 2000 } })
      const { page } = await chat.came(({ type }) => type === 'snapshot')
      const { page: again } = await orca.ask('agentSession.history', { sessionId: 'li-callback', direction: 'tail', limit: 75 })
      for (const { items } of [page, again]) {
        assert.match(JSON.stringify(items), /小李 不再共享这个会话了/)
        assert.ok(!/先处理这一处|看看回调|支付回调/.test(JSON.stringify([page, again])))
      }
      return chat
    }
    const chat = orca.follow('agentSession.subscribe', { sessionId: 'li-callback' })
    await chat.came(({ type }) => type === 'snapshot')
    await orca.stops('li-callback', chat) // for a moment, as its tab is drawn anew
    server.sessions = server.sessions.filter(({ id }) => id !== 'li-callback')
    await person.read()
    assert.deepEqual(await all(), ['已经收回的会话', '另一个'])
    await orca.stops('li-callback', await reads())
    await orca.ask('agentSession.history', { sessionId: 'li-callback', direction: 'tail', limit: 75 }) // and nobody follows it after that
    for (const end = Date.now() + 5_000; (await all()).length > 1;) assert.ok(Date.now() < end, 'its tab goes')
    const late = await reads()
    const envelope = { sessionId: 'li-callback', clientOperationId: 'op-9', expectedRuntimeFence: 1, payloadFingerprint: 'f' }
    assert.equal((await orca.ask('agentSession.send', { envelope, body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '还在吗' }] } })).ok, false)
    await late.came(({ batch }) => /没有送出去：小李 不再共享/.test(JSON.stringify(batch?.items)))
    assert.deepEqual([server.sent, await all()], [[], ['另一个']])
    await orca.stops('li-callback', late)
    const open = orca.follow('agentSession.subscribe', { sessionId: 'li-callback' })
    await open.came(({ type }) => type === 'snapshot')
    server.sessions.push({ ...LI, updatedAt: 900 })
    await person.read()
    assert.match(JSON.stringify((await open.came(({ type }) => type === 'reset')).page.items), /先处理这一处/, 'shared again, it is there again')
    assert.deepEqual(await all(), ['支付回调偶尔丢失', '另一个'])
  } finally {
    PATIENCE.kept = kept
  }
})

test('14 号: shared again, and it cannot be read just then: it does not go on saying that it is not shared', async () => {
  const { again } = PATIENCE
  PATIENCE.again = 20
  try {
    const { orca, server, person } = await scene([LI])
    const chat = orca.follow('agentSession.subscribe', { sessionId: 'li-callback' })
    await chat.came(({ type }) => type === 'snapshot')
    server.sessions = []
    await person.read()
    await chat.came(({ type }) => type === 'reset')
    chat.clear()
    const { call } = server
    let fails = 2
    server.call = async (method, path, body) => {
      if (path.includes('/items') && fails-- > 0) throw new Error('没有回答')
      return call(method, path, body)
    }
    server.sessions = [{ ...LI, updatedAt: 900 }]
    await person.read()
    assert.match(JSON.stringify((await chat.came(({ type }) => type === 'reset')).page.items), /先处理这一处/)
    assert.ok(fails < 0)
  } finally {
    PATIENCE.again = again
  }
})

test('14 号: an Orca that has a chat open twice and stops the one goes on hearing the other', async () => {
  const { orca, server, person } = await scene([LI])
  const [one, other] = [0, 1].map(() => orca.follow('agentSession.subscribe', { sessionId: 'li-callback' }))
  for (const chat of [one, other]) await chat.came(({ type }) => type === 'snapshot')
  await orca.stops('li-callback', one)
  await one.came(({ type }) => type === 'end')
  server.sessions = []
  await person.read()
  assert.match(JSON.stringify((await other.came(({ type }) => type === 'reset')).page.items), /不再共享/)
  assert.ok(!other.all.some(({ type }) => type === 'end'))
})

test('an Orca that comes before anything is known is let in, and hears it as soon as it is', async () => {
  const { person } = await scene([LI])
  const { promise, resolve } = Promise.withResolvers()
  const machine = await openMachine({ port: 0, keys: newKeys(), personOf: () => person, version: promise })
  machines.push(machine)
  const orca = await orcaWith(machine.codeFor(WANGS))
  const answers = Promise.all([orca.ask('status.get'), orca.ask('session.tabs.listAll', {})])
  await new Promise((again) => setTimeout(again, 50))
  assert.deepEqual(orca.heard, [])
  resolve('1.4.320')
  const [{ appVersion }, { snapshots }] = await answers
  assert.deepEqual([appVersion, snapshots.length], ['1.4.320', 1])
})

test('14 号: one that is taken back and that nobody has on their screen is gone at once, title and all', async () => {
  const { orca, server, person } = await scene([LI, { ...LI, id: 'li-other-one', title: '另一个' }])
  const tabs = orca.follow('session.tabs.subscribeAll', {})
  await tabs.came(({ type }) => type === 'snapshots')
  tabs.clear()
  server.sessions = server.sessions.filter(({ id }) => id !== 'li-callback')
  person.hear({ type: 'sessions' })
  const { snapshots } = await tabs.came(({ type }) => type === 'snapshots')
  assert.deepEqual(snapshots.flatMap(({ tabs: all }) => all.map(({ title }) => title)), ['另一个'])
  assert.ok(!JSON.stringify([await orca.ask('session.tabs.listAll', {}), await orca.ask('worktree.list', {})]).includes('支付回调'))
})

test('14 号: more are shared than one list has: one that is open and out of the list is not said to be taken back, unless it is', async () => {
  const many = Array.from({ length: 199 }, (_, n) => ({ ...LI, id: `li-many-${n}`, title: `第 ${n} 个`, updatedAt: 1000 + n }))
  const { orca, server, person } = await scene([...many, LI])
  const chat = orca.follow('agentSession.subscribe', { sessionId: 'li-callback' })
  await chat.came(({ type }) => type === 'snapshot')
  const one = { ...LI }
  const before = server.call
  server.call = async (method, path, body) => {
    if (path !== '/api/sessions/li-callback') return before(method, path, body)
    if (!one.isGone) return structuredClone(one)
    throw Object.assign(new Error('没有找到'), { code: 'not_found' })
  }
  server.sessions = [...many, { ...LI, id: 'li-newest', title: '最新的', updatedAt: 5000 }]
  await person.read()
  assert.ok(chat.all.every(({ type }) => type !== 'reset'))
  assert.equal(person.names.session('li-callback').title, '支付回调偶尔丢失')
  one.isGone = true
  await person.read()
  assert.match(JSON.stringify((await chat.came(({ type }) => type === 'reset')).page.items), /不再共享/)
})

test('whoever has not said who they are gets no more than a few places, and cannot bring much', async () => {
  const { machine, code, orca } = await scene([LI])
  const greets = 'GET / HTTP/1.1\r\nhost: x\r\nconnection: Upgrade\r\nupgrade: websocket\r\nsec-websocket-key: x\r\n\r\n'
  const strangers = await Promise.all(Array.from({ length: 16 }, () => new Promise((resolve) => { const tcp = net.connect(machine.port, '127.0.0.1', () => tcp.write(greets)); tcp.on('error', () => {}); tcp.once('data', () => resolve(tcp)) })))
  await assert.rejects(orcaWith(code))
  assert.equal((await orca.ask('status.get')).runtimeProtocolVersion, 3, 'whoever is in stays in')
  const isOver = new Promise((resolve) => strangers[0].once('close', resolve))
  const large = Buffer.alloc(10 + 70_000)
  large.set([0x81, 127])
  large.writeBigUInt64BE(70_000n, 2)
  strangers[0].write(large)
  await isOver
  for (const tcp of strangers) tcp.destroy()
  await new Promise((resolve) => setTimeout(resolve, 50))
  ;(await orcaWith(code)).close()
})

test('whoever takes one off the left has it back once somebody goes on with it', async () => {
  let kept = null
  const { orca, server, person } = await scene([LI, { ...LI, id: 'li-other-one', title: '另一个' }], { keep: (hidden) => { kept = hidden } })
  const { snapshots: [{ worktree }] } = await orca.ask('session.tabs.listAll', {})
  assert.deepEqual(await orca.ask('session.tabs.close', { worktree: `id:${worktree}`, tabId: 'team-li-callback', reason: 'user' }), { closed: true })
  const titles = async () => (await orca.ask('session.tabs.listAll', {})).snapshots.flatMap(({ tabs }) => tabs.map(({ title }) => title))
  assert.deepEqual([await titles(), kept], [['另一个'], { sessions: { 'li-callback': 200 }, colleagues: {} }])
  await person.read()
  assert.deepEqual(await titles(), ['另一个'])
  server.sessions[0].updatedAt = 900
  await person.read()
  assert.deepEqual(await titles(), ['支付回调偶尔丢失', '另一个'])
})

test('43 号: Orca is told that no colleague has a remote of Git: in its own search it does not look for issues of GitHub and GitLab there, and has nothing to say about not getting any', async () => {
  const { orca } = await scene([LI])
  // Undefined would be “not looked for yet”, and is asked with every word: isProjectRemoteIdentityPending in src/shared/project/host-setup/project-host-setup-projection.ts in Orca's source.
  assert.deepEqual((await orca.ask('repo.list', {})).repos.map(({ displayName, gitRemoteIdentity }) => [displayName, gitRemoteIdentity]), [['小李', null]])
})

test('whoever hides a colleague in Orca has them hidden there, also the next time, until they show them again; nothing else of a colleague can be changed', async () => {
  let kept = null
  const ZHANG = { ...LI, id: 'zhang-exports', title: '导出超时', owner: '小张', ownerId: 'u-zhang', project: 'order' }
  const { orca, server, person } = await scene([LI, ZHANG], { keep: (hidden) => { kept = hidden } })
  const events = orca.follow('runtime.clientEvents.subscribe', {})
  await events.came(({ type }) => type === 'ready')
  const hidden = async (from = orca) => (await from.ask('repo.list', {})).repos.map(({ displayName, hiddenAt }) => [displayName, hiddenAt])
  const { repos: [{ id }] } = await orca.ask('repo.list', {})
  // Orca takes it for hidden only when the answer says so with the same moment: src/renderer/src/store/repos/repo-update.ts in its source.
  assert.deepEqual((await orca.ask('repo.update', { repo: id, updates: { hiddenAt: 1234 } })).repo.hiddenAt, 1234)
  await events.came(({ type }) => type === 'reposChanged')
  assert.deepEqual(await hidden(), [['小李', 1234], ['小张', undefined]])
  server.sessions[0].updatedAt = 900
  await person.read()
  assert.deepEqual(await hidden(), [['小李', 1234], ['小张', undefined]], 'also when somebody goes on there')
  const { orca: later } = await scene([LI, ZHANG], { hidden: kept })
  assert.deepEqual(await hidden(later), [['小李', 1234], ['小张', undefined]])
  for (const updates of [{ displayName: '老李' }, { hiddenAt: 5, badgeColor: '#fff' }, {}, undefined]) await assert.rejects(orca.ask('repo.update', { repo: id, updates }), ({ message }) => message === FOLLOWS)
  await assert.rejects(orca.ask('repo.update', { repo: 'team-nobody', updates: { hiddenAt: 5 } }), ({ message }) => message === FOLLOWS)
  assert.equal((await orca.ask('repo.update', { repo: id, updates: { hiddenAt: null } })).repo.hiddenAt, undefined)
  assert.deepEqual([await hidden(), kept.colleagues], [[['小李', undefined], ['小张', undefined]], {}])
})

test('a tab keeps its place, whoever goes on with which; in front is what somebody went on with last', async () => {
  const { orca, server, person } = await scene([{ ...LI, createdAt: 20 }, { ...LI, id: 'li-older-one', title: '更早的', updatedAt: 100, createdAt: 10 }])
  const now = async () => { const { snapshots: [{ tabs, activeTabId }] } = await orca.ask('session.tabs.listAll', {}); return [tabs.map(({ title }) => title), activeTabId] }
  assert.deepEqual(await now(), [['更早的', '支付回调偶尔丢失'], 'team-li-callback'])
  server.sessions[1].updatedAt = 900
  await person.read()
  assert.deepEqual(await now(), [['更早的', '支付回调偶尔丢失'], 'team-li-older-one'])
})

test('the tab that somebody goes to is the one in front', async () => {
  const { orca } = await scene([LI, { ...LI, id: 'li-other-one', title: '另一个', updatedAt: 100 }])
  const { snapshots: [first] } = await orca.ask('session.tabs.listAll', {})
  assert.equal(first.activeTabId, 'team-li-callback')
  for (const tabId of ['team-li-other-one', 'agent-session:li-callback', 'agent-session:li-other-one']) {
    const { activeTabId, tabs } = await orca.ask('session.tabs.activate', { worktree: `id:${first.worktree}`, tabId, navigation: 'caller' })
    assert.ok(tabId.endsWith(activeTabId.slice('team-'.length)), tabId)
    assert.equal(tabs.filter(({ isActive }) => isActive).length, 1)
  }
})

test('nothing else is there: what a person asks for is refused in words, what Orca asks for by itself keeps it still', async () => {
  const { orca } = await scene([LI])
  for (const method of ['terminal.create', 'terminal.send', 'repo.add', 'worktree.create', 'session.tabs.createTerminal', 'agentSession.create', 'agent.launch', 'browser.tabCreate']) {
    await assert.rejects(orca.ask(method, { worktree: 'id:any' }), ({ message, code }) => message === NOT_HERE && code === 'method_not_found', method)
  }
  for (const method of ['repo.rm', 'repo.update', 'repo.setHidden', 'worktree.rm']) await assert.rejects(orca.ask(method, { repo: 'id:any' }), ({ message }) => message === FOLLOWS, method)
  await assert.rejects(orca.ask('repo.hooksCheck', { repo: 'id:any' }), { code: 'forbidden' })
  assert.deepEqual(await orca.ask('ssh.listTargetSummaries'), { targets: [] })
  assert.deepEqual((await orca.ask('workspacePorts.scan', { background: true })).ports, [])
  assert.equal((await orca.ask('jira.status')).connected, false)
  const { sessions, issues } = await orca.ask('aiVault.listSessions', { limit: 100, scopePaths: [] })
  assert.deepEqual([sessions, issues], [[], []], 'nor is there anything in red above their own past sessions')
  await assert.rejects(orca.ask('something.quite.new'), ({ message, code }) => code === 'method_not_found' && !message.includes('something'), 'its name is nothing for a person to read')
})
