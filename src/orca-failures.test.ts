/** Why an agent in a chat of Orca's gave no answer, as Orca says it there. */
import type { OrcaWorkerApi } from 'orca/worker'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { failureIn, OrcaFailures } from './orca-failures'

type Rows = Parameters<typeof failureIn>[0]
const row = (body: Rows[number]['body'], more: Partial<Rows[number]> = {}): Rows[number] => ({ observedAt: 7, body, ...more })
const person = row({ kind: 'message', role: 'user' })
const failed = (failure: NonNullable<Rows[number]['body']['failure']>, more = {}) => row({ kind: 'status', text: 'Claude’s sign-in has expired.', failure }, more)

test('it is the last row that says why, in the words of the agent where Orca has them; no retry, no log, nothing of a subagent, and nothing that somebody has answered to', () => {
  const words = { text: 'Not logged in · Please run /login', audience: 'person' }
  assert.deepEqual(failureIn([person, failed({ kind: 'notSignedIn', detail: words })]), { text: words.text, at: 7 })
  assert.deepEqual(failureIn([person, failed({ kind: 'providerStartFailed', detail: { text: 'at Object.<anonymous> (/home/li/x.js)', audience: 'log' } })]), { text: 'Claude’s sign-in has expired.', at: 7 })
  assert.deepEqual(failureIn([person, failed({ kind: 'usageLimitReached', detail: words, usageLimit: { resetsAt: 9 } }), row({ kind: 'turn' })]), { text: words.text, at: 7, resetsAt: 9 })
  for (const rows of [[], [person], [failed({ kind: 'notSignedIn' }), person], [person, failed({ kind: 'providerRetrying' })], [person, failed({ kind: 'notSignedIn' }, { agentId: 'sub' })], [person, row({ kind: 'status', text: 'Compacted' })]]) assert.equal(failureIn(rows), null)
})

test('Orca is asked once a turn ended badly, and what it said counts until the agent does something again', async () => {
  const asked: unknown[] = []
  let told = 0
  let failures!: OrcaFailures
  const worker = await mountWorker({
    default: (orca: OrcaWorkerApi) => {
      failures = new OrcaFailures({
        orca, sessions: { sourceIdsOf: async (id) => [`codex:${id}`] }, chats: { find: async (id) => (id === 'terminal' ? null : { id: `chat of ${id}`, workspaceId: null, title: null }) },
        ask: async <T>(method: string, params?: object) => {
          asked.push([method, params])
          return { page: { items: [person, failed({ kind: 'notSignedIn' })] } } as T
        }
      }, () => { told++ })
    }
  }, { host: mockHost() })
  const says = (sessionId: string, state: 'working' | 'done', outcome?: 'success' | 'failure') => worker.emit('agent.status.changed', { workspaceId: 'here', paneKey: 'p', state, receivedAt: 1, sessionId, ...(outcome && { mainAgent: { state, outcome, stateStartedAt: 1 } }) })
  await says('a', 'working')
  await says('a', 'done', 'success')
  await says('terminal', 'done', 'failure')
  assert.deepEqual([asked, await failures.all(), told], [[], [], 0])
  await says('a', 'done', 'failure')
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(asked, [['agentSession.history', { sessionId: 'chat of a', direction: 'tail', limit: 10 }]])
  assert.deepEqual([await failures.all(), told], [[{ id: 'codex:a', text: 'Claude’s sign-in has expired.', at: 7 }], 1])
  await says('a', 'working')
  assert.deepEqual([await failures.all(), told], [[], 2])
})
