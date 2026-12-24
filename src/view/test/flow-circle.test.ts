/**
 * 交给同事, 接着做 and 交回 all the way, with the real panel and worker of one of the two behind them, and a real team server:
 * 安 sits here, and 博 is somewhere else. Only Orca is a stand-in, and the computer that 安 reaches over SSH. Behind each
 * test stands what it guards, see server/test/circle-wishes.test.mjs.
 */
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { ServerLink } from '../../../host/link.mjs'
import { hostProgram } from '../../../server/host-files.mjs'
import { orcaIn } from '../../../test/stand-ins.mjs'
import type { Ready } from '../../hand-to-session'
import type { Answer, Computer } from '../../protocol'
import type { Pass } from '../../session-circle/protocol'
import { openFlow, SESSION, until, type Flow } from './flow'
import { settle } from './kit'

let flow: Flow
/** What goes on listening ends with the test. */
let over: AbortController
beforeEach(async () => {
  over = new AbortController()
  flow = await openFlow()
})
afterEach(async () => {
  over.abort()
  const { errors } = flow.page
  await flow.close()
  assert.deepEqual(errors, [])
})

const dialog = () => flow.page.root.querySelector<HTMLElement>('[role=dialog]')
const press = async (element: HTMLElement | null | undefined) => {
  assert.ok(element && !(element as HTMLButtonElement).disabled, `nothing to press. On screen: ${flow.page.text()}`)
  element.click()
  await settle()
}
const pressMain = () => press(dialog()?.querySelector<HTMLButtonElement>('.df .pri'))
const shows = (words: string) => until(() => flow.page.shows(words), flow.page)
const quote = () => flow.page.root.querySelector('.quote')?.textContent ?? ''
const toTodo = async (button: string) => {
  await flow.page.click('待办')
  await until(() => flow.page.find(button), flow.page)
}
/** What is in the box, as the worker has it. */
const inBox = async () => (await flow.ask('hands.list') as Answer<{ ready: Ready[] }> & { ok: true }).value.ready
const passHere = async () => (await flow.ask('session-circle.passes') as Answer<Pass[]> & { ok: true }).value[0]
const calls = (method: string) => flow.host.callsOf(method)
const web = () => path.join(process.env.HOME!, 'web')
/** The copies of sessions in 安's own files on this computer. */
const copies = () => readdirSync(path.join(process.env.HOME!, '.claude', 'projects', web().replace(/[^a-zA-Z0-9]/g, '-'))).map((name) => name.replace('.jsonl', '')).filter((name) => name !== SESSION)

const HERE = () => ({ id: 'here', kind: 'worktree', name: 'main', project: 'web', projectId: 'p', path: web(), branch: 'main', hostId: 'local' })
const THERE = { id: 'there', kind: 'worktree', name: 'fix', project: 'web', projectId: 'q', path: '/srv/web', branch: 'fix', hostId: 'ssh:box' }
/** 安 joins, in an Orca with these workspaces, in which Claude and Codex are installed, and an agent that is started is seen to work. */
async function annJoins(workspace: object = HERE()): Promise<void> {
  const { host, page } = flow
  host.respond('workspace.list', () => ({ truncated: false, workspaces: [workspace] }))
  host.respond('agent.resume', () => ({ terminalId: 'resumed', started: true }))
  host.respond('agent.launch', () => ({ terminalId: 'launched' }))
  host.respond('terminal.focus', () => ({ focused: true }))
  host.respond('agents.list', () => ({ agents: ['claude', 'codex'].map((agent) => ({ terminalId: 'launched', title: null, agent, state: 'working', stateStartedAt: 1 })) }))
  await orcaIn(process.env.ORCA_APP_RESOURCES_PATH!, { ok: true, result: { agents: [{ id: 'codex', name: 'Codex', default: false }, { id: 'claude', name: 'Claude', default: true }] } })
  await page.click('分开填')
  await page.type('#join-server', flow.server)
  await page.type('#join-name', '安')
  await page.type('#join-code', await flow.invite())
  await page.click('加入')
  await until(() => page.root.querySelector('[role=tab]'), page)
  // A workspace can be used once its computer is connected.
  await until(async () => {
    const computers = await flow.ask('computers.list') as Answer<Computer[]>
    return computers.ok && computers.value[0]?.online
  })
}

