/** The one place where what the plugin reads itself and what Orca lists become one list. */
import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE, sourceIdOf } from './agents'
import type { OrcaSession } from './orca-sessions'
import { batchOf, joined, type FileSession, type Known } from './own-list'
import type { Session } from './protocol'

const file = (id: string, updatedAt: number, about: Partial<FileSession> = {}): FileSession => ({ id, title: `文件里的 ${id}`, state: 'working', updatedAt, project: 'web', sharedId: null, ...about })
const inOrca = (id: string, updatedAt: number, kind = 'codex'): OrcaSession => ({ id, agent: agentOf(kind), title: `Orca 的 ${id}`, state: 'idle', updatedAt, messages: 3 })
const CODEX = agentOf('codex')
const known = (files: FileSession[], shared: Partial<Session>[] = [], untold: string[] = []): Known => ({
  hostId: 'h1', files, untold, shared: shared as Session[],
  withSharing: (session) => ({ ...session, visibility: session.sharedId ? 'team' : 'private', composer: { kind: 'own' } })
})
/** One of Codex's that the program has read. */
const codexs = (id: string, updatedAt: number, about: Partial<FileSession> = {}) => file(sourceIdOf(CODEX, id), updatedAt, { state: 'unknown', ...about })

test('a session that both lists have is one row, the program’s, with all that it has; the newest is first, whichever list it is from', () => {
  const rows = joined(known([file('a', 5), file('b', 1)]), [inOrca('c', 9), inOrca('a', 6, 'claude'), inOrca('d', 3)])
  assert.deepEqual(rows.map(({ id, agent, hostId }) => [id, agent.name, hostId]), [['codex:c', 'Codex', null], ['a', 'Claude', 'h1'], ['codex:d', 'Codex', null], ['b', 'Claude', 'h1']])
  assert.deepEqual(rows[1], { ...file('a', 5), visibility: 'private', composer: { kind: 'own' }, agent: CLAUDE, hostId: 'h1', workspaceId: undefined })
})

test('one of Codex’s that both have is one row as well: the program’s, with where Orca opens it and what Orca says that it is at; without a word from Orca, what its file says', () => {
  const there = { ...inOrca('c', 9), workspaceId: 'w1' }
  const rows = (state: OrcaSession['state']) => joined(known([codexs('c', 5, { state: 'working', title: '自己的名字' })]), [{ ...there, state }])
  assert.deepEqual(rows('waiting'), [{ ...codexs('c', 5), title: '自己的名字', state: 'waiting', visibility: 'private', composer: { kind: 'own' }, agent: CODEX, hostId: 'h1', workspaceId: 'w1' }])
  assert.deepEqual(rows('unknown').map(({ state }) => state), ['working'], 'it can run in another terminal, of which Orca knows nothing')
  assert.deepEqual(joined(known([codexs('c', 5)]), []).map(({ id, agent, state }) => [id, agent, state]), [['codex:c', CODEX, 'unknown']])
})

test('what a program ran with Codex is left out of Orca’s list, too', () => {
  assert.deepEqual(joined(known([], [], ['codex:ran']), [inOrca('ran', 9), inOrca('had', 8)]).map(({ id }) => id), ['codex:had'])
})

test('one that a program ran cannot be shared, unless it is on the server already', () => {
  const rows = joined(known([file('ran', 3, { byProgram: true }), file('shared', 2, { byProgram: true, sharedId: 'srv' })]), [])
  assert.deepEqual(rows.map(({ id, hostId, byProgram }) => [id, hostId, byProgram]), [['ran', null, true], ['shared', 'h1', true]])
})

test('a batch has as many as were asked for and says whether there are more; it does not end between two of the same moment', () => {
  const rows = joined(known([file('a', 5), file('b', 4), file('c', 3), file('d', 3), file('e', 1)]), [])
  const batch = (limit: number) => {
    const { sessions, more } = batchOf(rows, limit)
    return [sessions.map(({ id }) => id).join(''), more]
  }
  assert.deepEqual([batch(2), batch(3), batch(4), batch(5), batch(6)], [['ab', true], ['ab', true], ['abcd', true], ['abcde', false], ['abcde', false]])
})

