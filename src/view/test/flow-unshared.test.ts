/**
 * Whole flows with sessions that nobody shared, while the connection to the team server breaks and the panel is closed
 * and opened again: the real worker and a real team server. In brackets: W = the first review of 我的 over all computers,
 * M = that of the gaps on real computers.
 */
import { rmSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { filesBelow } from '../../../host/files.mjs'
import { ServerLink } from '../../../host/link.mjs'
import { openFlow, until, type Flow } from './flow'
import { unfold, type Page } from './kit'

let flow: Flow
let ends: (() => void)[]
beforeEach(async () => {
  ends = []
  flow = await openFlow()
})
afterEach(async () => {
  for (const end of ends) end()
  const { errors } = flow.page
  await flow.close()
  assert.deepEqual(errors, [])
})

/** Joins as 安, and goes to 我的. */
async function join(page: Page): Promise<void> {
  await page.click('分开填')
  await page.type('#join-server', flow.server)
  await page.type('#join-name', '安')
  await page.type('#join-code', await flow.invite())
  await page.click('加入')
  await until(() => page.find('.seg[aria-label="谁的会话"]'), page)
  await page.click('我的')
}
/** What people said in the conversation on screen. */
const said = (page: Page) => [...page.root.querySelectorAll('.turn .bubble .words')].map((words) => words.textContent)
const isCut = (page: Page) => page.shows('连不上团队服务器')

test('one’s own session that nobody shared stays open while the server is away, and is open again after the panel was closed meanwhile; the server never has it (W14, M: a panel that was opened again stayed empty)', async () => {
  await join(flow.page)
  await until(() => flow.page.find('修登录'), flow.page)
  await flow.page.click('修登录')
  await until(() => said(flow.page).includes('修登录'), flow.page)

  flow.away()
  await until(() => isCut(flow.page), flow.page)
  assert.ok(said(flow.page).includes('修登录'), flow.page.text())
  await until(() => (flow.page.storage.panel as { open?: string } | undefined)?.open) // where one is, is saved half a second later
  const page = await flow.reopen()
  await until(() => said(page).includes('修登录'), page)
  await until(() => page.root.querySelector('.left [data-key] .t')?.textContent === '修登录', page)

  flow.back()
  await until(() => !isCut(page), page)
  assert.ok(said(page).includes('修登录'), page.text())
  assert.deepEqual(await flow.boss.call('GET', '/api/sessions?limit=50'), [])
})

test('one on another computer is read and written into by way of the server; after the connection broke, what was read stays, and the next words get there once (W)', async () => {
  const { page } = flow
  await join(page)
  await until(async () => ((await flow.ask('team.status')) as { value: { online: boolean } }).value.online)
  const { value: { code } } = await flow.ask('team.invite', { self: true }) as { value: { code: string } }
  const guest = new ServerLink({ server: flow.boss.server, token: '' })
  const home = new ServerLink({ server: flow.boss.server, token: (await guest.call('POST', '/api/join', { name: '', code })).token })
  const { id: hostId } = await home.call('POST', '/api/hosts', { name: '家里的', place: 'local' })
  const items = [{ seq: 1, id: 'i1', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '家里说的' }] }]
  const heard: string[] = []
  const does: Record<string, (params: { text: string }) => unknown> = {
    'sessions.list': () => ({
      sessions: [{ id: 'x', title: '家里的活', updatedAt: Date.now() - 60_000, model: '', branch: 'main', project: 'web', folder: '/home/an/web', state: 'idle', sharedId: null }],
      agents: ['claude'], others: {}, codex: { kind: 'read', unreadable: 0 }, alsoHere: []
    }),
    'own.items': () => items,
    say: ({ text }) => {
      heard.push(text)
      return { queued: null }
    }
  }
  const stop = new AbortController()
  ends.push(() => stop.abort())
  void home.listen(`/api/hosts/${hostId}/events?claims=1`, ({ type, data }: { type: string; data: { callId: string; method: string; params: { text: string } } }) => {
    if (type !== 'call') return
    void (async () => {
      if (data.method === 'say') await home.call('POST', `/api/calls/${data.callId}/claim`, {})
      await home.call('POST', `/api/calls/${data.callId}`, { value: does[data.method]?.(data.params) ?? null })
    })().catch(() => {})
  }, stop.signal)

  await until(() => { unfold(page); return page.find('家里的活') }, page)
  await page.click('家里的活')
  await until(() => said(page).includes('家里说的'), page)
  flow.away()
  await until(() => isCut(page), page)
  assert.ok(said(page).includes('家里说的'), page.text())
  flow.back()
  await until(() => !isCut(page), page)
  await until(() => { unfold(page); return page.find('家里的活') && page.find('发话') }, page)
  await page.type('发话', '接着做')
  await page.key('发话', 'Enter', { ctrlKey: true })
  await until(() => (page.find('发话') as HTMLTextAreaElement).value === '', page)
  await until(() => heard.length > 0, page)
  await until(() => !page.root.querySelector('.delivery [role=alert], .delivery[role=alert]') && page.shows('已送进会话'), page)
  assert.deepEqual(heard, ['接着做'])
  assert.deepEqual(await flow.boss.call('GET', '/api/sessions?limit=50'), [], 'the server has passed it on, and kept nothing')
})

test('the file of one is deleted, by its owner or by Claude after a while: its row goes away by itself, with nobody pressing anything', async () => {
  const { page } = flow
  await join(page)
  await until(() => page.find('修登录'), page)
  await until(async () => ((await flow.ask('team.status')) as { value: { online: boolean } }).value.online)
  await new Promise((resolve) => setTimeout(resolve, 6_500)) // the program here has looked once by then
  for (const file of await filesBelow(path.join(process.env.HOME!, '.claude', 'projects'))) rmSync(file)
  await until(() => !page.root.querySelector('.left')?.textContent?.includes('修登录'), page)
})
