/**
 * What is told of a session that is only on this computer, and when it is shared.
 * Against: a session of 34 MB was uploaded for minutes before it could be connected to a group, where only a copy answers.
 */
import { assert, test } from 'orca/testing'
import type { OwnSession } from '../../protocol'
import type { Parts } from '../../worker/parts'
import type { Choice } from './protocol'
import { choices, reachOf, withWhom } from './whom'

/** Only its owner can open it. */
const NOBODY = { visibility: 'people', role: 'view', grants: [] }

const HERE = { local: 'one' }
/** `sharedId`: what comes of sharing it. */
function team(sharedId: string | null = 's1') {
  const shared: object[] = []
  return { shared, team: { hostId: 'h1', status: { me: { id: 'ann', name: '安' } }, async ask(host: string, method: string, { access }: { access: object }) { shared.push({ host, method, access }); return { sharedId } } } as unknown as Parts['team'] }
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

// Against: 1 and 3 of the audit of the functions: for a private chat, and for a group that could not be connected after all, the whole team could open it.
test('the server has to have it, or is an older one: it comes there for nobody but its owner, and is asked for once more', async () => {
  for (const why of [wantsIt, isOlder]) {
    const { team: one, shared } = team()
    const asked: object[] = []
    await withWhom({ team: one }, HERE, async (who) => {
      asked.push(who)
      if ('local' in who) throw why
      return {}
    })
    assert.deepEqual([asked.at(-1), shared], [{ session: 's1' }, [{ host: 'h1', method: 'share', access: NOBODY }]])
  }
})

test('anything else that is wrong is no reason to share it; and one whose passwords may stay in it is not connected', async () => {
  const { team: one, shared } = team(null)
  await assert.rejects(withWhom({ team: one }, HERE, async () => { throw new Error('群里有公司外面的人') }), /公司外面的人/)
  assert.deepEqual(shared, [])
  await assert.rejects(withWhom({ team: one }, HERE, async () => { throw wantsIt }), /密码可能去不干净/)
})

// Against: that the server was told which session it is by whoever only looked at what would come of connecting it.
test('what a copy of it could look up, this computer says itself: the server hears nothing before it is connected', async () => {
  const [here, atServer]: object[][] = [[], []]
  const one = { hostId: 'h1', async ask(...asked: unknown[]) { here.push(asked.slice(0, 3)); return { reads: false } }, link: { async call(...asked: unknown[]) { atServer.push(asked.slice(0, 3)); return { reads: true } } } } as unknown as Parts['team']
  assert.deepEqual(await reachOf({ team: one }, HERE), { reads: false })
  assert.deepEqual([here, atServer], [[['h1', 'feishu.reach', { sessionId: 'one' }]], []])
  assert.deepEqual(await reachOf({ team: one }, { session: 's1' }), { reads: true }, 'the server has this one')
})

test('of all that there are, each is there once, the last used first; one that answers in a group already says where, also when it is not shared', async () => {
  const own = (id: string, updatedAt: number, sharedId: string | null = null) => ({ id, hostId: 'h1', sharedId, title: id, project: 'web', agent: { kind: 'claude', name: 'Claude' }, state: 'idle', updatedAt }) as unknown as OwnSession
  const atServer = (key: string, about: Partial<Choice>) => ({ key, kind: 'session', title: key, isMine: true, ...about }) as Choice
  const group = { id: 'g1', name: '订单群' }
  const parts = { orca: { log() {} }, team: team().team, computers: { allSessions: async () => ({ sessions: [own('old', 1), own('new', 9), own('shared', 5, 's5')] }) } } as unknown as Parts
  const { sessions } = await choices(parts, { list: async () => ({ bots: [], why: '' }) }, async () => [atServer('s5', { at: 5 }), atServer('here:x', { here: 'old', answersIn: group })])
  assert.deepEqual(sessions.map(({ key, here, answersIn, isLocal }) => [key, here, answersIn?.name, isLocal]), [['new', 'new', undefined, true], ['s5', undefined, undefined, undefined], ['here:x', 'old', '订单群', true]])
})
