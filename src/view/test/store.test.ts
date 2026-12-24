/** What does not touch the page: one record for each session, the groups of the lists, the words about time, and people’s circles. */
import { assert, test } from 'orca/testing'
import { asOne } from '../acts'
import { groupOwn, groupTeam, type Grouping } from '../logic/groups'
import { wordsOf } from '../logic/jobs'
import { hueOf, letterOf } from '../logic/people'
import { fromOwn, fromServer, keyOf, withoutServer, withRecords } from '../logic/records'
import { ago, dayOf } from '../logic/time'
import { createStore, initialState } from '../store'
import { NOON, ann, fail, own, session } from './kit'

test('a session of one’s own has one record under one name, from before it is shared and after, in both lists', () => {
  const before = fromOwn(own({ id: 'local', title: '写支付' }), ann)
  let records = withRecords({}, [before])
  assert.deepEqual([before.key, before.id, before.canOpen], ['ann/local', null, false])

  // It is shared: its computer says under which name it is on the server, and the team's list has it, too.
  const onServer = session({ id: 'srv', title: '写支付', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'local', branch: 'pay', state: 'working' })
  assert.equal(keyOf(onServer), before.key, 'the same name as before')
  records = withRecords(records, [fromOwn(own({ id: 'local', title: '写支付', sharedId: 'srv', visibility: 'team', role: 'view' }), ann)])
  records = withRecords(records, [fromServer(onServer)])
  assert.deepEqual(Object.keys(records), ['ann/local'])
  assert.deepEqual([records['ann/local'].id, records['ann/local'].own, records['ann/local'].state, records['ann/local'].branch, records['ann/local'].canOpen], ['srv', { hostId: 'h1', id: 'local' }, 'working', 'pay', true])

  // Its computer lists it again: what only the server says stays.
  records = withRecords(records, [fromOwn(own({ id: 'local', title: '写支付和退款', sharedId: 'srv', visibility: 'team', state: 'idle' }), ann)])
  assert.deepEqual([records['ann/local'].title, records['ann/local'].state, records['ann/local'].branch], ['写支付和退款', 'idle', 'pay'])
  // It is no longer shared.
  records = withRecords(records, [fromOwn(own({ id: 'local', title: '写支付和退款' }), ann)])
  assert.deepEqual([records['ann/local'].id, records['ann/local'].canOpen], [null, false])
})

test('a session of one’s own that is on the server and whose file is on two of one’s computers is one record still: no computer is in its name, and the list read last says what it is and where', () => {
  const onServer = (hostId: string, title: string) => fromServer(session({ id: 'srv', title, owner: '安', ownerId: 'ann', mine: true, hostId, sourceId: 'local' }))
  let records = withRecords({}, [onServer('h1', '写支付')])
  // She goes on with it on the other computer: the server goes by that one from then on.
  records = withRecords(records, [onServer('h2', '写支付和退款')])
  assert.deepEqual([Object.keys(records), records['ann/local'].title, records['ann/local'].own], [['ann/local'], '写支付和退款', { hostId: 'h2', id: 'local' }])
  // “我的” lists the first computer, where the file is as it was.
  records = withRecords(records, [fromOwn(own({ id: 'local', title: '写支付', sharedId: 'srv', visibility: 'team' }), ann)])
  assert.deepEqual([Object.keys(records), records['ann/local'].title, records['ann/local'].own], [['ann/local'], '写支付', { hostId: 'h1', id: 'local' }])
})

test('while it is on no server, each computer’s is a record by itself, also beside the one of the same name that another computer shares (W5: words went to the wrong one)', () => {
  const on = (hostId: string, about: Parameters<typeof own>[0] = {}) => fromOwn(own({ id: 'local', hostId, ownId: `at ${hostId} local`, onlyOn: hostId, title: `${hostId} 上的`, ...about }), ann)
  const both = withRecords({}, [on('h1'), on('h2')])
  assert.deepEqual(Object.values(both).map(({ key, title, canOpen }) => [key, title, canOpen]), [['ann/local @h1', 'h1 上的', true], ['ann/local @h2', 'h2 上的', true]])
  const shared = withRecords(both, [fromOwn(own({ id: 'local', hostId: 'h2', title: 'h2 上的', sharedId: 'srv', visibility: 'team' }), ann), on('h1', { hasTwin: true })])
  assert.deepEqual([shared['ann/local']?.own?.hostId, shared['ann/local @h1']?.id, shared['ann/local @h1']?.hasTwin], ['h2', null, true])
})

test('what the server says of a computer that is away or was disconnected is in the one record also when “我的” was read last', () => {
  const about = { title: '在 WSL 里的', state: 'closed' as const, disconnected: true, composer: { kind: 'none' as const, why: 'disconnected' as const } }
  const row = fromOwn(own({ id: 'far', sharedId: 'srv', hostId: 'h2', ...about }), ann)
  const inTeam = fromServer(session({ id: 'srv', owner: '安', ownerId: 'ann', mine: true, hostId: 'h2', sourceId: 'far', ...about }))
  const after = (read: typeof row) => {
    const { state, lastState, disconnected, composer } = withRecords({ [inTeam.key]: inTeam }, [read])['ann/far']
    return [state, lastState, disconnected, composer]
  }
  assert.deepEqual(after(row), ['closed', undefined, true, about.composer])
  assert.deepEqual(after(fromOwn(own({ id: 'far', sharedId: 'srv', hostId: 'h2', state: 'closed', lastState: 'working' }), ann)), ['closed', 'working', false, { kind: 'own' }])
})

