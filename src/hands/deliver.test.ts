/** Where words that this person hands over go, when a session was in a chat once and is in a terminal now. Everything around it is a stand-in. */
import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE, sourceIdOf } from '../agents'
import { Computers } from '../computers'
import type { Place } from '../hand-to-session'
import { Delivery } from './deliver'

/** @param terminalId in which terminal it runs now; null: in none */
function around(terminalId: string | null) {
  const did: string[] = []
  const delivery = new Delivery({
    orca: { log: () => {} }, team: { hostId: 'h1', intoOwn: async (_: string, words: string) => void did.push(`typed ${words}`) },
    computers: { open: async () => ({}), show: async () => null }, opener: { open: async () => null },
    sessions: { whereIs: async () => (terminalId ? { workspaceId: 'here', terminalId, state: 'idle' } : null) },
    chats: { find: async () => ({ id: 'from before', workspaceId: null, title: null }), say: async ({ id }: { id: string }, words: string) => void did.push(`${id}: ${words}`) }
  } as unknown as ConstructorParameters<typeof Delivery>[0])
  const into = (agent: string, behind: boolean) => {
    const place: Place = { agent: agentOf(agent), title: '修登录', session: { workspaceId: 'here', agent, sessionId: 'x1' }, hostId: 'h1' }
    return delivery.into(place, '接着做', behind, 'one', async () => {}).then(() => '', (error: Error) => error.message)
  }
  return { did, into }
}

test('words do not go into the chat that a session had before while it runs in a terminal: Claude has them typed there, and into one of Codex’ they do not go', async () => {
  // Guards: codex-beta3a 5.
  const { did, into } = around('t1')
  assert.match(await into('codex', false), /话送不进终端里的 Codex/)
  assert.match(await into('codex', true), /话送不进终端里的 Codex/)
  assert.deepEqual(did, [])
  assert.equal(await into(CLAUDE.kind, false), '')
  assert.deepEqual(did, ['typed 接着做'])
})

test('into the chat that has it, they go', async () => {
  const { did, into } = around(null)
  assert.deepEqual([await into('codex', false), await into(CLAUDE.kind, false), did], ['', '', ['from before: 接着做', 'from before: 接着做']])
})

test('whoever wants to see the session hears why it did not come to the front; what was said there before is there all the same (Review 18 of 飞书)', async () => {
  const place: Place = { agent: agentOf('codex'), title: '修登录', chat: { id: 'gone', workspaceId: null } } as unknown as Place
  const [said, logged]: string[][] = [[], []]
  const delivery = new Delivery({
    orca: { log: (line: string) => logged.push(line) }, team: { hostId: 'h1' }, computers: {}, sessions: {},
    opener: { showChat: async () => { throw new Error('这个聊天已经删掉了') } }, chats: { say: async (_: object, words: string) => void said.push(words) }
  } as unknown as ConstructorParameters<typeof Delivery>[0])
  await assert.rejects(delivery.show(place), /没能切到「修登录」：这个聊天已经删掉了/)
  assert.equal((await delivery.into(place, '接着做', false, 'one', async () => {})).state, 'sent')
  assert.deepEqual([said, logged], [['接着做'], ['没能切到「修登录」：这个聊天已经删掉了']])
})

// Guards the review of beta.5: a box that was sent to one session, without anybody hearing that, and to another one then, was taken for the same message there.
test('the same words from the same box have one name for each session that they go to, however often they are sent', async () => {
  const names: string[] = []
  const team = { hostId: 'h1', status: { me: { id: 'ann' } }, link: { call: async (_: string, __: string, { messageId }: { messageId: string }) => void names.push(messageId) } }
  const delivery = new Delivery({ team, computers: { sharedIdOf: async () => null } } as unknown as ConstructorParameters<typeof Delivery>[0])
  const send = (hostId: string, sessionId: string) => delivery.into({ agent: CLAUDE, title: '修登录', session: { workspaceId: null, agent: CLAUDE.kind, sessionId }, hostId }, '接着做', true, 'one', async () => {})
  for (const [hostId, sessionId] of [['laptop', 'x1'], ['laptop', 'x1'], ['laptop', 'x2'], ['desk', 'x1']] as const) await send(hostId, sessionId)
  assert.deepEqual([names[0] === names[1], new Set(names).size], [true, 3])
})

test('the same session is on two computers, and one of them is shared: words for the other one go to that other one, and to no colleague (Codex 1 of the review of 订阅)', async () => {
  const sourceId = sourceIdOf(CLAUDE, 'x1')
  /** By which way it goes. `alsoHere`: what else the server calls the computer that was chosen. */
  const way = async (hostId: string, alsoHere: string[] = []) => {
    const said: [path: string, hostId?: string][] = []
    const team = {
      hostId: 'h1', alsoHere: [], status: { me: { id: 'ann' } }, ask: async () => ({ sessions: [], agents: [], others: {}, alsoHere }),
      link: { call: async (method: string, path: string, body?: { hostId?: string }) => (method === 'POST' ? void said.push([path, body!.hostId]) : path.startsWith('/api/rules') ? { repositories: [] } : [{ id: 'shared', sourceId, hostId: 'desk' }]) }
    }
    const computers = new Computers({ log: () => {} } as never, team as never, {} as never, {} as never)
    const delivery = new Delivery({ team, computers } as unknown as ConstructorParameters<typeof Delivery>[0])
    await delivery.into({ agent: CLAUDE, title: '修登录', session: { workspaceId: null, agent: CLAUDE.kind, sessionId: 'x1' }, hostId }, '接着做', true, 'one', async () => {})
    return said
  }
  assert.deepEqual(await way('laptop'), [['/api/own/messages', 'laptop']])
  assert.deepEqual(await way('desk'), [['/api/sessions/shared/messages', undefined]])
  assert.deepEqual(await way('desk again', ['desk']), [['/api/sessions/shared/messages', undefined]], 'the same computer by another name')
})

// Orca takes words by the name of the chat alone.
test('小王 uses /clear in the chat right when their words are to go there: they do not get into the new session, and 小王 hears that they did not go', async () => {
  const [did, chats]: [string[], ({ id: string } | null)[]] = [[], [{ id: 'c1' }, null]]
  const delivery = new Delivery({
    orca: { log: () => {} }, team: { hostId: 'h1' }, computers: { open: async () => ({}), show: async () => null }, opener: {}, sessions: { whereIs: async () => null },
    chats: { find: async () => chats.shift(), say: async (_: object, words: string) => void did.push(words) }
  } as unknown as ConstructorParameters<typeof Delivery>[0])
  const place: Place = { agent: agentOf(CLAUDE.kind), title: '修登录', session: { workspaceId: 'here', agent: CLAUDE.kind, sessionId: 'x1' }, hostId: 'h1' }
  await assert.rejects(delivery.into(place, '接着做', false, 'one', async () => {}), /可能刚在那里开了新的会话。没有送/)
  assert.deepEqual(did, [])
})
