/** Whether someone may write into a session, as the worker tells the panel of every session. */
import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE } from '../agents'
import type { Session } from '../protocol'
import { composerOf, withComposers } from './writing'

const theirs = { agent: CLAUDE, mine: false, canEdit: true, state: 'idle' as Session['state'] }

test('one’s own session takes one’s words, a colleague’s only where its owner lets the team write; while its agent waits for its owner, only theirs are taken, and only in a chat of Orca’s', () => {
  assert.deepEqual(composerOf({ ...theirs, mine: true }), { kind: 'own' })
  assert.deepEqual(composerOf(theirs), { kind: 'direct' })
  assert.deepEqual(composerOf({ ...theirs, state: 'working' }), { kind: 'direct' }, 'what runs takes a message when it gets to it')
  assert.deepEqual(composerOf({ ...theirs, state: 'closed' }), { kind: 'direct' }, 'what is closed is opened for it')
  assert.deepEqual(composerOf({ ...theirs, canEdit: false }), { kind: 'none', why: 'view' })
  assert.deepEqual(composerOf({ ...theirs, state: 'waiting' }), { kind: 'none', why: 'waiting' })
  assert.deepEqual(composerOf({ ...theirs, mine: true, state: 'waiting' }), { kind: 'none', why: 'waiting' }, 'in a terminal it would answer for them')
  assert.deepEqual(composerOf({ ...theirs, mine: true, state: 'waiting', inChat: true }), { kind: 'own', waits: true }, 'in a chat it waits behind that')
  assert.deepEqual(composerOf({ ...theirs, state: 'waiting', inChat: true }), { kind: 'none', why: 'waiting' }, 'a colleague’s waits nowhere')
  assert.deepEqual(composerOf({ ...theirs, canEdit: false, state: 'waiting' }), { kind: 'none', why: 'view' }, 'who may only read is told that, which stays so')
})

test('nothing can be written to someone who has left or to a computer that was disconnected, whatever was allowed before', () => {
  assert.deepEqual(composerOf({ ...theirs, ownerLeft: true }), { kind: 'none', why: 'left' })
  assert.deepEqual(composerOf({ ...theirs, ownerLeft: true, disconnected: true, canEdit: false }), { kind: 'none', why: 'left' })
  assert.deepEqual(composerOf({ ...theirs, disconnected: true }), { kind: 'none', why: 'disconnected' })
  assert.deepEqual(composerOf({ ...theirs, mine: true, disconnected: true }), { kind: 'none', why: 'disconnected' })
})

test('a session that is open outside Orca, or in two places there, takes nothing, also once its owner has allowed a step', () => {
  for (const why of ['outside', 'several'] as const) {
    const mine = { ...theirs, mine: true, unreachable: why }
    assert.deepEqual([composerOf(mine), composerOf({ ...mine, state: 'waiting' })], [{ kind: 'none', why }, { kind: 'none', why }])
  }
})

test('a session keeps all that is known of it, and says besides what may be written; Orca is asked about those on this computer only', async () => {
  const asked: unknown[] = []
  const unreachable = async (sessions: unknown[]) => {
    asked.push(...sessions)
    return new Map([['own-1', 'outside' as const]])
  }
  const mine = { ...theirs, mine: true, hostId: 'here' }
  const sessions = [{ ...theirs, id: 's1', title: '修登录' }, { ...mine, id: 's2', sourceId: 'own-1' }, { ...mine, id: 's3', sourceId: 'own-2' }, { ...mine, id: 's4', sourceId: 'own-1', hostId: 'elsewhere' }]
  const answer = await withComposers({ hostId: 'here', unreachable }, sessions)
  assert.deepEqual(answer.map(({ composer }) => composer), [{ kind: 'direct' }, { kind: 'none', why: 'outside' }, { kind: 'own' }, { kind: 'own' }])
  assert.deepEqual(answer.map(({ composer: _, ...session }) => session), sessions)
  assert.deepEqual(asked, [{ id: 'own-1', state: 'idle' }, { id: 'own-2', state: 'idle' }])
})