test('a colleague’s session is known under its name on the server; that its computer is away is forgotten once it is heard of again', () => {
  const lost = fromServer(session({ state: 'closed', lastState: 'working' }))
  assert.deepEqual([lost.key, lost.own, lost.lastState], ['s1', null, 'working'])
  const back = withRecords({ s1: lost }, [fromServer(session({ state: 'working' }))])
  assert.deepEqual([back.s1.state, back.s1.lastState], ['working', undefined])
})

test('a session that the server has no longer is only on its computer again if it is one’s own, and not known any more if it is a colleague’s', () => {
  const mine = fromServer(session({ id: 'srv', title: '写支付', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'local' }))
  const left = withoutServer(withoutServer(withRecords({}, [mine, fromServer(session())]), 'ann/local'), 's1')
  assert.deepEqual(Object.keys(left), ['ann/local'])
  const { id, canOpen, visibility, own: where, title } = left['ann/local']
  assert.deepEqual([id, canOpen, visibility, where, title], [null, false, 'private', { hostId: 'h1', id: 'local' }, '写支付'])
  assert.deepEqual(withoutServer(left, 's1'), left, 'what is not known cannot go')
})

test('the team’s list has each session in one group: who waits, what runs, then by the day it was used', () => {
  const now = new Date(2026, 11, 23, 0, 30).getTime()
  const at = (hours: number) => now - hours * 3_600_000
  const rec = (id: string, about: object) => fromServer(session({ id, ...about }))
  const [waiting, running, today, yesterday, week, old] = [rec('w', { state: 'waiting' }), rec('r', { state: 'starting' }), rec('t', { updatedAt: at(0.2) }), rec('y', { updatedAt: at(1) }), rec('k', { updatedAt: at(24 * 5) }), rec('o', { updatedAt: at(24 * 9) })]
  const groups = groupTeam([waiting, today, yesterday, running, week, old], [waiting, running], now)
  assert.deepEqual(groups.map(({ name, keys }) => [name, ...keys]), [['等人确认', 'w'], ['正在运行', 'r'], ['今天', 't'], ['昨天', 'y'], ['最近 7 天', 'k'], ['更早', 'o']])
})

test('a day begins at midnight where this person is: half an hour into it, an hour ago was yesterday', () => {
  const midnight = new Date(2026, 11, 23, 0, 0).getTime()
  assert.deepEqual([dayOf(midnight - 60_000, midnight + 60_000), dayOf(midnight, midnight + 60_000), dayOf(midnight - 60_000, midnight - 1)], ['昨天', '今天', '今天'])
  assert.deepEqual([ago(0, 59_000), ago(0, 61_000), ago(0, 59 * 60_000 + 59_000), ago(0, 3_600_000), ago(0, 47 * 3_600_000), ago(0, 49 * 3_600_000)], ['刚刚', '1 分钟前', '59 分钟前', '1 小时前', '1 天前', '2 天前'])
})

test('one’s own sessions are grouped by whether somebody else may see them, then by the day; or by project or agent, the one used last first', () => {
  const now = NOON
  const day = 86_400_000
  const rec = (id: string, about: object) => fromOwn(own({ id, ...about }), ann)
  const [shared, kept, recent, old] = [rec('a', { sharedId: 's', visibility: 'people', updatedAt: now - 90 * day }), rec('b', { sharedId: 't', visibility: 'private', updatedAt: now - day }), rec('c', { updatedAt: now - 5 * day, project: '' }), rec('codex:d', { updatedAt: now - 31 * day, project: 'api', agent: { kind: 'codex', name: 'Codex' } })]
  const groups = (by: Grouping) => groupOwn([kept, recent, old, shared], by, now).map(({ name, keys }) => [name, ...keys])
  assert.deepEqual(groups('time'), [['已经共享', 'ann/a'], ['昨天', 'ann/b'], ['最近 7 天', 'ann/c'], ['更早', 'ann/codex:d']])
  assert.deepEqual(groups('project'), [['web', 'ann/b', 'ann/a'], ['不知道是哪个项目', 'ann/c'], ['api', 'ann/codex:d']])
  assert.deepEqual(groups('agent'), [['Claude', 'ann/b', 'ann/c', 'ann/a'], ['Codex', 'ann/codex:d']])
})

test('a person’s circle has the last character of their name, and a colour that is always theirs', () => {
  assert.deepEqual(['陈工', ' 小王 ', 'Bob', '👩‍💻', ''].map(letterOf), ['工', '王', 'b', '👩‍💻', '?'])
  assert.equal(hueOf('user-1'), hueOf('user-1'))
  assert.notEqual(hueOf('user-1'), hueOf('user-2'))
  assert.ok([hueOf(''), hueOf('a'), hueOf('很长的编号'.repeat(20))].every((hue) => Number.isInteger(hue) && hue >= 0 && hue < 360))
})