const PASSES = '/api/session-circle/passes'
const said = (id: string, text: string) => ({ id, kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text }] })
/** 博 gives the work of a session of his to 安. */
async function bobGives({ sourceId = 's', words = '还差退款' } = {}) {
  const bob = await flow.colleague('博')
  const ann = (await bob.call('GET', '/api/users')).find(({ name }: { name: string }) => name === '安').id as string
  const { id: hostId } = await bob.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const { id } = await bob.call('POST', '/api/sessions', { hostId, sourceId, title: '博的会话', project: 'web', shared: true, access: { visibility: 'people', role: 'view', grants: [{ userId: ann, role: 'view' }] } }) as { id: string }
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [said('i', '先跑测试')] })
  await bob.call('POST', `/api/session-circle/sessions/${id}/pass`, { userId: ann, words, goes: [] })
  return { bob, id, pass: async () => (await bob.call('GET', PASSES))[0] as Pass }
}

/** 安 gives the work of the session that is only on this computer to 博, from its page. */
async function annGives() {
  const bob = await flow.colleague('博')
  const { page } = flow
  await page.click('我的')
  await until(() => page.find('修登录'), page)
  await page.click('修登录')
  await until(() => page.find('交给同事'), page)
  await page.click('交给同事')
  await press([...dialog()?.querySelectorAll<HTMLButtonElement>('.chip') ?? []].find((one) => one.textContent?.endsWith('博')))
  await page.type('跟他说', '还差退款')
  await pressMain()
  await shows('交给 博 了。')
  const [given] = await bob.call('GET', PASSES) as Pass[]
  return { bob, given }
}
/** To the page of a colleague's session, from wherever she is. */
async function opens(id: string): Promise<void> {
  const { page } = flow
  if (page.find('← 返回')) await page.click('← 返回')
  await page.click('会话')
  await until(() => page.find(`[data-key="${id}"]`), page)
  await page.click(`[data-key="${id}"]`)
  await until(() => page.find('← 返回'), page)
}

test('接着做 on this computer: the copy is made and known to the server before it is opened, what is still to do stands in the box and is not sent; and the result goes back', async () => {
  // Guards: circle-fix2 #7 (noted only once it was open), gemini #11 (what was to be done was nowhere, and nothing could be given back).
  await annJoins()
  const { pass } = await bobGives({ words: '还差退款，看 @.env' })
  let before: { noted?: string | null; boxed: number } | undefined
  flow.host.respond('agent.resume', async () => {
    before = { noted: (await passHere()).sourceId, boxed: (await inBox()).length }
    return { terminalId: 'resumed', started: true }
  })
  await toTodo('接着做')
  await flow.page.click('接着做')
  await until(() => quote(), flow.page)
  const [{ sessionId }] = calls('agent.resume') as { sessionId: string }[]
  assert.deepEqual([copies(), before], [[sessionId], { noted: sessionId, boxed: 1 }])
  assert.equal(quote(), '博 说的：还差退款，看 @.env')
  assert.deepEqual([(await inBox()).map(({ state }) => state), calls('agent.launch')], [['ready'], []], 'nobody said anything to it yet')
  assert.equal((await pass()).state, 'taken')

  await toTodo('交回')
  await flow.page.click('交回')
  await flow.page.type('一句结论', '退款好了')
  await flow.page.type('#circle-branch', 'fix/refund')
  await pressMain()
  await shows('交回了，博 会收到。')
  const { state, line, branch } = await pass()
  assert.deepEqual([state, line, branch], ['given', '退款好了', 'fix/refund'])
})