test('what Orca alone lists is shared with nobody, and nothing says that one could write into it', () => {
  assert.deepEqual(joined(known([]), [inOrca('c', 9)]), [{ ...inOrca('c', 9), id: 'codex:c', sharedId: null, visibility: 'private', hostId: null }])
  assert.equal(joined(known([]), [inOrca('old', 9, 'claude')])[0].hostId, null, 'one of Claude’s neither, when nothing of ours has read it')
})

test('another agent’s session with the same name as one of Claude’s is another session', () => {
  assert.deepEqual(joined(known([file('a', 5)], [{ id: 'srv', sourceId: 'c', hostId: 'h1' }]), [inOrca('a', 4), inOrca('c', 3)]).map(({ agent, sharedId }) => [agent.kind, sharedId]), [['claude', null], ['codex', null], ['codex', null]])
})

test('one that is on the server is the same session there, though the program here did not list it', () => {
  for (const [kind, sourceId] of [['claude', 'old'], ['codex', 'codex:old']]) {
    const [row] = joined(known([], [{ id: 'srv', sourceId, hostId: 'h2' }]), [inOrca('old', 9, kind)])
    assert.deepEqual([row.id, row.sharedId, row.visibility, row.hostId, row.composer], [sourceId, 'srv', 'team', 'h2', { kind: 'own' }])
  }
})

test('a session that Orca lists once for each file it has is one row, the one used last, whichever comes first; another agent’s of the same name stays', () => {
  const older = (kind: string): OrcaSession => ({ ...inOrca('a', 3, kind), title: '旧的那份' })
  const rows = joined(known([], [{ id: 'srv', sourceId: 'b', hostId: 'h2' }]), [older('claude'), inOrca('a', 9, 'claude'), inOrca('a', 8), older('codex'), inOrca('b', 7, 'claude'), { ...inOrca('b', 2, 'claude'), title: '旧的那份' }])
  assert.deepEqual(rows.map(({ id, agent, title, updatedAt }) => [id, agent.kind, title, updatedAt]), [['a', 'claude', 'Orca 的 a', 9], ['codex:a', 'codex', 'Orca 的 a', 8], ['b', 'claude', 'Orca 的 b', 7]])
  const states = joined(known([codexs('c', 5)]), [{ ...inOrca('c', 8), state: 'waiting' }, { ...inOrca('c', 2), state: 'idle' }]).map(({ id, state }) => [id, state])
  assert.deepEqual(states, [['codex:c', 'waiting']], 'also for the one that the program has read')
  assert.deepEqual(joined(known([]), [inOrca('a', 9, 'opencode2'), older('opencode')]).map(({ agent }) => agent.kind), ['opencode2'], 'its two versions keep their sessions in one place')
})

test('what Orca’s bots ran by themselves is marked, by the very name that Orca gives such a run, also where the program calls it otherwise; nothing else is', () => {
  const bots = (id: string, kind: string, title: string): OrcaSession => ({ ...inOrca(id, 1, kind), title })
  const files = [file('tidied', 3, { title: 'Tidy-up: tidy your memory' }), file('mine', 2, { title: 'Look around' })]
  const rows = joined(known(files), [bots('look', 'codex', 'Look around'), bots('tidied', 'claude', 'Tidy-up'), bots('tidied', 'codex', '修支付'), bots('more', 'codex', 'Look around the shop'), bots('other', 'gemini', 'Look around')])
  assert.deepEqual(rows.filter(({ byBot }) => byBot).map(({ id }) => id), ['tidied', 'codex:look'])
  assert.equal(joined(known([codexs('read', 5)]), [bots('read', 'codex', 'Tidy-up')])[0].byBot, true, 'one of Codex’s that the program has read as well')
  assert.equal(rows.length, 6)
})
