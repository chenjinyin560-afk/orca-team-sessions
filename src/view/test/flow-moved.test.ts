/** A session whose workspace is deleted while its page is open: the real worker, program and server are between whoever says something in it and that page. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { filesBelow } from '../../../host/files.mjs'
import type { ServerLink } from '../../../host/link.mjs'
import { startClaude } from '../../../test/stand-ins.mjs'
import type { Computer } from '../../protocol'
import { openFlow, SESSION, until, type Flow } from './flow'
import { wordsIn } from './kit'
import { chooseIn } from './pointing'

let flow: Flow
beforeEach(async () => { flow = await openFlow() })
afterEach(async () => {
  const { errors } = flow.page
  await flow.close()
  assert.deepEqual(errors, [])
})

const LINE = '工作空间 login-fix 不在了，现在在 web · main 里接着做'
const under = () => wordsIn(flow.page.root.querySelector('.right .u-head .u-meta')!)
const lines = () => [...flow.page.root.querySelectorAll('.right .turn')].map(wordsIn).filter((words) => words.includes('不在了'))

/** 小李 has joined, has a workspace login-fix of the repository web with a session in it, and that is on screen; then the workspace is deleted, as in Orca. */
async function openedAndDeleted({ isShared }: { isShared: boolean }): Promise<void> {
  const { page, host } = flow
  const [web, fix] = [path.join(process.env.HOME!, 'web'), path.join(process.env.HOME!, 'workspaces', 'login-fix')]
  const git = (...args: string[]) => execFileSync('git', ['-C', web, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args])
  git('init', '--quiet', '-b', 'main'); git('commit', '--quiet', '--allow-empty', '-m', 'first'); git('worktree', 'add', '--quiet', fix, '-b', 'login-fix')
  const [file] = await filesBelow(path.join(process.env.HOME!, '.claude', 'projects'))
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll(JSON.stringify(web), JSON.stringify(fix)))
  host.respond('workspace.readContext', null)
  host.respond('agent.resume', { terminalId: 't1', started: true })
  host.respond('terminal.focus', { focused: true })
  const at = (id: string, name: string, folder: string) => ({ id, kind: 'worktree', name, project: 'web', path: folder, branch: name, hostId: 'local', status: { state: 'active', unread: false, terminalCount: 0, lastActivityAt: null } })
  host.respond('workspace.list', { truncated: false, workspaces: [at('fix', 'login-fix', fix), at('main', 'main', web)] })
  for (const [name, value] of [['server', flow.server], ['name', '小李'], ['code', await flow.invite()]]) {
    if (name === 'server') await page.click('分开填')
    await page.type(`#join-${name}`, value)
  }
  await page.click('加入')
  await until(async () => ((await flow.ask('computers.list')) as { value?: Computer[] }).value?.[0]?.online)
  await page.click('我的')
  await until(() => page.find('.left [data-key]'), page)
  if (isShared) {
    await chooseIn(page, '.left [data-key]', '共享…')
    for (const words of ['全团队', '还能往里发话', '[role=dialog] .df .pri']) await page.click(words)
    await until(() => page.shows('已共享「修登录」。'), page)
  }
  await page.click('.left [data-key]')
  await until(() => under().includes('web · login-fix'), page)
  git('worktree', 'remove', '--force', fix)
  host.respond('workspace.list', { truncated: false, workspaces: [at('main', 'main', web)] })
}

/** No agent runs here that would hear it: that the session goes on in the other workspace is seen all the same. */
const says: [who: string, how: { isShared: boolean }, say: () => Promise<unknown>][] = [
  ['a colleague says something in it', { isShared: true }, async () => {
    const colleague: ServerLink = await flow.colleague('小王')
    const [{ id }] = await colleague.call('GET', '/api/sessions')
    void colleague.call('POST', `/api/sessions/${id}/messages`, { text: '我是小王，还在吗' }).catch(() => {})
  }],
  ['its owner says something in it themselves', { isShared: true }, sayFromPage],
  ['its owner says something in one that nobody else sees', { isShared: false }, sayFromPage]
]
async function sayFromPage(): Promise<void> {
  await flow.page.type('.right textarea.msg', '接着改按钮')
  await flow.page.click('.right .foot .pri')
}

for (const [who, how, say] of says) {
  test(`the workspace of a session was deleted, and ${who}: under the title of the page that its owner has open stands the workspace in which it goes on, within seconds, the conversation says so once, and it can be opened in Orca from there`, async () => {
    await openedAndDeleted(how)
    await say()
    await until(() => under().includes('web · main'), flow.page)
    await until(() => lines().length > 0, flow.page)
    assert.deepEqual([lines(), under().includes('login-fix')], [[LINE], false], flow.page.text())
    // They can go on with it in Orca from the same page: with the file in which it goes on by now.
    const { page, host } = flow
    const button = [...page.root.querySelectorAll<HTMLButtonElement>('.right .u-head button')].find((one) => wordsIn(one) === '在 Orca 里打开')
    assert.equal(button?.disabled, false, page.text())
    button!.click()
    const { sessionId } = await until(() => page.last('session.show'), page) as { sessionId: string }
    const files = (await filesBelow(path.join(process.env.HOME!, '.claude', 'projects'))).map((one) => path.basename(one, '.jsonl'))
    assert.deepEqual([sessionId !== SESSION, files.includes(sessionId)], [true, true])
    const opened = () => (host.callsOf('agent.resume') as { sessionId: string; workspaceId: string }[]).some((one) => one.sessionId === sessionId && one.workspaceId === 'main')
    await until(() => opened() && host.callsOf('terminal.focus').length > 0, page)
    assert.equal(page.root.querySelector('.toast.danger'), null, page.text())
  })
}

// Against: “没送到：这个会话没有共享”, five seconds after its owner had said something there, on Windows, one time out of two (2026-12-25). To see that the session has moved does not show that.
for (const [who, how, say] of says) {
  test(`the workspace of a session was deleted, and ${who}: the words get to the agent that goes on with it, once, though it takes long until all of the session is on the server again`, async () => {
    await openedAndDeleted(how)
    const { page, host } = flow
    const root = path.join(process.env.HOME!, 'agent')
    mkdirSync(root)
    let claude: Awaited<ReturnType<typeof startClaude>> | undefined
    host.respond('agent.resume', async ({ sessionId }: { sessionId: string }) => {
      claude = await startClaude({ root, home: process.env.HOME!, sessionId, env: { ORCA_TERMINAL_HANDLE: 't1' } })
      await claude.become('idle')
      return { terminalId: 't1', started: true }
    })
    let goesOn = () => {}
    const released = new Promise<null>((resolve) => { goesOn = () => resolve(null) })
    flow.treat((where) => (/\/items$/.test(where) ? released : null))
    try {
      await say()
      const typed: string[] = []
      const isIn = async () => {
        typed.push(...(await claude?.commands() ?? []).filter((one) => /^send .*(接着改按钮|还在吗)/.test(one)))
        return typed.length > 0
      }
      await until(async () => await isIn() || page.shows('没送到'), page)
      assert.ok(typed.length === 1 && !page.shows('没送到'), page.text())
      goesOn()
      await until(() => lines().length > 0 && under().includes('web · main'), page)
      await new Promise((resolve) => setTimeout(resolve, 2_000)) // whatever would still be sent again
      await isIn()
      assert.deepEqual([typed.length, page.shows('没送到')], [1, false], page.text())
    } finally {
      goesOn()
      claude?.end()
    }
  })
}