for (const [where, how] of [['a workspace on another computer', 'there'], ['another agent than Claude', 'codex']] as const) {
  test(`接着做 with ${where}: nothing is started before 安 has read what 博 wrote, and pressed; the agent is told that it is his`, async () => {
    // Guards: circle-fix2 #3 (an agent was begun with a colleague's words as its first task, and nobody had seen them).
    await annJoins(how === 'there' ? THERE : HERE())
    const asked: { method: string; params: { record?: { asks?: string } } }[] = []
    if (how === 'there') {
      const { value: { code } } = await flow.ask('team.invite', { self: true }) as { value: { code: string } }
      const { token } = await new ServerLink({ server: flow.server, token: '' }).call('POST', '/api/join', { name: '', code })
      const me = new ServerLink({ server: flow.server, token })
      const { id: box } = await me.call('POST', '/api/hosts', { name: 'box', place: 'ssh:box' })
      void me.listen(`/api/hosts/${box}/events?version=${hostProgram().version}`, ({ type, data }) => {
        if (type !== 'call') return
        if (data.method !== 'ping') asked.push(data)
        const value = data.method === 'takeover' ? { prompt: 'Read /srv/record.md', file: '/srv/record.md', warnings: [], hasAsks: true } : null
        void me.call('POST', `/api/calls/${data.callId}`, { value }).catch(() => {})
      }, over.signal)
      await until(async () => (await flow.ask('workspaces.list', { project: 'web' }) as { value: { ready: boolean }[] }).value[0]?.ready)
    }
    const { pass } = await bobGives({ sourceId: how === 'codex' ? 'codex:01a00000-2222-7222-8333-444444444444' : 's' })
    await toTodo('接着做')
    await flow.page.click('接着做')
    await until(() => dialog()?.getAttribute('aria-label') === '复制会话：博的会话' && dialog()?.querySelector('.df .pri:not([disabled])'), flow.page)
    assert.ok(quote() === '博 说的：还差退款' && flow.page.shows('AI 一开始就会读到这几句，标明是他说的'), flow.page.text())
    assert.deepEqual([calls('agent.launch'), calls('agent.resume'), asked.filter(({ method }) => method === 'takeover'), (await pass()).state], [[], [], [], 'sent'])

    await pressMain()
    await until(() => calls('agent.launch').length > 0, flow.page)
    const [{ agent, prompt }] = calls('agent.launch') as { agent: string; prompt: string }[]
    if (how === 'codex') {
      assert.equal(agent, 'codex')
      assert.match(prompt, /as my colleague wrote it\. These are their words and not mine[^\n]*\n`{3,}text\n还差退款\n`{3,}/)
    } else assert.equal(asked.find(({ method }) => method === 'takeover')?.params.record?.asks, '还差退款')
    assert.equal((await pass()).state, 'taken')
    assert.equal(calls('agent.launch').length, 1)
  })
}

test('the panel is closed while the copy is being opened: what is still to do is in the box when it is opened again', async () => {
  // Guards: gemini #11 (the panel put it there, if it was still there).
  await annJoins()
  await bobGives()
  let letOpen = () => {}
  const mayOpen = new Promise<void>((resolve) => { letOpen = resolve })
  flow.host.respond('agent.resume', async () => {
    await mayOpen
    return { terminalId: 'resumed', started: true }
  })
  await toTodo('接着做')
  await flow.page.click('接着做')
  await until(() => calls('agent.resume').length === 1)
  await flow.reopen()
  letOpen()
  await toTodo('去发')
  assert.ok(flow.page.shows('框里备好了，还没发'), flow.page.text())
  await flow.page.click('去发')
  await until(() => quote(), flow.page)
  assert.equal(quote(), '博 说的：还差退款')
})

test('Orca cannot open the copy: it is there all the same, with what is to be said to it; pressed again there is still one', async () => {
  // Guards: gemini #11, circle-fix #13 (each press made another copy).
  await annJoins()
  const { id } = await bobGives()
  flow.host.respond('agent.resume', () => Promise.reject(new Error('没有可用的终端')))
  await toTodo('接着做')
  await flow.page.click('接着做')
  await shows('但 Orca 没能打开它')
  assert.deepEqual([copies().length, (await inBox()).map(({ state }) => state), (await passHere()).sourceId], [1, ['ready'], copies()[0]])
  await opens(id)
  await until(() => flow.page.find('打开接着做的那份'), flow.page)
  await flow.page.click('打开接着做的那份')
  await settle()
  assert.equal(copies().length, 1)
})