test('what became of something that took long names the session or computer, and says whether nobody knows', () => {
  const job = (work: object, about: object) => ({ id: 'j', about: 'x', startedAt: 1, endedAt: 2, state: 'done' as const, work, ...about }) as never
  const share = { kind: 'share', title: '写支付', hostId: 'h', sessionId: 's', access: { visibility: 'team', role: 'view', grants: [] } }
  const say = { kind: 'say', title: '修登录', id: 's1', text: '在吗', messageId: 'm' }
  assert.deepEqual(wordsOf(job(share, { result: { id: 's', removed: 0, changed: 0 } })), { tone: 'ok', text: '已共享「写支付」。' })
  assert.deepEqual(wordsOf(job(share, { result: { id: null, removed: 0, changed: 0 } }))?.tone, 'warn')
  assert.match(wordsOf(job(share, { result: { id: null, removed: 0, changed: 0 } }))!.text, /^「写支付」还没有共享：.*\.env 已经读不到.*再点一次“共享”。$/)
  assert.deepEqual(wordsOf(job(share, { state: 'failed', failure: fail('unsure', '和服务器的连接断了，不确定有没有共享成功。连上后在“我的”里看一下，没有共享的话再试一次') })), { tone: 'warn', text: '「写支付」和服务器的连接断了，不确定有没有共享成功。连上后在“我的”里看一下，没有共享的话再试一次' })
  const takeOver = { kind: 'takeOver', title: '修登录', id: 's1', workspaceId: 'w' }
  const taken = job(takeOver, { result: { warnings: ['这个工作区在分支 fix，会话原来在 main'] } })
  assert.deepEqual(wordsOf(taken), { tone: 'warn', text: '「修登录」已经复制到你选的工作区，在那里用 Claude 打开了。这个工作区在分支 fix，会话原来在 main。' })
  assert.equal(wordsOf(taken, [{ id: 'w', name: 'fix', project: 'web', branch: 'fix', computer: '笔记本', ready: true }])?.text, '「修登录」已经复制到 web / fix，在那里用 Claude 打开了。这个工作区在分支 fix，会话原来在 main。', 'by its name where the workspaces were read')
  const handedOff = (began: string) => ({ warnings: [], handedOff: { agent: { kind: 'codex', name: 'Codex' }, began, prompt: 'Continue' } })
  const [going, unsure, not] = [job(takeOver, { result: handedOff('yes') }), job(takeOver, { result: handedOff('unsure') }), job(takeOver, { state: 'failed', result: handedOff('no'), failure: fail('failed', 'Orca 没能启动 Codex') })].map((one) => wordsOf(one))
  assert.deepEqual([going?.tone, going?.prompt, unsure?.tone, unsure?.prompt], ['ok', undefined, 'warn', 'Continue'], 'an agent that may not have its prompt can be given it by hand')
  assert.deepEqual(not, { tone: 'danger', text: '「修登录」Orca 没能启动 Codex', prompt: 'Continue' })
  assert.equal(wordsOf(job(say, { result: { outcome: 'sent', why: '' } })), null, 'the conversation shows it')
  assert.deepEqual(wordsOf(job(say, { result: { outcome: 'repeated', why: '' } })), { tone: 'ok', text: '发到「修登录」的那句话之前已经送到了，没有再送一遍。' })
  assert.deepEqual(wordsOf(job(say, { state: 'failed', failure: fail('unsure', '那台电脑没有及时回应，不确定送到没有') })), { tone: 'warn', text: '不确定发到「修登录」的那句话送到没有：那台电脑没有及时回应，不确定送到没有。先看一眼对话，再决定要不要重发' })
  assert.deepEqual(wordsOf(job(say, { state: 'failed', failure: fail('refused', '主人已经改成只能看，这条没有送进去') })), { tone: 'danger', text: '发到「修登录」的那句话没发出去：主人已经改成只能看，这条没有送进去' })
})

test('everyone who watches the store hears of each change, until they stop', () => {
  const store = createStore(initialState(0))
  let heard = 0
  const stop = store.watch(() => { heard++ })
  store.set({ tab: 'mine' })
  store.set(({ limit }) => ({ limit: limit + 40 }))
  stop()
  store.set({ tab: 'team' })
  assert.deepEqual([heard, store.get().tab, store.get().limit], [2, 'team', 80])
})

test('what the parts of the panel do is put together under names that are each used once: a name that two parts use is an error, not the later one’s', () => {
  assert.deepEqual(asOne({ open: 1 }, { close: 2 }, { send: 3 }), { open: 1, close: 2, send: 3 })
  assert.throws(() => asOne({ open: 1, showOlder: 2 }, { close: 3, showOlder: 4 }, { send: 5 }), /the same name: showOlder$/)
  assert.throws(() => asOne({ open: 1 }, { close: 2 }, { open: 3 }), /the same name: open$/)
})
