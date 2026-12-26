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
import { chooseIn, entriesIn, rightClick } from './pointing'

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
/** What begins to stop sharing. */
const stop = () => inDialog('.u-section .btn.danger')

test('7 号：someone opens a session of theirs, shares it with the whole team and stops that: they stay on its page, which has it from their own computer, and nothing says that it is gone', async () => {
  const bob = await flow.colleague('博')
  await joinAs('安')
  const { page } = flow
  await page.click('我的')
  await until(() => page.find('.left [data-key]'), page)
  await page.click('.left [data-key]')
  const said = () => page.root.querySelector('.right .turn .bubble .words')?.textContent
  const inHead = (name: string) => [...page.root.querySelectorAll<HTMLButtonElement>('.right .u-head button')].find((one) => one.textContent?.trim() === name)
  await until(() => said() === '修登录' && inHead('共享'), page)
  const file = page.panel.store.get().opened!.readAs
  await press(inHead('共享'))
  await page.click('全团队')
  await press(inDialog('.df .pri'))
  await until(() => dialog()?.getAttribute('aria-label') === '共享设置' && stop(), page)
  await until(() => page.panel.store.get().opened?.readAs !== file && said() === '修登录', page) // it is read as the server has it
  await until(() => stop()?.disabled === false, page) // it is locked until the upload is known to have ended
  assert.deepEqual(await titlesFor(bob), ['修登录'])

  await press(stop())
  await press(inDialog('.df .pri'))
  await until(() => page.shows('已停止共享「修登录」，同事不能再看了。服务器上的那份已经删掉。'), page)
  await until(() => said() === '修登录' && inHead('共享'), page)
  await new Promise((resolve) => setTimeout(resolve, 2_500)) // whatever is still told of it
  assert.deepEqual([dialog(), said(), page.panel.store.get().opened?.readAs, page.root.querySelector('.toast.warn')?.textContent], [null, '修登录', file, undefined])
  assert.deepEqual(await titlesFor(bob), [])
})

test('someone shares a session with one colleague, who sees it; its dialog stays about it, and stops sharing it', async () => {
  const [bob, cat] = [await flow.colleague('博'), await flow.colleague('陈')]
  await joinAs('安')
  const { page } = flow
  await page.click('我的')
  await until(() => page.find('.left [data-key]'), page)
  await chooseIn(page, '.left [data-key]', '共享…')
  assert.ok(dialog()?.getAttribute('aria-label') === '共享这个会话' && dialog()?.querySelector('.u-under')?.textContent === '修登录')
  await page.click('只给这几个人')
  await press(inDialog('.share-one'))
  await press(inDialog('.df .pri'))
  await until(() => page.shows('已共享「修登录」。'), page)
  await until(() => dialog()?.getAttribute('aria-label') === '共享设置' && stop(), page)
  assert.deepEqual([await titlesFor(bob), await titlesFor(cat)], [['修登录'], []], 'the colleague who was chosen sees it, nobody else')

  await press(stop())
  assert.ok(page.shows('停止共享会从团队服务器删掉这个会话，你电脑上的不受影响。'), page.text())
  await press(inDialog('.df .pri'))
  await until(() => page.shows('已停止共享「修登录」，同事不能再看了。服务器上的那份已经删掉。'), page)
  assert.deepEqual([dialog(), await titlesFor(bob)], [null, []])
  await until(async () => { await rightClick(page, '.left [data-key]'); return entriesIn(page).includes('共享…') }, page) // once its list was read anew

  // Guards: the window stayed as it was, and asked whether to throw away what had just been shared (the second round of exploring, and in real Orca).
  await page.click('共享…')
  await page.click('全团队')
  await press(inDialog('.df .pri'))
  await until(async () => (await titlesFor(cat)).length === 1, page)
  await until(() => dialog()?.getAttribute('aria-label') === '共享设置' && stop(), page)
  await page.click('[aria-label="关闭"]')
  assert.equal(dialog(), null, 'what was chosen is shared: nothing is lost, and nothing is asked')
})

test('someone continues a colleague’s session in a workspace of their own: Orca opens the copy there, the panel says where, and it is written down who did', async () => {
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
  await page.click('团队')
  await until(() => page.find(`[data-key="${id}"]`), page)
  await page.click(`[data-key="${id}"]`)
  await page.click('接管')
  await until(() => inDialog('.df .pri')?.textContent === '接管，用 Claude 接着做', page)
  assert.ok(page.shows('那边的会话不动。') && page.shows('web / main ·'), page.text())
  await press(inDialog('.df .pri'))
  // In a chat, unless one wants it otherwise; there is no Orca here to ask for one, so it is in a terminal, and that is said.
  await until(() => page.shows('「博的会话」已经接管到 web / main，在终端里用 Claude 打开了。插件没能和 Orca 说上话，所以开在了终端里。'), page)
  assert.equal(dialog(), null)
  const [{ sessionId }] = flow.host.callsOf('agent.resume') as { sessionId: string }[]
  assert.ok(existsSync(path.join(process.env.HOME!, '.claude', 'projects', web.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`)), 'the copy is in her own files')
  /** Who copied it, and when last. */
  const copied = async () => flow.store.visitsOf(id).filter(({ kind }: { kind: string }) => kind === 'takeover') as { name: string; at: number }[]
  const [first, ...others] = await copied()
  assert.deepEqual([first.name, others], ['安', []])

  // And once more, with another agent that Orca has there.
  await page.click('知道了')
  await page.click('接管')
  await until(() => inDialog('select[aria-label="用哪个 AI 工具"]'), page)
  await page.choose('用哪个 AI 工具', 'codex')
  assert.ok(page.shows('Codex 会新开一个会话，从对话记录接着做：先读最近的，要查以前的自己往回翻。'), page.text())
  await orcaIn(process.env.ORCA_APP_RESOURCES_PATH!, { ok: false, error: { code: 'agent_unknown', message: 'No chat for that one.' } })
  await press(inDialog('.df .pri'))
  await until(() => page.shows('「博的会话」已经接管到 web / main，Codex 正在终端里接着做。Orca 没有给 Codex 开聊天，所以开在了终端里。'), page)
  const [{ agent, prompt }] = flow.host.callsOf('agent.launch') as { agent: string; prompt: string }[]
  assert.equal(agent, 'codex')
  assert.ok(existsSync(/^\/.*\.md$/m.exec(prompt)![0]) && prompt.includes('[博] 先跑测试'), prompt)
  const again = await copied()
  assert.deepEqual(again.map(({ name }) => name), ['安'])
  assert.ok(again[0].at > first.at, 'and when last')
})