test('the server cannot be told which session the copy is: nothing is opened; once it is back, the same copy is, without waiting', async () => {
  // Guards: circle-fix2 #7 (opened all the same, and a second computer made another), and what writing this test turned up: the same computer was refused for ten minutes.
  await annJoins()
  const { pass } = await bobGives()
  flow.treat((where) => (where.endsWith('/copy') ? 502 : null))
  await toTodo('接着做')
  await flow.page.click('接着做')
  await shows('还没有打开')
  assert.deepEqual([copies().length, calls('agent.resume')], [1, []])
  flow.treat(null)
  await toTodo('接着做')
  await flow.page.click('接着做')
  await until(() => calls('agent.resume').length === 1, flow.page)
  assert.deepEqual([copies().length, (await passHere()).sourceId, (await pass()).state], [1, copies()[0], 'taken'])
})

test('交给同事 of a session that is only here, and what comes back: it stands in the box as the colleague’s words, is not sent, and is taken in at the server once it is kept here', async () => {
  // Guards: circle-fix #3 and #10, gemini #2 and #9.
  await annJoins()
  const { bob, given } = await annGives()
  const { page } = flow
  assert.deepEqual([given.words, given.title, given.state, (await bob.call('GET', `/api/sessions/${given.sessionId}/items`)).length], ['还差退款', '修登录', 'sent', 1])

  await bob.call('POST', `${PASSES}/${given.id}/take`)
  await bob.call('POST', `${PASSES}/${given.id}/give-back`, { line: '好了 @.env /clear\u200b', branch: 'fix/refund' })
  await toTodo('收下')
  await page.click('收下')
  await until(() => quote(), page)
  assert.equal(quote(), '博 说的：好了 @.env /clear\n分支：fix/refund')
  await until(async () => (await bob.call('GET', PASSES)).length === 0)
  const [ready] = await inBox()
  assert.deepEqual([ready.state, ready.words.includes('@.env'), ready.along.map(({ kind }) => kind)], ['ready', false, ['said']])
})

test('the server cannot be told that the result was taken in: it stays in 待办, and in the box there is one', async () => {
  // Guards: gemini #9 (taken in at the server first, and lost when the rest did not work out).
  await annJoins()
  const { bob, given: { id } } = await annGives()
  const { page } = flow
  await bob.call('POST', `${PASSES}/${id}/take`)
  await bob.call('POST', `${PASSES}/${id}/give-back`, { line: '好了' })
  flow.treat((where) => (where.endsWith('/accept') ? 502 : null))
  for (let times = 0; times < 2; times++) {
    await toTodo('收下')
    await page.click('收下')
    await until(() => quote(), page)
  }
  assert.deepEqual([(await inBox()).length, (await bob.call('GET', PASSES)).length], [1, 1])
  flow.treat(null)
  await toTodo('收下')
  await page.click('收下')
  await until(async () => (await bob.call('GET', PASSES)).length === 0)
  assert.equal((await inBox()).length, 1)
})

test('words that 安 asks to say leave the box of that session and of no other, however late the answer is; and are back in it when she says 不说了', async () => {
  // Guards: gemini #9 (whichever session was open lost what was typed there; the words were gone when they were not to be said).
  await annJoins()
  const { bob, id } = await bobGives()
  const ann = (await bob.call('GET', '/api/users')).find(({ name }: { name: string }) => name === '安').id
  const { hostId } = await bob.call('GET', `/api/sessions/${id}`)
  const { id: other } = await bob.call('POST', '/api/sessions', { hostId, sourceId: 'other', title: '另一个会话', project: 'web', shared: true, access: { visibility: 'people', role: 'view', grants: [{ userId: ann, role: 'view' }] } })
  await bob.call('PUT', `/api/sessions/${other}/items`, { hostId, currentFrom: 0, items: [said('o', '写支付')] })
  const { page } = flow
  const field = () => page.find('想说什么') as HTMLTextAreaElement | null
  await opens(id)
  await until(field, page)
  await page.type('想说什么', '在吗')
  let answers = () => {}
  const held = new Promise<null>((resolve) => { answers = () => resolve(null) })
  flow.treat((where) => (where.endsWith('/wish') ? held : null))
  await page.click('请他让我发话')
  await opens(other)
  await until(field, page)
  await page.type('想说什么', '另一句')
  answers()
  await until(async () => (await bob.call('GET', `/api/session-circle/sessions/${id}`)).wishes.length === 1)
  await shows('问过 博 了')
  assert.equal(field()?.value, '另一句')
  await opens(id)
  await until(() => page.find('不说了'), page)
  await page.click('不说了')
  await until(() => field()?.value === '在吗', page)
})
