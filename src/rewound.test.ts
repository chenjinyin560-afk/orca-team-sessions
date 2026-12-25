/** 我的 with a chat of Orca's that was taken back, the whole way: the panel's request, the real worker, team server and program, and files as Claude writes them. Only Orca is a stand-in. */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { toldHere } from './feishu/project/subs'
import { ORCA } from './orca-chats'
import { OrcaCommandError } from './orca-command'
import type { Computer, OwnList } from './protocol'
import { Rewound } from './rewound'
import { openFlow, SESSION, until, type Flow } from './view/test/flow'

const [BACK, BRANCH] = ['22222222-3333-4444-8555-666666666666', '33333333-4444-4555-8666-777777777777']
const TEAM = { visibility: 'team', role: 'edit', grants: [] }
const real = { ...ORCA }
let flow: Flow
let hostId: string
/** Which chat of Orca's has a session, or had it before it was taken back. */
let chats: Record<string, string>

beforeEach(async () => {
  chats = { [SESSION]: 'chat-1', [BACK]: 'chat-1', [BRANCH]: 'chat-2' }
  ORCA.askOrca = (async (...words: string[]) => {
    const id = words[2]
    if (chats[id]) throw new OrcaCommandError('agent_provider_id', `${id} is the agent's own conversation id. Address it as orca_session_id:${chats[id]}.`)
    if (words[1] === 'read') return { entries: [], limited: false }
    if (!id?.startsWith('orca_session_id:')) throw new OrcaCommandError('agent_unknown', `No agent ${id} on this Orca.`)
    return { kind: 'chat', places: [{ worktreeId: 'web', title: '修登录' }] }
  }) as unknown as typeof ORCA.askOrca
  flow = await openFlow()
  await ask('team.join', { server: flow.server, name: '安', code: await flow.invite() })
  hostId = (await until(async () => (await ask<Computer[]>('computers.list')).find(({ online }) => online))).hostId!
})
afterEach(async () => {
  Object.assign(ORCA, real)
  await flow.close()
})

