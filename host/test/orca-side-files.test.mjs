/** The files of colleagues' sessions, as an Orca asks a remote machine for them: that each comes from the session that it was clicked in, and that a picture gets there. */
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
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

// Against: a session was opened in the very second in which the Orca of its owner moved its file. Where it is was asked once, and not again: the picture that was sent stood there as its path for good,
// and in the answer the link to it led to a computer called `~`.
test('where a session is, is asked again until its computer knows it: then the pictures are drawn that were there before; and a link of its agent to one of them, or to a file, can be followed', async () => {
  const session = { ...LI, id: 'li-gemini', agent: { kind: 'antigravity' } }
  const at = (seq) => new Date(Date.now() + seq).toISOString()
  const HELD = '{{HOME}}/.orca-team-sessions/received/ab/agent-session-attachments/11111111-2222-4333-8444-555555555555/a.png'
  const said = [
    { seq: 1, id: 'i1', kind: 'user', at: at(1), blocks: [{ t: 'text', text: `这是什么\n［图片：${HELD}］` }] },
    { seq: 2, id: 'i2', kind: 'assistant', at: at(2), blocks: [{ t: 'text', text: `一张截图（[a.png](file://${HELD})），改在 [b.ts](file://{{PROJECT_ROOT}}/src/b.ts#L3)` }] }
  ]
  const asked = []
  let isFound = false
  const does = {
    place: () => { if (!isFound) throw Object.assign(new Error('那台电脑上没有找到这个会话的文件'), { code: 'no_file' }); return { id: 'p1', name: 'pay', at: '' } },
    stat: () => ({ size: 3, isDirectory: false, mtime: 1 }), received: (_, { offset, length }) => { const all = Buffer.from('PNG'); const part = all.subarray(offset, offset + length); return { data: part.toString('base64'), bytesRead: part.length, size: 3, eof: true } }
  }
  const link = {
    async call(_, address, body) {
      const [, id, what] = /^\/api\/sessions\/([^/?]+)\/(\w+)/.exec(address) ?? []
      if (address.startsWith('/api/sessions?')) return [structuredClone(session)]
      if (what === 'items') return said
      if (what !== 'files') return {}
      asked.push(body.what)
      return { value: does[body.what](id, body.about) }
    }
  }
  const person = personFor({ link, me: { id: 'u-wang', name: '小王' } })
  await person.read()
  const machine = await openMachine({ port: 0, keys: newKeys(), personOf: (token) => (token === LOGIN ? person : null), version: '1.4.318' })
  machines.push(machine)
  const orca = await orcaWith(machine.codeFor(LOGIN))
  const { snapshots } = await orca.ask('session.tabs.listAll', {})
  const worktree = `id:${snapshots[0].worktree}`
  orca.follow('agentSession.subscribe', { sessionId: 'li-gemini' })
  const blocks = async () => (await orca.ask('agentSession.history', { sessionId: 'li-gemini' })).page.items.filter(({ body }) => body.kind === 'message').map(({ body }) => body.blocks)
  const until = async (check) => { for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) if (await check()) return; assert.fail(`did not happen: ${check}`) }
  await until(() => asked.includes('place'))
  assert.deepEqual((await blocks())[0].map(({ type }) => type), ['text'], 'nobody knows yet whether it can be shown')

  isFound = true
  await new Promise((resolve) => setTimeout(resolve, 8_100))
  Object.assign(session, { state: 'working', updatedAt: 300 })
  await person.read()
  await until(async () => (await blocks())[0].some(({ type }) => type === 'image-ref'))
  const [[{ text: question }, { path: picture }], [{ text: answer }]] = await blocks()
  assert.deepEqual([question, answer], ['小李：这是什么', `一张截图（[a.png](${picture})），改在 [b.ts](./src/b.ts#L3)`])

  const { exists, relativePath, absolutePath, isDirectory } = await orca.ask('files.resolveTerminalPath', { worktree, pathText: picture, nativeChatContext: { sessionId: 'li-gemini' } })
  assert.deepEqual([exists, isDirectory, absolutePath.endsWith(`/${relativePath}`)], [true, false, true])
  const seen = await orca.ask('files.readPreview', { worktree, relativePath })
  assert.deepEqual([seen.mimeType, Buffer.from(seen.content, 'base64').toString(), (await orca.ask('files.stat', { worktree, relativePath })).size], ['image/png', 'PNG', 3])
  assert.deepEqual(await orca.ask('files.pathsExist', { worktree, relativePaths: [relativePath] }), [{ exists: true }])
  assert.equal((await orca.ask('files.resolveTerminalPath', { worktree, pathText: picture.replace('li-gemini', 'li-other') })).exists, false, 'what was given to another session is not asked for here')
})

