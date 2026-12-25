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
  writeFileSync(file, `${record('v1', null, '修登录', { forkedFrom: { sessionId: SESSION, messageUuid: 'u1' } })}\n${record('v2', 'v1', words)}\n`)
}
type Row = Parameters<Rewound['without']>[0][number]
const row = (id: string, more: Partial<Row>): Row => ({ id, sharedId: null, updatedAt: Date.now(), state: 'idle', ...more })
const listed = async () => (await ask<OwnList>('computers.allSessions', { hostId })).sessions.map(({ id }) => id).toSorted()

test('6 号：回溯过的聊天在“我的”里只剩一行，是现在的那一份；从它分支出去的是另一个聊天，照旧列着', async () => {
  splitOff(BACK, '改问这个')
  splitOff(BRANCH, '另开一个')
  assert.deepEqual(await listed(), [BACK, BRANCH])
})

test('6 号：回溯以前那一份还共享着，就还在“我的”里，能从那里停止共享；停了以后只剩一行', async () => {
  await ask('jobs.start', { kind: 'share', title: '修登录', hostId, sessionId: SESSION, access: TEAM })
  const { sharedId } = await until(async () => (await ask<OwnList>('computers.allSessions', { hostId })).sessions.find((one) => one.sharedId))
  splitOff(BACK, '改问这个')
  assert.deepEqual(await listed(), [SESSION, BACK])
  await ask('session.remove', { id: sharedId })
  await until(async () => (await listed()).join() === BACK)
})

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
