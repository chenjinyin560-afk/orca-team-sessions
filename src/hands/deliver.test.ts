/** Where words that this person hands over go, when a session was in a chat once and is in a terminal now. Everything around it is a stand-in. */
import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE } from '../agents'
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