// Against: an agent drew a picture into the folder of its chat; a colleague saw its name only, and the link to it said 无法在此工作区中解析.
test('what an agent made in the folder of its chat, a picture and a page, is seen in the chat of a colleague, and a press on the link opens it', async () => {
  const MADE = '~/.config/orca/chat-scratch/53b1b90e38406f3dc2d4fe1913a83437'
  const asked = []
  const items = [{ seq: 1, id: 'i1', kind: 'assistant', at: new Date().toISOString(), blocks: [{ t: 'text', text: `![狐狸](${MADE.replace('~', '{{HOME}}')}/fox.png) 和 [说明 1.md](<file://${MADE.replace('~', '{{HOME}}')}/说明 1.md#L3>)，不是 [这个](~/chat-scratch/x.md)。图在 ![图](/D:/shop/web/docs/a.png)，页面是 [方案](D:/shop/web/docs/b.html)` }] }]
  const link = {
    async call(_, address, body) {
      const [, id, what] = /^\/api\/sessions\/([^/?]+)\/(\w+)/.exec(address) ?? []
      if (address.startsWith('/api/sessions?')) return [{ ...LI, id: 'li-main-1' }, { ...LI, id: 'li-other', project: 'web' }]
      if (what === 'items') return id === 'li-main-1' ? items : []
      if (body?.what === 'place') return { value: { id: 'p1', name: 'pay', at: '' } }
      if (body?.what === 'exist') return { value: body.about.paths.map((one) => (one.startsWith('D:/shop/web/') ? { exists: true, isDirectory: false, path: one.slice(12) } : { exists: false })) }
      if (!['scratch', 'read'].includes(body?.what)) throw Object.assign(new Error('没有这个接口'), { code: 'no_route' })
      if (body.about.path.startsWith('C:/Users/li/Desktop/old')) throw Object.assign(new Error('这个文件不在项目里，也不是在这个会话里做的，不给看'), { code: 'outside' })
      asked.push([id, body.what, body.about.path])
      const bytes = Buffer.from('zebra')
      return { value: { data: bytes.subarray(body.about.offset).toString('base64'), bytesRead: 5, size: 5, eof: true } }
    }
  }
  const person = personFor({ link, me: { id: 'u-wang', name: '小王' } })
  await person.read()
  const machine = await openMachine({ port: 0, keys: newKeys(), personOf: (token) => (token === LOGIN ? person : null), version: '1.4.318' })
  machines.push(machine)
  const orca = await orcaWith(machine.codeFor(LOGIN))
  const text = async () => (await orca.ask('agentSession.history', { sessionId: 'li-main-1', direction: 'tail', limit: 20 })).page.items.find(({ body }) => body.role === 'assistant').body.blocks[0].text
  for (const end = Date.now() + 5_000; !(await text()).includes('/team/') && Date.now() < end;) await sleep(20)
  const [, picture, , page, drawn] = /!\[狐狸\]\((\S+)\) 和 (\[说明 1\.md\])\(<([^>]+)>\)，不是 \[这个\]\(~\/chat-scratch\/x\.md\)。图在 !\[图\]\((\/team\/\S+\/a\.png)\)，页面是 \[方案\]\(D:\/shop\/web\/docs\/b\.html\)/.exec(await text())
  assert.ok(picture.endsWith('/fox.png') && page.endsWith('/说明 1.md#L3'), await text())
  const seen = await orca.ask('agentSessionAttachment.read', { path: picture })
  assert.deepEqual([seen.mimeType, Buffer.from(seen.content, 'base64').toString()], ['image/png', 'zebra'])
  const { snapshots } = await orca.ask('session.tabs.listAll', {})
  const worktree = `id:${snapshots.map((one) => one.worktree).find((one) => one.endsWith('pay'))}`
  for (const pathText of [page.replace('#L3', ''), `${MADE}/说明 1.md`]) {
    const { exists, relativePath } = await orca.ask('files.resolveTerminalPath', { worktree, pathText, nativeChatContext: { sessionId: 'li-main-1' } })
    assert.deepEqual([exists, (await orca.ask('files.read', { worktree, relativePath })).content], [true, 'zebra'], pathText)
  }
  assert.equal(Buffer.from((await orca.ask('agentSessionAttachment.read', { path: drawn })).content, 'base64').toString(), 'zebra')
  assert.deepEqual([...new Set(asked.map(String))].sort(), [`li-main-1,scratch,${MADE}/fox.png`, `li-main-1,scratch,${MADE}/说明 1.md`, 'li-main-1,scratch,D:/shop/web/docs/a.png'].sort())
  // Against: an agent on Windows writes the way to a file of its project with `/`, and of 190 such links in one session none could be opened.
  for (const pathText of ['D:/shop/web/docs/b.html', '/D:/shop/web/docs/b.html', drawn.replace(/a\.png$/, 'a.png')]) {
    const { exists, relativePath } = await orca.ask('files.resolveTerminalPath', { worktree, pathText, nativeChatContext: { sessionId: 'li-main-1' } })
    assert.deepEqual([exists, relativePath], [true, pathText === drawn ? 'docs/a.png' : 'docs/b.html'], pathText)
  }
  // Against: Orca's browser said of every page of a colleague's that it could not be read.
  const inPage = async (relativePath) => orca.ask('files.readDocPreview', { worktree, relativePath, entryRelativePath: 'docs/b.html', implicitRootRelativePath: 'docs', authorizedRootRelativePaths: [] })
  assert.deepEqual(await inPage('docs/b.html'), { content: 'zebra', isBinary: false })
  assert.deepEqual(await inPage('docs/a.woff2'), { content: Buffer.from('zebra').toString('base64'), isBinary: true, mimeType: 'font/woff2' })
  const { contentBase64, size, mtimeMs, mimeType } = await orca.ask('files.readDocPreviewChunk', { worktree, relativePath: 'docs/a.mp4', offset: 0, length: 9 })
  assert.deepEqual([Buffer.from(contentBase64, 'base64').toString(), size, mtimeMs, mimeType], ['zebra', 5, 0, 'video/mp4'])
  asked.length = 0
  const { relativePath: made } = await orca.ask('files.resolveTerminalPath', { worktree, pathText: `${MADE}/说明 1.md`, nativeChatContext: { sessionId: 'li-main-1' } })
  await inPage(made.replace('说明 1.md', 'more/style.css'))
  assert.equal(asked.at(-1)[2], `${MADE}/more/style.css`, 'what lies beside a page that its agent made')
  // What it made elsewhere, as on its owner's desktop, their computer gives as well, or says why not.
  const onDesktop = (name) => orca.ask('files.resolveTerminalPath', { worktree, pathText: `C:/Users/li/Desktop/${name}`, nativeChatContext: { sessionId: 'li-main-1' } })
  assert.equal((await inPage((await onDesktop('c.html')).relativePath)).content, 'zebra')
  await assert.rejects(onDesktop('old.html'), /不是在这个会话里做的/)
})

