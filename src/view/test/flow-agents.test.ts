/** 我的 with the sessions of every agent that Orca lists, from Orca's answer to the row on screen: the real worker and program are between them. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, hostError, test } from 'orca/testing'
import { appendLines, codexFile, codexWriter, THREAD } from '../../../test/codex-sessions.mjs'
import { orcaIn } from '../../../test/stand-ins.mjs'
import type { Computer } from '../../protocol'
import { orcaLists } from '../../worker/testing'
import { sharedKeyOf } from '../logic/records'
import { openFlow, SESSION, until, type Flow } from './flow'
import { unfold, wordsIn } from './kit'
import { chooseIn, entriesIn, rightClick } from './pointing'

let flow: Flow
const resources = process.env.ORCA_APP_RESOURCES_PATH
beforeEach(async () => {
  flow = await openFlow()
  await flow.page.click('分开填')
  await flow.page.type('#join-server', flow.server)
  await flow.page.type('#join-name', '安')
  await flow.page.type('#join-code', await flow.invite())
  await flow.page.click('加入')
  await until(() => flow.page.root.querySelector('[role=tab]'), flow.page)
})
afterEach(async () => {
  if (resources === undefined) delete process.env.ORCA_APP_RESOURCES_PATH
  else process.env.ORCA_APP_RESOURCES_PATH = resources
  assert.deepEqual(flow.page.errors, [])
  await flow.close()
})

/** Whichever place they are in. */
const rows = () => {
  unfold(flow.page)
  return [...flow.page.root.querySelectorAll<HTMLElement>('.left [data-key]')]
}
/** Of one that is on no server yet, its key names the computer as well. */
const rowOf = (thread: string) => rows().find(({ dataset }) => sharedKeyOf(dataset.key!).endsWith(`codex:${thread}`))
const ask = async <T>(name: string, input?: unknown) => (await flow.ask(name, input) as { value: T }).value
/** Opens 我的 once this computer is connected. */
async function openMine(): Promise<void> {
  await until(async () => (await ask<Computer[]>('computers.list'))[0].online)
  await flow.page.click('我的')
}

test('on a computer without a session of Claude’s and with five of Codex’s in Orca, there are five rows that each say Codex, and none can be shared', async () => {
  rmSync(path.join(process.env.HOME!, '.claude', 'projects'), { recursive: true })
  orcaLists(flow.host, Array.from({ length: 5 }, () => ({})))
  await openMine()
  await until(() => rows().length > 0, flow.page)
  assert.deepEqual(rows().map((row) => row.querySelector('.t')?.textContent), ['第 1 个', '第 2 个', '第 3 个', '第 4 个', '第 5 个'])
  assert.ok(rows().every((row) => row.querySelector('.u-agent')?.getAttribute('aria-label') === 'Codex'), flow.page.text())
  await rightClick(flow.page, rows()[0])
  assert.ok(!entriesIn(flow.page).some((one) => one.startsWith('共享')), String(entriesIn(flow.page)))
  assert.equal(flow.page.shows('没有会话'), false)
  assert.deepEqual(flow.host.refusals, [], 'the manifest asks for all that this needs')
  assert.deepEqual(await flow.boss.call('GET', '/api/sessions?everyones=1'), [], 'nothing of them is on the server')
})

test('a session with Codex is one row, is shared from there and read by a colleague; what a program ran with Codex is not in the list, and is found by its title', async () => {
  const [codex, cwd, ran] = [path.join(process.env.HOME!, '.codex'), path.join(process.env.HOME!, 'web'), '01a00000-2222-7222-8333-444444444444']
  const talk = (thread: string, words: string, fields = {}) => {
    const w = codexWriter({ thread, cwd, begun: Date.now() - 60_000 })
    appendLines(codexFile(codex, thread), w.begins(fields), w.starts(), w.turn(), w.says('u1', words), w.calls('c1', 'exec', 'go()'), w.ran('e1', 'npm test', '1 failed', 1), w.gives('c1', 'x'), w.replies('a1', '有一个没过'), w.ends())
  }
  talk(THREAD, '修支付')
  talk(ran, '程序跑的', { source: 'exec' })
  orcaLists(flow.host, [{ sessionId: THREAD, title: '修支付', running: true, workspaceId: 'here' }, { sessionId: ran, title: '程序跑的' }], { at: { [THREAD]: 'done' } })
  const bob = await flow.colleague('博')
  await openMine()
  const row = () => rowOf(THREAD)
  await until(row, flow.page)
  assert.deepEqual(rows().map((one) => one.querySelector('.t')?.textContent).sort(), ['修支付', '修登录'].sort())
  await flow.page.type('找我的会话', '程序跑的')
  await until(() => rowOf(ran), flow.page)
  assert.deepEqual(rows().map((one) => one.querySelector('.t')?.textContent), ['程序跑的'])
  await flow.page.click('清空搜索')
  await until(row, flow.page)
  await until(async () => { await rightClick(flow.page, row()!); return entriesIn(flow.page).includes('共享…') }, flow.page)
  await chooseIn(flow.page, row()!, '共享…')
  await until(() => flow.page.find('全团队'), flow.page)
  await flow.page.click('全团队')
  assert.ok(flow.page.shows('会话关着时，会在你的电脑上先打开它'), flow.page.text())
  await flow.page.click('[role=dialog] .btn.pri')
  await until(() => flow.page.shows('已共享「修支付」'), flow.page)
  const [seen] = await until(async () => (await bob.call('GET', '/api/sessions')).filter(({ title }: { title: string }) => title === '修支付'))
  assert.deepEqual(seen.agent, { kind: 'codex', name: 'Codex' })
  await flow.page.click(`[data-key$="codex:${THREAD}"] .t`)
  await until(() => flow.page.root.querySelector('.right .talk')?.textContent?.includes('有一个没过'), flow.page)
  assert.ok(flow.page.root.querySelector('.right .u-meta')?.textContent?.includes('Codex'), flow.page.text())
  await until(() => flow.page.shows('这个 Codex 会话正开在终端里，话送不进终端里的 Codex。关掉那个终端以后就能往里发话'), flow.page) // once Orca has said that it is open there
  assert.ok(flow.page.shows('1 步出错'), flow.page.text())
})

