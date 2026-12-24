/** What this computer's program is told of the sessions that Orca has open, and when. */
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaWorkerApi } from 'orca/worker'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { OrcaSessions } from './orca-sessions'
import { OrcaWord } from './orca-word'
import { orcaLists } from './worker/testing'

test('the sessions of all agents but Claude that are open in Orca go by the names they have on the server, with what they are at and whether that is in a chat', async () => {
  const host = mockHost()
  orcaLists(host, [])
  const at = (terminalId: string | null, agent: string | null, state: 'working' | 'waiting' | 'done', sessionId: string | null) => ({ terminalId, title: null, agent, state, stateStartedAt: 1, sessionId })
  host.respond('agents.list', { agents: [at('t1', 'gemini', 'working', 'a'), at(null, 'dsh', 'done', 'b c'), at('t3', 'claude', 'working', 'd'), at('t6', 'opencode2', 'working', 'ses_1'), at('t4', null, 'waiting', 'e'), at('t5', 'cursor', 'waiting', null)] })
  let sessions!: OrcaSessions
  await mountWorker({ default: (orca: OrcaWorkerApi) => { sessions = new OrcaSessions(orca, () => {}) } }, { host })
  assert.deepEqual(await sessions.openOnes(), [{ id: 'gemini:a', state: 'working', isInChat: false }, { id: 'dsh:b c', state: 'idle', isInChat: true }, ...['opencode', 'opencode2'].map((kind) => ({ id: `${kind}:ses_1`, state: 'working' as const, isInChat: false }))], 'Orca may call it after either version of OpenCode')
})

test('what changes while Orca is asked is asked for once more, and nobody is asked where no session is read', async () => {
  const heard: string[][] = []
  let asked = 0
  const team = { readsHere: false, hearOrca: (open: { id: string }[]) => void heard.push(open.map(({ id }) => id)) }
  const word = new OrcaWord({ openOnes: async () => [{ id: `dsh:${++asked}`, state: 'idle', isInChat: true }], workspacesHere: async () => undefined }, team)
  try {
    await word.pass()
    assert.equal(asked, 0)
    team.readsHere = true
    const passing = word.pass()
    for (let times = 0; times < 5; times++) void word.pass()
    await sleep(100)
    assert.deepEqual(heard, [['dsh:1']], 'not with every step that an agent takes')
    await passing
    assert.deepEqual(heard, [['dsh:1'], ['dsh:2']])
  } finally {
    word.stop()
  }
})
