/**
 * What is told of a session that is only on this computer: which one it is, and nothing in it.
 * Against: a session of 34 MB was uploaded for minutes before it could be connected to a group, where only a copy answers.
 */
import { assert, test } from 'orca/testing'
import type { OwnSession } from '../../protocol'
import type { Parts } from '../../worker/parts'
import type { Choice } from './protocol'
import { choices, ownSessions, reachOf, withWhom } from './whom'

const HERE = { local: 'one' }
/** `shared`: what this computer was asked to share. */
function team() {
  const shared: object[] = []
  return { shared, team: { hostId: 'h1', status: { me: { id: 'ann', name: '安' } }, async ask(host: string, method: string, { access }: { access: object }) { shared.push({ host, method, access }); return { sharedId: 's1' } } } as unknown as Parts['team'] }
}
/** The server says of one that it does not have that it has to have it. */
const wantsIt = Object.assign(new Error('先共享'), { code: 'share_first' })
/** One from before it could do without the session. */
const isOlder = Object.assign(new Error('session 不对'), { code: 'bad_input' })

test('a copy is to answer: the server is told which session it is, and it is not shared', async () => {
  const { team: one, shared } = team()
  const asked: object[] = []
  assert.deepEqual(await withWhom({ team: one }, HERE, async (who) => { asked.push(who); return { undo: 'u1' } }), { undo: 'u1' })
  assert.deepEqual([asked, shared], [[{ local: { host: 'h1', session: 'one' } }], []], 'nor is it told what it is called')
})

// Against: “only when they press 共享 does anything of a session go to the server”.
test('a server from before it could do without the session wants to have it: it does not get it, and it is said what is to be done', async () => {
  for (const why of [wantsIt, isOlder]) {
    const { team: one, shared } = team()
    await assert.rejects(withWhom({ team: one }, HERE, async () => { throw why }), /请管理员更新服务器/)
    assert.deepEqual(shared, [])
  }
  const { team: one, shared } = team()
  await assert.rejects(withWhom({ team: one }, HERE, async () => { throw new Error('这个群已经不在了') }), /这个群已经不在了/)
  assert.deepEqual(shared, [])
})

// Against: that the server was told which session it is by whoever only looked at what would come of connecting it.
test('what a copy of it could look up, this computer says itself: the server hears nothing before it is connected', async () => {
  const [here, atServer]: object[][] = [[], []]
  const one = { hostId: 'h1', async ask(...asked: unknown[]) { here.push(asked.slice(0, 3)); return { reads: false } }, link: { async call(...asked: unknown[]) { atServer.push(asked.slice(0, 3)); return { reads: true } } } } as unknown as Parts['team']
  assert.deepEqual(await reachOf({ team: one }, HERE), { reads: false })
  assert.deepEqual([here, atServer], [[['h1', 'feishu.reach', { sessionId: 'one' }]], []])
  assert.deepEqual(await reachOf({ team: one }, { session: 's1' }), { reads: true }, 'the server has this one')
})

test('to choose from in Feishu there are all of this computer, the last used first, without what programs and Orca’s own Bots have begun', async () => {
  const one = (id: string, updatedAt: number, about: object = {}) => ({ id, hostId: 'h1', title: id, state: 'idle', updatedAt, ...about })
  const parts = { team: { hostId: 'h1' }, computers: { allSessions: async () => ({ sessions: [one('old', 1), one('new', 9), one('auto', 5, { byProgram: true }), one('bots', 6, { byBot: true }), one('shared', 7, { sharedId: 's1' })] }) } } as unknown as Parts
  assert.deepEqual((await ownSessions(parts)).map(({ sourceId }) => sourceId), ['new', 'shared', 'old'])
})

test('of all that there are, each is there once, the last used first; one that answers in a group already says where, also when it is not shared', async () => {
  const own = (id: string, updatedAt: number, sharedId: string | null = null) => ({ id, hostId: 'h1', sharedId, title: id, project: 'web', agent: { kind: 'claude', name: 'Claude' }, state: 'idle', updatedAt }) as unknown as OwnSession
  const atServer = (key: string, about: Partial<Choice>) => ({ key, kind: 'session', title: key, isMine: true, ...about }) as Choice
  const group = { id: 'g1', name: '订单群' }
  const parts = { orca: { log() {} }, team: team().team, computers: { allSessions: async () => ({ sessions: [own('old', 1), own('new', 9), own('shared', 5, 's5')] }) } } as unknown as Parts
  const { sessions } = await choices(parts, { list: async () => ({ bots: [], why: '' }) }, async () => [atServer('s5', { at: 5 }), atServer('here:x', { here: 'old', answersIn: group })])
  assert.deepEqual(sessions.map(({ key, here, answersIn, isLocal }) => [key, here, answersIn?.name, isLocal]), [['new', 'new', undefined, true], ['s5', undefined, undefined, undefined], ['here:x', 'old', '订单群', true]])
})