// Against: opened from 我的, it was said to be in a terminal, and its owner could not write into it any more (real Orca on Windows, 2026-12-25).
test('its owner can write into a session of Codex’s that rests in a chat, also where its workspace has no terminal, which Orca calls inactive; not into one that a terminal has (item 8)', async () => {
  const w = codexWriter({ thread: THREAD, cwd: path.join(process.env.HOME!, 'web'), begun: Date.now() - 60_000 })
  appendLines(codexFile(path.join(process.env.HOME!, '.codex'), THREAD), w.begins(), w.starts(), w.turn(), w.says('u1', '修支付'), w.replies('a1', '好了'), w.ends())
  const rests = (terminalId: string | null) => {
    orcaLists(flow.host, [{ sessionId: THREAD, title: '修支付', running: true, workspaceId: 'closed' }])
    flow.host.respond('agents.list', ({ workspaceId }: { workspaceId: string }) => ({ agents: workspaceId === 'closed' ? [{ terminalId, title: null, agent: 'codex', state: 'done', stateStartedAt: 1, sessionId: THREAD, task: null }] : [] }))
  }
  rests(null)
  await openMine()
  await until(() => rowOf(THREAD), flow.page)
  await flow.page.click(`[data-key*="codex:${THREAD}"] .t`)
  await until(() => flow.page.shows('会送进你的 Codex'), flow.page)
  await new Promise((resolve) => setTimeout(resolve, 1_500))
  assert.ok(flow.page.shows('会送进你的 Codex') && !flow.page.shows('正开在终端里'), flow.page.text())
  rests('t1')
  await flow.worker.emit('agent.status.changed', { workspaceId: 'closed', paneKey: 'p', state: 'done', receivedAt: Date.now(), sessionId: THREAD })
  await until(() => flow.page.shows('这个 Codex 会话正开在终端里，话送不进终端里的 Codex'), flow.page)
})

test('a press on a session of Codex’s in no workspace goes on with it in its own folder: from what Codex wrote down to what the terminal runs; one whose folder is gone says so in its row', async () => {
  const home = process.env.HOME!
  const [folder, gone, bin, ran, work] = ['别处 的项目', 'gone', 'bin', 'ran', 'work'].map((name) => path.join(home, name))
  const [here, lost] = ['019f0000-1111-7222-8333-444444444444', '019f0000-2222-7222-8333-555555555555']
  const day = path.join(home, '.codex', 'sessions', '2026', '12', '20')
  for (const made of [folder, bin, day, work]) mkdirSync(made, { recursive: true })
  for (const [id, cwd] of [[here, folder], [lost, gone]]) writeFileSync(path.join(day, `rollout-2026-12-20T09-15-48-${id}.jsonl`), `${JSON.stringify({ type: 'session_meta', payload: { id, cwd } })}\n`)
  writeFileSync(path.join(bin, 'codex'), `#!/bin/sh\nprintf '%s\\n' "$PWD" "$@" > '${ran}'\n`, { mode: 0o755 })
  await orcaIn(process.env.ORCA_APP_RESOURCES_PATH!, { ok: false, error: { code: 'agent_unknown', message: 'No agent of that name on this Orca.' } })
  orcaLists(flow.host, [{ sessionId: here, title: '改文件名' }, { sessionId: lost, title: '丢了的' }])
  // What has lost its folder goes on in that of a workspace, which has to be there itself.
  flow.host.respond('workspace.list', { truncated: false, workspaces: [{ id: 'here', kind: 'worktree', name: 'here', path: work, branch: 'main', hostId: 'local', status: { state: 'active', unread: false, terminalCount: 1, lastActivityAt: null } }] })
  flow.host.respond('workspace.readContext', null)
  flow.host.respond('terminal.focus', { focused: true })
  flow.host.respond('terminal.create', ({ command }: { command: string }) => {
    execFileSync('sh', ['-c', command], { env: { PATH: `${bin}:/usr/bin:/bin` } })
    return { terminalId: 't1' }
  })
  await openMine()
  const row = (id: string) => rows().find((one) => one.dataset.key?.endsWith(`codex:${id}`))
  const press = (id: string) => flow.page.click(`[data-key$="codex:${id}"]`)
  await until(() => row(here), flow.page)
  await press(here)
  await until(() => flow.host.callsOf('terminal.focus').length > 0, flow.page)
  assert.deepEqual(readFileSync(ran, 'utf8').trim().split('\n'), [folder, '-c', 'tui.resume_cwd=current', 'resume', here])
  await press(lost)
  await until(() => wordsIn(row(lost)!).includes('原来的文件夹不在了，所以开在这里：工作区「'), flow.page)
  assert.deepEqual([flow.host.callsOf('terminal.create').length, existsSync(gone)], [2, false])
  assert.deepEqual(flow.host.refusals, [], 'the manifest asks for all that this needs')
})

