/** What is told of a chat while a colleague looks at its session: when each turn went on, and the words being written, but not what the agent thinks, nor anything of another session. */
import { afterEach, assert, test } from 'orca/testing'
import type { Parts } from '../worker/parts'
import { chatNow, TOOLS } from './index'
import { sayingIn, turnsIn, type Page } from './rows'

const real = { ...TOOLS }
afterEach(() => {
  chatNow.stop!()
  Object.assign(TOOLS, real)
})

const turn = (state: string, more = {}) => ({ state, startedAt: 1_000, ...more })
const says = (text: string, state?: string, more = {}) => ({ itemId: 'm', observedAt: 2_000, turnScope: { kind: 'turn', turnItemId: 't' }, body: { kind: 'message', role: 'assistant', ...(state && { state }), blocks: [{ type: 'text', text }] }, ...more })
const page = (state: string, ...items: object[]) => ({ items, latestTurn: { itemId: 't', turn: turn(state) } }) as Page

test('of the rows of a chat the times of its turns and the last words of its agent are taken: whole words while they are written, and not for long once they are', () => {
  const thinks = { ...says('想一想', 'running'), body: { kind: 'message', role: 'reasoning', state: 'running', blocks: [{ type: 'text', text: '想一想' }] } }
  const helper = says('助手说的', 'running', { agentId: 'a1' })
  assert.deepEqual(sayingIn(page('running', says('看 /home/li/ord', 'running'), helper)), { at: 2_000, text: '看 ', isOpen: true })
  assert.deepEqual(sayingIn(page('running', says('先看订单'))), { at: 2_000, text: '先看订单', isOpen: true }, 'Claude’s rows do not say whether they are whole')
  assert.deepEqual(sayingIn(page('running', says('先看 src/a.ts'), thinks)), { at: 2_000, text: '先看 src/a.ts', isOpen: false })
  assert.equal(sayingIn(page('completed', says('看完了 a.ts')))?.isOpen, false)
  assert.equal(sayingIn(page('running', thinks)), null)
  const rows = [{ itemId: 'a', observedAt: 1, body: { kind: 'turn', ...turn('completed', { completedAt: 9_000, outcome: 'success' }) } }, { itemId: 'b', observedAt: 1, body: { kind: 'turn', ...turn('completed', { durationMs: 500 }) } }]
  assert.deepEqual(turnsIn({ items: rows, latestTurn: { itemId: 'c', turn: turn('running') } }), [['a', { from: 1_000, to: 9_000, how: 'success' }], ['b', { from: 1_000, to: 1_500 }], ['c', { from: 1_000 }]])
})

test('a chat that went on with another session after /clear tells nothing any more, and one that never had this session nothing at all', async () => {
  let has: string | null = 'one'
  let chat = 'chat-1'
  const told: unknown[] = []
  Object.assign(TOOLS, {
    ask: async (method: string, { limit = 0 }: { limit?: number }) => {
      if (limit > 200) throw new Error('Too big: expected number to be <=200') // as Orca says it
      if (method === 'agentSession.history') return { page: page('running', says(has === 'one' ? '好' : '另一个会话里的话', 'running')), providerSession: has === null ? null : { id: has } }
      throw Object.assign(new Error(`Use orca_session_id:${chat}`), { code: 'agent_provider_id' })
    },
    askOrca: async () => { throw new Error('not asked') }
  })
  const show = TOOLS.ask
  Object.assign(TOOLS, { ask: async (method: string, params: { id?: string }) => (method === 'agent.show' && params.id === `orca_session_id:${chat}` ? { kind: 'chat', places: [] } : show(method, params, 0)) })
  const parts = {
    orca: { log: () => {} }, computers: { reached: async () => new Set(['h1']) },
    team: { wordsForOthers: (_: string, __: string, text: string) => text, link: { call: async (_: string, __: string, body: unknown) => void told.push(body) } }
  } as unknown as Parts
  const follow = () => chatNow.calls!['chat-now.follow']!({ hostId: 'h1', sessionId: 'one', sharedId: 's1', lasts: 60_000 }, parts as never, async () => {})
  assert.deepEqual(await follow(), { kind: 'chat', turns: [{ from: 1_000 }], saying: { at: 2_000, text: '好' } })
  has = 'two'
  chat = 'chat-2' // which has it now
  for (const end = Date.now() + 5_000; told.length === 0 && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(told, [{ hostId: 'h1', saying: null }])
})
