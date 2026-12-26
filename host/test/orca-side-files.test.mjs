/** The files of colleagues' sessions, as an Orca asks a remote machine for them: that each comes from the session that it was clicked in, and that a picture gets there. */
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { newKeys, openMachine, personFor } from '../orca-side/index.mjs'
import { orcaWith } from './orca-side-orca.mjs'

const machines = []
after(() => Promise.all(machines.map((one) => one.close())))
const LOGIN = 'c3'.repeat(32)
const LI = { title: '改样式', owner: '小李', ownerId: 'u-li', project: 'pay', agent: { kind: 'claude' }, state: 'idle', updatedAt: 200, canOpen: true, canEdit: true, mine: false, preview: null, doing: null }
const GIVEN = { uploadId: '11111111-2222-4333-8444-555555555555', path: '/home/li/.orca-team-sessions/received/ab/agent-session-attachments/11111111-2222-4333-8444-555555555555/a.png' }

test('a file comes from the folder of the session that it is clicked in, a picture goes to its computer first and the agent gets its path there, and whoever may only read is told so', async () => {
  const sessions = [{ ...LI, id: 'li-main-1' }, { ...LI, id: 'li-topic', updatedAt: 100 }, { ...LI, id: 'li-closed', project: 'web', canEdit: false }]
  const places = { 'li-main-1': { id: 'p1', name: 'pay', at: '' }, 'li-topic': { id: 'p2', name: 'topic', at: 'app' } }
  const said = [{ seq: 1, id: 'i1', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '像这张图' }, { t: 'image' }] }]
  const sent = []
  const does = {
    place: (id) => places[id], stat: () => ({ size: 3, isDirectory: false, mtime: 1 }), read: (id, { path }) => ({ data: Buffer.from(`${id} ${path}`).toString('base64'), bytesRead: 9, size: 9, eof: true }),
    list: () => [], exist: (_, { paths }) => paths.map((path) => ({ exists: path === 'styles.css', isDirectory: false, path })), begin: () => ({ ...GIVEN, shown: GIVEN.path.replace('/home/li', '~') }), add: () => ({ receivedBytes: 3 }),
    finish: () => ({ path: GIVEN.path, name: 'a.png', size: 3 }), picture: (_, { item, nth }) => ({ data: Buffer.from(`${item} ${nth}`).toString('base64'), bytesRead: 4, size: 4, eof: true, type: 'image/png' })
  }
  const link = {
    async call(_, address, body) {
      const [, id, what] = /^\/api\/sessions\/([^/?]+)\/(\w+)/.exec(address) ?? []
      if (address.startsWith('/api/sessions?')) return structuredClone(sessions)
      if (what === 'items') return said
      if (what === 'files') return { value: does[body.what](id, body.about) }
      sent.push(body.text)
      return { repeated: false }
    }
  }
  const person = personFor({ link, me: { id: 'u-wang', name: '小王' } })
  await person.read()
  const machine = await openMachine({ port: 0, keys: newKeys(), personOf: (token) => (token === LOGIN ? person : null), version: '1.4.318' })
  machines.push(machine)
  const orca = await orcaWith(machine.codeFor(LOGIN))
  const { snapshots } = await orca.ask('session.tabs.listAll', {})
  const [pay, web] = ['pay', 'web'].map((name) => `id:${snapshots.map(({ worktree }) => worktree).find((one) => one.endsWith(name))}`)

  assert.deepEqual((await orca.ask('files.readDir', { worktree: pay, relativePath: '' })).map(({ name }) => name), ['pay', 'topic'], 'two folders, each by its name')
  const status = orca.follow('agentSession.subscribeStatus', {})
  const { sessions: rows } = await status.came(({ type }) => type === 'snapshot')
  const folders = new Map(rows.map(({ sessionId, launchDirectory }) => [sessionId, launchDirectory.split('/').slice(3).join('/')]))
  assert.deepEqual([folders.get('li-main-1'), folders.get('li-topic')], ['pay', 'topic/app'])
  assert.equal((await orca.ask('files.read', { worktree: pay, relativePath: 'pay/styles.css' })).content, 'li-main-1 styles.css')
  assert.equal((await orca.ask('files.read', { worktree: pay, relativePath: `${folders.get('li-topic')}/styles.css` })).content, 'li-topic app/styles.css')
  assert.deepEqual(await orca.ask('files.pathsExist', { worktree: pay, relativePaths: ['pay/styles.css', 'pay/gone.css'] }), [{ exists: true }, { exists: false }])
  await assert.rejects(orca.ask('files.write', { worktree: pay, relativePath: 'pay/styles.css', content: '' }), { code: 'forbidden' })
  await assert.rejects(orca.ask('files.read', { worktree: web, relativePath: 'styles.css' }), { code: 'forbidden' })
  await assert.rejects(orca.ask('agentSessionAttachment.uploadStart', { sessionId: 'li-closed', name: 'a.png', byteLength: 3 }), { code: 'forbidden' })

  const { uploadId } = await orca.ask('agentSessionAttachment.uploadStart', { sessionId: 'li-main-1', name: 'a.png', byteLength: 3 })
  await orca.ask('agentSessionAttachment.uploadAppend', { uploadId, offset: 0, contentBase64: 'YWJj' })
  const { path } = await orca.ask('agentSessionAttachment.uploadCommit', { uploadId })
  const envelope = { sessionId: 'li-main-1', clientOperationId: 'op-1', payloadFingerprint: 'f' }
  assert.ok((await orca.ask('agentSession.send', { envelope, body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '照这个改' }, { type: 'image-ref', path }] } })).ok)
  assert.ok(sent[0].startsWith('照这个改') && sent[0].includes(GIVEN.path))

  const { page } = await orca.ask('agentSession.history', { sessionId: 'li-main-1' })
  const picture = page.items.flatMap(({ body }) => body.blocks ?? []).find(({ type, path: one }) => type === 'image-ref' && one.includes('said-'))
  const seen = await orca.ask('agentSessionAttachment.read', { path: picture.path })
  assert.deepEqual([seen.mimeType, Buffer.from(seen.content, 'base64').toString()], ['image/png', 'i1 0'])
})