async function ask<T>(name: string, input?: unknown): Promise<T> {
  const answer = await flow.ask(name, input) as { ok: boolean; value: T; text: string }
  if (!answer.ok) throw new Error(answer.text)
  return answer.value
}
/** As Orca has Claude write it: all that is kept of the one before, and where that is from in each record. */
function splitOff(id: string, words: string): void {
  const web = path.join(process.env.HOME!, 'web')
  const record = (uuid: string, parentUuid: string | null, content: string, more = {}) => JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd: web, sessionId: id, version: '1', message: { role: 'user', content }, ...more })
  const file = path.join(process.env.HOME!, '.claude', 'projects', web.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`)
  writeFileSync(file, `${record('v1', null, '修登录', { forkedFrom: { sessionId: SESSION, messageUuid: 'u1' } })}\n${record('v2', 'v1', words)}\n${JSON.stringify({ type: 'custom-title', customTitle: '修登录 (fork)', sessionId: id })}\n`)
}
type Row = Parameters<Rewound['without']>[0][number]
const row = (id: string, more: Partial<Row>): Row => ({ id, title: '修登录', sharedId: null, updatedAt: Date.now(), state: 'idle', ...more })
const listed = async () => (await ask<OwnList>('computers.allSessions', { hostId })).sessions.map(({ id }) => id).toSorted()

test('6 号：回溯过的聊天在“我的”里只剩一行，是现在的那一份；从它分支出去的是另一个聊天，照旧列着', async () => {
  splitOff(BACK, '改问这个')
  splitOff(BRANCH, '另开一个')
  assert.deepEqual(await listed(), [BACK, BRANCH])
})

test('6 号：共享着的聊天回溯以后还是一行，共享跟着走，能从那里停止共享；标题是原来的，没有 (fork)', async () => {
  await ask('jobs.start', { kind: 'share', title: '修登录', hostId, sessionId: SESSION, access: TEAM })
  const { sharedId } = await until(async () => (await ask<OwnList>('computers.allSessions', { hostId })).sessions.find((one) => one.sharedId))
  splitOff(BACK, '改问这个')
  const rows = async () => (await ask<OwnList>('computers.allSessions', { hostId })).sessions.map((one) => [one.id, one.sharedId, one.title])
  await until(async () => JSON.stringify(await rows()) === JSON.stringify([[BACK, sharedId, '修登录']]))
  await ask('session.remove', { id: sharedId })
  await until(async () => (await listed()).join() === BACK)
})

for (const [when, hasWorked] of [['在 Orca 里干过活以后回溯到开头的，同事那边只剩一行', true], ['重开 Orca 以后第一次听到的聊天，换了编号，Orca 又说它是空的，同事那边不动', false]] as const) {
  test(`7 号：${when}`, async () => {
    await ask('jobs.start', { kind: 'share', title: '修登录', hostId, sessionId: SESSION, access: TEAM })
    const { sharedId } = await until(async () => (await ask<OwnList>('computers.allSessions', { hostId })).sessions.find((one) => one.sharedId))
    const says = (sessionId: string, state: 'working' | 'done') => flow.worker.emit('agent.status.changed', { workspaceId: 'web', paneKey: 'chat', state, receivedAt: Date.now(), sessionId })
    if (hasWorked) await says(SESSION, 'working')
    await says(SESSION, 'done')
    await says(BACK, 'done')
    const words = () => flow.store.currentItems(sharedId!).map(({ blocks }: { blocks: { text?: string }[] }) => blocks[0].text).join()
    if (hasWorked) return void await until(async () => words() === '回到了开头，还没有接着说')
    await new Promise((resolve) => setTimeout(resolve, 8_000))
    assert.equal(words(), '修登录')
  })
}

test('6 号：回溯以前那一份选作了迭代的订阅，就算连着东西', async () => {
  const kept = { s1: { agent: 'claude', sessionId: SESSION, workspaceId: null }, s2: { agent: 'codex', sessionId: BACK, workspaceId: null } }
  assert.deepEqual(await toldHere({ storage: { get: async () => kept } as never }), [SESSION, `codex:${BACK}`])
  assert.deepEqual(await toldHere({ storage: { get: async () => undefined } as never }), [])
})

test('6 号：不知道旧的那份连没连着东西、Orca 没说是不是同一个聊天、或者它自己还开着的时候，两行都列着', async () => {
  const [old, now] = [row('a', { state: 'closed' }), row('b', { splitFrom: 'a' })]
  const chat = { id: 'chat-1', workspaceId: null, title: null }
  const left = (needs: Partial<ConstructorParameters<typeof Rewound>[0]>, rows = [now, old]) => new Rewound({ chats: { which: async () => chat }, held: async () => [], tell: () => {}, ...needs }).without(rows).then((all) => all.map(({ id }) => id).join())
  assert.equal(await left({}), 'b')
  assert.equal(await left({ held: async () => ['a'] }), 'b,a', 'a bot answers with it')
  assert.equal(await left({ held: async () => { throw new Error('服务器没连上') } }), 'b,a')
  assert.equal(await left({ chats: { which: async () => null } }), 'b,a', 'neither is in a chat, as after --fork-session in a terminal')
  assert.equal(await left({ chats: { which: async () => { throw new Error('Orca 没有回答') } } }), 'b,a')
  assert.equal(await left({}, [now, { ...old, state: 'idle' }]), 'b,a')
})

test('6 号：分支出去的聊天和原来的同名，照 Orca 左边那样标成分支；回溯的、终端里分出去的、Orca 没说的都不标', async () => {
  const chatOf = new Map<string, string | null>([['a', 'chat-1'], ['b', 'chat-2'], ['c', 'chat-1'], ['d', null]])
  const which = async (id: string) => {
    if (!chatOf.has(id)) throw new Error('Orca 没有回答')
    const chat = chatOf.get(id)
    return chat ? { id: chat, workspaceId: null, title: null } : null
  }
  const rewound = new Rewound({ chats: { which }, held: async () => [], tell: () => {} })
  const rows = [row('a', {}), ...['b', 'c', 'd', 'e'].map((id) => row(id, { splitFrom: 'a' }))]
  assert.deepEqual((await rewound.without(rows)).filter((one) => one.isBranch).map(({ id }) => id), ['b'])

  // Real Orca on Windows, 12-25: once the branch itself was taken back, the mark was gone.
  const after = [...rows.map((one) => (one.id === 'b' ? { ...one, state: 'closed' as const } : one)), row('b2', { splitFrom: 'b', was: ['b'] })]
  assert.deepEqual((await rewound.without(after)).filter((one) => one.isBranch).map(({ id }) => id), ['b2'])
})

test('分支出去的聊天，标题里的 (fork) 照旧；回溯的不带，用户自己写在中间的不动', async () => {
  const chatOf = new Map([['a', 'chat-1'], ['b', 'chat-1'], ['c', 'chat-2']])
  const rewound = new Rewound({ chats: { which: async (id) => ({ id: chatOf.get(id)!, workspaceId: null, title: null }) }, held: async () => [], tell: () => {} })
  const rows = [row('b', { splitFrom: 'a', title: '(fork) 怎么用 (fork) (fork)' }), row('c', { splitFrom: 'a', title: '接口 (fork)' }), row('a', { state: 'closed', title: '接口' })]
  assert.deepEqual((await rewound.without(rows)).map(({ id, title }) => [id, title]), [['b', '(fork) 怎么用'], ['c', '接口 (fork)']])
})

// Against: after Orca was closed and opened again there was one more row, of the file from before: its command answered nothing for the first 19 seconds (2026-12-25).
test('6 号：这台电脑记着哪个接着哪个的，不用再问 Orca，重开以后也只有一行；回溯过两次的也是', async () => {
  const rewound = new Rewound({ chats: { which: async () => { throw new Error('Orca 还没起来') } }, held: async () => [], tell: () => {} })
  const rows = [row('c', { splitFrom: 'b', was: ['a', 'b'], title: '接口 (fork)' }), row('b', { splitFrom: 'a', state: 'closed' }), row('a', { state: 'closed' })]
  assert.deepEqual((await rewound.without(rows)).map(({ id, title, was }) => [id, title, was]), [['c', '接口', ['a', 'b']]])
})

test('6 号：Orca 回答得慢，先把两行列出来，知道了再说一声，下一次就只剩一行', async () => {
  let [answer, told] = [(_chat: { id: string; workspaceId: null; title: null }) => {}, 0]
  const said = new Promise<{ id: string; workspaceId: null; title: null }>((resolve) => { answer = resolve })
  const rewound = new Rewound({ chats: { which: () => said }, held: async () => [], tell: () => { told++ } })
  const rows = [row('b', { splitFrom: 'a' }), row('a', { state: 'closed' })]
  assert.equal((await rewound.without(rows, 20)).length, 2)
  answer({ id: 'chat-1', workspaceId: null, title: null })
  await until(() => told === 1)
  assert.deepEqual((await rewound.without(rows, 20)).map(({ id }) => id), ['b'])
})