// Against: an agent showed three designs in its chat, and a colleague read 可视化不可用 three times.
test('a page that an agent puts into its chat is shown to whoever may write there, with its pictures, and can be opened; of nobody else’s chat', async () => {
  const asked = []
  const does = {
    place: () => ({ id: 'p1', name: 'pay', at: '' }), visualImage: (_, about) => ({ ok: true, revision: 'b'.repeat(16), mimeType: 'image/png', sizeBytes: 3, offset: about.offset ?? 0, base64: 'UE5H' }),
    visual: (_, { file, knownRevision }) => (file !== 'plan-1.html' ? { ok: false, error: 'not_found' } : knownRevision ? { ok: true, revision: knownRevision, sizeBytes: 11, unchanged: true } : { ok: true, revision: 'a'.repeat(16), sizeBytes: 11, path: '/home/li/x/plan-1.html', html: '<h1>方案</h1>' })
  }
  const sessions = [{ ...LI, id: 'li-main-1' }, { ...LI, id: 'li-closed', project: 'web', canEdit: false }]
  const link = {
    async call(_, address, body) {
      const [, id, what] = /^\/api\/sessions\/([^/?]+)\/(\w+)/.exec(address) ?? []
      if (address.startsWith('/api/sessions?')) return structuredClone(sessions)
      if (what !== 'files') return []
      asked.push([id, body.what, body.about])
      return { value: does[body.what](id, body.about) }
    }
  }
  const person = personFor({ link, me: { id: 'u-wang', name: '小王' } })
  await person.read()
  const machine = await openMachine({ port: 0, keys: newKeys(), personOf: (token) => (token === LOGIN ? person : null), version: '1.4.318' })
  machines.push(machine)
  const orca = await orcaWith(machine.codeFor(LOGIN))
  const { snapshots } = await orca.ask('session.tabs.listAll', {})
  const worktree = `id:${snapshots.map((one) => one.worktree).find((one) => one.endsWith('pay'))}`
  const shown = await orca.ask('agentSession.readVisual', { sessionId: 'li-main-1', file: 'plan-1.html' })
  assert.deepEqual([shown.ok, shown.html, shown.path.includes('/home/li')], [true, '<h1>方案</h1>', false])
  assert.equal((await orca.ask('agentSession.readVisual', { sessionId: 'li-main-1', file: 'plan-1.html', knownRevision: shown.revision })).unchanged, true)
  assert.deepEqual(await orca.ask('agentSession.readVisual', { sessionId: 'li-main-1', file: 'gone.html' }), { ok: false, error: 'not_found' })
  assert.equal((await orca.ask('agentSession.readVisualImage', { sessionId: 'li-main-1', src: 'a.png' })).base64, 'UE5H')
  await assert.rejects(orca.ask('agentSession.readVisual', { sessionId: 'li-closed', file: 'plan-1.html' }), { code: 'forbidden' })
  assert.ok(asked.every(([id]) => id === 'li-main-1'))
  const { relativePath, exists } = await orca.ask('files.resolveTerminalPath', { worktree, pathText: shown.path })
  assert.deepEqual([exists, (await orca.ask('files.read', { worktree, relativePath })).content], [true, '<h1>方案</h1>'])
})
