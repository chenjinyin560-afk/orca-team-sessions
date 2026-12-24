/** The one place where what the plugin reads itself and what Orca lists become one list. */
import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE } from './agents'
import type { OrcaSession } from './orca-sessions'
import { joined, type FileSession, type Known } from './own-list'
import type { Session } from './protocol'

const file = (id: string, updatedAt: number, about: Partial<FileSession> = {}): FileSession => ({ id, title: `文件里的 ${id}`, state: 'working', updatedAt, project: 'web', sharedId: null, ...about })
const inOrca = (id: string, updatedAt: number, kind = 'codex'): OrcaSession => ({ id, agent: agentOf(kind), title: `Orca 的 ${id}`, state: 'idle', updatedAt, messages: 3 })
const known = (files: FileSession[], shared: Partial<Session>[] = []): Known => ({
  hostId: 'h1', files, shared: shared as Session[],
  withSharing: (session) => ({ ...session, visibility: session.sharedId ? 'team' : 'private', composer: { kind: 'own' } })
})

test('a session that both lists have is one row, the program’s, with all that it has; the newest is first, whichever list it is from', () => {
  const rows = joined(known([file('a', 5), file('b', 1)]), [inOrca('c', 9), inOrca('a', 6, 'claude'), inOrca('d', 3)])
  assert.deepEqual(rows.map(({ id, agent, hostId }) => [id, agent.name, hostId]), [['c', 'Codex', null], ['a', 'Claude', 'h1'], ['d', 'Codex', null], ['b', 'Claude', 'h1']])
  assert.deepEqual(rows[1], { ...file('a', 5), visibility: 'private', composer: { kind: 'own' }, agent: CLAUDE, hostId: 'h1' })
})

test('what Orca alone lists is shared with nobody, and nothing says that one could write into it', () => {
  assert.deepEqual(joined(known([]), [inOrca('c', 9)]), [{ ...inOrca('c', 9), sharedId: null, visibility: 'private', hostId: null }])
  assert.equal(joined(known([]), [inOrca('old', 9, 'claude')])[0].hostId, null, 'one of Claude’s neither, when nothing of ours has read it')
})

test('another agent’s session with the same name as one of Claude’s is another session', () => {
  assert.deepEqual(joined(known([file('a', 5)], [{ id: 'srv', sourceId: 'c', hostId: 'h1' }]), [inOrca('a', 4), inOrca('c', 3)]).map(({ agent, sharedId }) => [agent.kind, sharedId]), [['claude', null], ['codex', null], ['codex', null]])
})

test('a session that Orca lists once for each file it has is one row, the one used last, whichever comes first; another agent’s of the same name stays', () => {
  const older = (kind: string): OrcaSession => ({ ...inOrca('a', 3, kind), title: '旧的那份' })
  const rows = joined(known([], [{ id: 'srv', sourceId: 'b', hostId: 'h2' }]), [older('claude'), inOrca('a', 9, 'claude'), inOrca('a', 8), older('codex'), inOrca('b', 7, 'claude'), { ...inOrca('b', 2, 'claude'), title: '旧的那份' }])
  assert.deepEqual(rows.map(({ id, agent, title, updatedAt }) => [id, agent.kind, title, updatedAt]), [['a', 'claude', 'Orca 的 a', 9], ['a', 'codex', 'Orca 的 a', 8], ['b', 'claude', 'Orca 的 b', 7]])
  assert.deepEqual(joined(known([]), [inOrca('a', 9, 'opencode2'), older('opencode')]).map(({ agent }) => agent.kind), ['opencode2'], 'its two versions keep their sessions in one place')
})

test('one of Claude’s that is on the server is the same session there, though the program here did not list it', () => {
  const [row] = joined(known([], [{ id: 'srv', sourceId: 'old', hostId: 'h2' }]), [inOrca('old', 9, 'claude')])
  assert.deepEqual([row.sharedId, row.visibility, row.hostId, row.composer], ['srv', 'team', 'h2', { kind: 'own' }])
})

test('what Orca’s bots ran by themselves is marked, by the very name that Orca gives such a run, also where the program calls it otherwise; nothing else is', () => {
  const bots = (id: string, kind: string, title: string): OrcaSession => ({ ...inOrca(id, 1, kind), title })
  const files = [file('tidied', 3, { title: 'Tidy-up: tidy your memory' }), file('mine', 2, { title: 'Look around' })]
  const rows = joined(known(files), [bots('look', 'codex', 'Look around'), bots('tidied', 'claude', 'Tidy-up'), bots('tidied', 'codex', '修支付'), bots('more', 'codex', 'Look around the shop'), bots('other', 'gemini', 'Look around')])
  assert.deepEqual(rows.filter(({ byBot }) => byBot).map(({ id, agent }) => `${agent.kind} ${id}`), ['claude tidied', 'codex look'])
  assert.equal(rows.length, 6)
})