test('a session of Claude’s that Orca lists as well is one row, and is shared from there', async () => {
  orcaLists(flow.host, [{ sessionId: SESSION, agent: 'claude', title: '修登录' }, { title: '修支付' }])
  await openMine()
  await until(() => rows().length > 0, flow.page)
  assert.deepEqual(rows().map((row) => row.querySelector('.t')?.textContent).sort(), ['修支付', '修登录'].sort())
  await chooseIn(flow.page, rows().find((row) => row.querySelector('.t')?.textContent === '修登录')!, '共享…')
  assert.ok(flow.page.root.querySelector('[role=dialog]'), flow.page.text())
})

test('a session of Claude’s that is shared with nobody is opened in Orca from its menu, in its own folder', async () => {
  orcaLists(flow.host, [])
  flow.host.respond('workspace.readContext', null)
  flow.host.respond('terminal.create', { terminalId: 't1' })
  flow.host.respond('terminal.focus', { focused: true })
  await openMine()
  await until(() => rows().length > 0, flow.page)
  await rightClick(flow.page, rows()[0])
  assert.deepEqual(entriesIn(flow.page), ['在 Orca 里打开', '接管…', '共享…'], 'a press on its row reads it in the panel')
  await flow.page.click('在 Orca 里打开')
  await until(() => flow.host.callsOf('terminal.focus').length > 0, flow.page)
  const [{ workspaceId, command }] = flow.host.callsOf('terminal.create') as { workspaceId: string; command: string }[]
  assert.equal(workspaceId, 'here', 'that workspace is open; the session began in none')
  assert.match(command, new RegExp(`^cd .+ && claude --resume ${SESSION}$`))
  assert.equal(flow.page.root.querySelector('.toast.danger'), null)
  await until(() => rows()[0].querySelector('.note'), flow.page)
  assert.equal(wordsIn(rows()[0].querySelector('.note')!), '插件没能和 Orca 说上话，所以开在了终端里。点那个终端上方的“在聊天中继续”，就能换成聊天', 'there is no Orca here to ask for a chat')
})

test('a session that runs in Orca shows that it does, and follows when that changes', async () => {
  const at = async (state: 'working' | 'waiting' | 'done') => {
    orcaLists(flow.host, [{ sessionId: 'x', running: true }], { at: { x: state } })
    await flow.worker.emit('agent.status.changed', { workspaceId: 'here', paneKey: 'p', state, receivedAt: Date.now(), sessionId: 'x' })
  }
  await at('working')
  await openMine()
  const row = () => rows().find((one) => one.dataset.key?.endsWith('codex:x'))
  await until(() => row()?.querySelector('.u-runs'), flow.page)
  await at('waiting')
  await until(() => row() && !row()!.querySelector('.u-runs'), flow.page)
  await at('working')
  await until(() => row()?.querySelector('.u-runs'), flow.page)
  await at('done')
  await until(() => row() && !row()!.querySelector('.u-runs'), flow.page)
})

test('Orca that is too old, does not allow it or fails says so, each in its own words, and Claude’s session is there and can be shared', async () => {
  const says: [code: string, words: string][] = [['unknown_method', '你的 Orca 版本太旧'], ['capability_denied', 'Orca 没有允许这个插件看'], ['action_failed', '没能从 Orca 拿到会话（the scan stopped）']]
  await openMine()
  for (const [code, words] of says) {
    flow.host.respond('agent.listSessions', () => { throw hostError(code, 'the scan stopped') })
    await flow.page.click('我的')
    await until(() => flow.page.shows(words), flow.page)
    assert.deepEqual(rows().map((row) => row.querySelector('.t')?.textContent), ['修登录'])
    await rightClick(flow.page, rows()[0])
    assert.ok(entriesIn(flow.page).includes('共享…'), String(entriesIn(flow.page)))
  }
})
