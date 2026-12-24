/**
 * The two dialogs about one session, with the real worker and a real team server behind them: a session is shared with a
 * colleague, who comes by, and stops being shared; a colleague's session is continued in a workspace of one's own.
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import type { ServerLink } from '../../../host/link.mjs'
import { orcaIn } from '../../../test/stand-ins.mjs'
import type { Answer, Computer } from '../../protocol'
import { openFlow, until, type Flow } from './flow'
import { settle } from './kit'

let flow: Flow
beforeEach(async () => {
  flow = await openFlow()
})
afterEach(async () => {
  const { errors } = flow.page
  await flow.close()
  assert.deepEqual(errors, [])
})

const joinAs = async (name: string) => {
  const { page } = flow
  await page.click('分开填')
  await page.type('#join-server', flow.server)
  await page.type('#join-name', name)
  await page.type('#join-code', await flow.invite())
  await page.click('加入')
  await until(() => page.root.querySelector('[role=tab]'), page)
}
const titlesFor = async (colleague: ServerLink) => (await colleague.call('GET', '/api/sessions')).map(({ title }: { title: string }) => title) as string[]
const dialog = () => flow.page.root.querySelector<HTMLElement>('[role=dialog]')
const inDialog = (selector: string) => dialog()?.querySelector<HTMLButtonElement>(selector) ?? null
const press = async (element: HTMLElement | null | undefined) => {
  assert.ok(element && !(element as HTMLButtonElement).disabled, `nothing to press. On screen: ${flow.page.text()}`)
  element.click()
  await settle()
}
const chip = (name: string) => [...dialog()?.querySelectorAll<HTMLButtonElement>('.chip') ?? []].find((one) => one.textContent?.endsWith(name))

test('someone shares a session with one colleague, who sees it and comes by; its dialog stays about it, says who came, and stops sharing it', async () => {
  const [bob, cat] = [await flow.colleague('博'), await flow.colleague('陈')]
  await joinAs('安')
  const { page } = flow
  await page.click('我的')
  await until(() => page.shows('一共 1 个会话') && !page.shows('已经共享'), page)
  await page.click('共享')
  assert.equal(dialog()?.getAttribute('aria-label'), '共享：修登录')
  await press(chip('博'))
  await press(inDialog('.df .pri'))
  await until(() => page.shows('已共享「修登录」。'), page)
  await until(() => dialog()?.getAttribute('aria-label') === '共享设置：修登录' && inDialog('.df .first'), page)
  assert.deepEqual([await titlesFor(bob), await titlesFor(cat)], [['修登录'], []], 'the colleague who was chosen sees it, nobody else')
  assert.ok(page.shows('已经共享 1') && page.shows('还没有同事打开过它（只查得到最近 180 天）。'), page.text())

  const [{ id }] = await bob.call('GET', '/api/sessions')
  await bob.call('GET', `/api/sessions/${id}/items`)
  await until(() => page.find('1 位同事来过'), page)
  await page.click('1 位同事来过')
  assert.ok(dialog()?.querySelector('.visits')?.textContent?.startsWith('博 看过'), page.text())

  await press(inDialog('.df .first'))
  assert.ok(page.shows('同事马上看不到这个会话，它会从服务器删掉。') && !inDialog('[role=checkbox]'), 'its folder is in no repository that the team stores')
  await press(inDialog('.df .pri'))
  await until(() => page.shows('已停止共享「修登录」，同事不能再看了。服务器上的那份已经删掉。'), page)
  assert.deepEqual([dialog(), await titlesFor(bob)], [null, []])
  await until(() => page.shows('一共 1 个会话') && !page.shows('已经共享'), page)
})

test('someone continues a colleague’s session in a workspace of their own: Orca opens the copy there, the panel says where, and the colleague hears of it', async () => {
  const bob = await flow.colleague('博')
  const { id: hostId } = await bob.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const { id } = await bob.call('POST', '/api/sessions', { hostId, sourceId: 's', title: '博的会话', project: 'web', shared: true, access: { visibility: 'team', role: 'view' } })
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [{ id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '先跑测试' }] }] })
  const web = path.join(process.env.HOME!, 'web')
  flow.host.respond('workspace.list', () => ({ truncated: false, workspaces: [{ id: 'here', kind: 'worktree', name: 'main', project: 'web', projectId: 'p', path: web, branch: 'main', hostId: 'local' }] }))
  flow.host.respond('agent.resume', () => ({ terminalId: 'resumed', started: true }))
  flow.host.respond('terminal.focus', () => ({ focused: true }))
  flow.host.respond('agent.launch', () => ({ terminalId: 'launched' }))
  flow.host.respond('agents.list', () => ({ agents: [{ terminalId: 'launched', title: null, agent: 'codex', state: 'working', stateStartedAt: 1 }] }))
  await orcaIn(process.env.ORCA_APP_RESOURCES_PATH!, { ok: true, result: { agents: [{ id: 'codex', name: 'Codex', default: false }, { id: 'claude', name: 'Claude', default: true }] } })
  await joinAs('安')
  const { page } = flow
  // A workspace can be used once its computer is connected.
  await until(async () => {
    const computers = await (flow.worker.request as (name: string) => Promise<Answer<Computer[]>>)('computers.list')
    return computers.ok && computers.value[0]?.online
  })
  await until(() => page.find(`[data-key="${id}"]`), page)
  await page.click(`[data-key="${id}"]`)
  await page.click('复制会话')
  await until(() => inDialog('.df .pri')?.textContent === '复制，用 Claude 接着做', page)
  assert.ok(page.shows('原来的会话不受影响。博 会知道你复制了。') && page.shows('web / main ·'), page.text())
  await press(inDialog('.df .pri'))
  await until(() => page.shows('「博的会话」已经复制到 web / main，在那里用 Claude 打开了。'), page)
  assert.equal(dialog(), null)
  const [{ sessionId }] = flow.host.callsOf('agent.resume') as { sessionId: string }[]
  assert.ok(existsSync(path.join(process.env.HOME!, '.claude', 'projects', web.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`)), 'the copy is in her own files')
  /** Who copied it, and when last. */
  const copied = async () => (await bob.call('GET', `/api/sessions/${id}`)).visits.filter(({ kind }: { kind: string }) => kind === 'takeover') as { name: string; at: number }[]
  const [first, ...others] = await copied()
  assert.deepEqual([first.name, others], ['安', []])

  // And once more, with another agent that Orca has there.
  await page.click('知道了')
  await page.click('复制会话')
  await until(() => inDialog('select[aria-label="用哪个 AI 工具"]'), page)
  await page.choose('用哪个 AI 工具', 'codex')
  assert.ok(page.shows('最新状态（推荐）') && !page.shows('原样复制'), page.text())
  await press(inDialog('.df .pri'))
  await until(() => page.shows('「博的会话」已经复制到 web / main，Codex 正在那里接着做。'), page)
  const [{ agent, prompt }] = flow.host.callsOf('agent.launch') as { agent: string; prompt: string }[]
  assert.equal(agent, 'codex')
  assert.ok(existsSync(/^\/.*\.md$/m.exec(prompt)![0]) && prompt.includes('[博] 先跑测试'), prompt)
  const again = await copied()
  assert.deepEqual(again.map(({ name }) => name), ['安'])
  assert.ok(again[0].at > first.at, 'the owner reads when it was copied last')
})