test('what a session on this computer is at, this computer says, and not the server, which hears of it later; so whatever is read last, the session does not close and open again on screen', async () => {
  // Guards: what walking 发30 on a real Orca showed (five changes within two seconds of opening a session, and the box came and went).
  const mine = { ...theirs, mine: true, hostId: 'here', state: 'closed' as const, doing: null as null | { name: string; about: string } }
  const step = { name: 'Bash', about: 'npm test' }
  const sessions = [
    { ...mine, sourceId: 'waits' }, { ...mine, sourceId: 'rests', state: 'working' as const, doing: step }, { ...mine, sourceId: 'works', state: 'working' as const, doing: step }, { ...mine, sourceId: 'gone', state: 'idle' as const },
    { ...mine, sourceId: 'waits', hostId: 'elsewhere' }, { ...mine, mine: false, sourceId: 'waits' }, { ...mine, sourceId: 'codex:c', agent: agentOf('codex'), state: 'working' as const, doing: step }
  ]
  const now = new Map([['waits', { state: 'waiting' as const, inChat: true }], ['rests', { state: 'idle' as const, inChat: false }], ['works', { state: 'working' as const, inChat: true }]])
  const read = async (claudesNow: () => Promise<typeof now | null>) => (await withComposers({ hostId: 'here', unreachable: async () => new Map(), claudesNow }, sessions)).map(({ state, inChat = false, doing, composer }: { state: string; inChat?: boolean; doing?: unknown; composer: unknown }) => [state, inChat, doing, composer])
  assert.deepEqual(await read(async () => now), [
    ['waiting', true, undefined, { kind: 'own', waits: true }], ['idle', false, null, { kind: 'own' }], ['working', true, step, { kind: 'own' }], ['closed', false, null, { kind: 'own' }],
    ['closed', false, null, { kind: 'own' }], ['closed', false, null, { kind: 'direct' }], ['working', false, step, { kind: 'none', why: 'terminal' }]
  ])
  assert.deepEqual((await read(async () => null)).map(([state]) => state), sessions.map(({ state }) => state), 'where nothing is read here, the server is all there is')
})

test('one of Codex’ takes words while it is closed, as it is opened in a chat for them; not where a terminal has it, nor where Orca has nothing but terminals', () => {
  const codexs = { ...theirs, agent: agentOf('codex'), inChat: false }
  for (const state of ['unknown', 'closed'] as const) assert.deepEqual([composerOf({ ...codexs, state }), composerOf({ ...codexs, state, mine: true })], [{ kind: 'direct' }, { kind: 'own' }])
  for (const state of ['idle', 'working', 'waiting'] as const) assert.deepEqual(composerOf({ ...codexs, state }), { kind: 'none', why: 'terminal' })
  assert.deepEqual(composerOf({ ...codexs, state: 'unknown', mine: true, isFar: true }), { kind: 'none', why: 'far' })
  assert.deepEqual(composerOf({ ...codexs, state: 'unknown', canEdit: false }), { kind: 'none', why: 'view' })
})

test('a session of another agent takes words where it is open in a chat, and nowhere else, from its owner neither; what its owner allows comes before that', async () => {
  const other = { ...theirs, agent: agentOf('gemini') }
  for (const more of [{}, { mine: true }, { state: 'waiting' as const }, { state: 'unknown' as const, inChat: false }]) assert.deepEqual(composerOf({ ...other, ...more }), { kind: 'none', why: 'agent' })
  assert.deepEqual([composerOf({ ...other, inChat: true }), composerOf({ ...other, inChat: true, mine: true })], [{ kind: 'direct' }, { kind: 'own' }])
  for (const [more, why] of [[{ canEdit: false }, 'view'], [{ state: 'waiting' }, 'waiting'], [{ ownerLeft: true }, 'left'], [{ disconnected: true }, 'disconnected']] as const) {
    assert.deepEqual(composerOf({ ...other, inChat: true, ...more }), { kind: 'none', why })
  }
  assert.deepEqual(await withComposers({ hostId: 'here', unreachable: async () => new Map() }, [{ ...theirs, agent: undefined }]), [{ ...theirs, composer: { kind: 'direct' } }], 'the released server says no agent: what it has is Claude’s')
})
