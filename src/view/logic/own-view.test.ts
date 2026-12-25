/** 我的 by the place in which each session works: which places there are, how they are told apart, and how many of their rows are in sight. */
import { assert, test } from 'orca/testing'
import type { ListedSession, Space } from '../../protocol'
import { initialState, type State } from '../store'
import { ann, CODEX, NOON, own, thisComputer } from '../test/kit'
import { FIRST_VIEW, foundOwn, placesOf, rowsOf, toggled, withMore, withTopOpen } from './own-view'
import { fromOwn } from './records'

const read = <T>(value: T) => ({ value, reading: false, failure: null })
const at = (folder: string, name = folder.split(/[\\/]/).at(-1)!): { space: Space } => ({ space: { name, folder } })
const [office, box] = [{ place: 'other:h2', hostId: 'h2', name: '办公室台式机', online: true }, { place: 'ssh:box', hostId: 'h3', name: '开发机', online: true }]
/** What is known of these sessions, each of which is a minute older than the one before; one of another computer is in that one's list. */
function known(sessions: Partial<ListedSession>[], words = ''): State {
  const recs = sessions.map((about, nth) => fromOwn(own({ id: `s${nth}`, updatedAt: NOON - nth * 60_000, ...about }), ann))
  const on = (hostId: string) => read({ keys: recs.filter(({ own }) => (own?.hostId ?? 'h1') === hostId).map(({ key }) => key), agents: ['claude'], others: {}, orca: { kind: 'listed' as const, more: false } })
  return { ...initialState(NOON), records: Object.fromEntries(recs.map((rec) => [rec.key, rec])), computers: read([thisComputer, office, box]), mine: { local: on('h1'), 'other:h2': on('h2'), 'ssh:box': on('h3') }, ownView: { ...FIRST_VIEW, words } }
}
const places = (state: State) => placesOf(foundOwn(state), state).map(({ name, note, keys }) => [name, note, keys.map((key) => key.replace('ann/', '')).join()])

test('sessions stand together by the place in which they work, whichever agent they are of; the place with the newest one first, and in it the newest first', () => {
  assert.deepEqual(places(known([at('/home/li/web'), at('/home/li/orca'), { id: 'codex:c', agent: CODEX, ...at('/home/li/web') }, at('/home/li/orca')])), [['web', '', 's0,codex:c'], ['orca', '', 's1,s3']])
})

test('two places of one name are told apart by the folder around them, as far as that needs; all of its name is there for who points at it', () => {
  const state = known([at('/home/li/acme/web'), at('/home/li/demo/web'), at('/home/li/orca')])
  assert.deepEqual(places(state).map(([name, note]) => [name, note]), [['web', 'acme'], ['web', 'demo'], ['orca', '']])
  assert.deepEqual(placesOf(foundOwn(state), state).map(({ whole }) => whole), ['/home/li/acme/web', '/home/li/demo/web', '/home/li/orca'])
  assert.deepEqual(places(known([at('/a/shop/web'), at('/b/shop/web')])).map(([, note]) => note), ['a/shop', 'b/shop'], 'where the folders around them have one name, too')
  assert.deepEqual(places(known([at('C:\\work\\acme\\web'), at('C:\\work\\demo\\web')])).map(([, note]) => note), ['acme', 'demo'], 'on Windows as well')
  assert.deepEqual(places(known([at('/web'), at('/home/web')])).map(([, note]) => note), ['', 'home'], 'one has nothing around it')
})

test('6 号: the first workspace of every project is called main, so a place goes by its project, with the workspace beside it, both as Orca’s own sidebar has them', () => {
  const of = (project: string, name: string, folder: string): { space: Space } => ({ space: { name, project, folder } })
  const state = known([of('pay', 'main', '/home/li/work/pay'), of('web', 'main', '/home/li/work/web'), of('order', 'main', '/home/li/work/order'), of('web', 'fix-login', '/home/li/work/web/.worktrees/fix-login'), of('notes', 'notes', '/home/li/notes')])
  assert.deepEqual(places(state).map(([title, note]) => [title, note]), [['pay', 'main'], ['web', 'main'], ['order', 'main'], ['web', 'fix-login'], ['notes', '']], 'no two alike, and a folder that is a project by itself is not said twice')
  assert.deepEqual(places(known([of('web', 'main', '/home/li/a/web'), of('web', 'main', '/home/li/b/web')])).map(([title, note]) => [title, note]), [['web', 'main · a'], ['web', 'main · b']], 'two clones of one project are told apart by their folders')
  assert.deepEqual(places(known([of('web', 'main', '/home/li/web'), of('pay', 'main', '/home/li/pay')], 'pay')).map(([title]) => title), ['pay'], 'the project is found by its name')
})

test('of another computer its name stands beside the place; the same folder on two computers is two places', () => {
  const state = known([at('/srv/web'), { hostId: 'h2', ...at('/srv/web') }, { hostId: 'h3', ...at('/srv/api') }])
  assert.deepEqual(places(state), [['web', '', 's0'], ['web', '办公室台式机', 's1'], ['api', '开发机', 's2']])
  assert.equal(placesOf(foundOwn(state), state)[1]!.whole, '/srv/web（在办公室台式机）')
})

test('what nobody says a folder of stands together at the end, however new it is', () => {
  assert.deepEqual(places(known([{ space: undefined }, at('/home/li/web'), { space: undefined }])), [['web', '', 's1'], ['不知道哪个文件夹', '', 's0,s2']])
})

test('what ran by itself is in no place, and is found by its words; words are looked for in the title, the place and its folders, the project, the branch and the agent, each of them', () => {
  const sessions = [{ title: '修登录', branch: 'fix/login', ...at('/home/li/acme/web') }, { title: 'Look around', byBot: true as const, ...at('/home/li/acme/web') }, { id: 'codex:p', agent: CODEX, title: '看日志', byProgram: true as const, project: 'shop', ...at('/srv/shop') }]
  assert.deepEqual(places(known(sessions)), [['web', '', 's0']])
  for (const [words, found] of [['登录', ['s0']], ['look', ['s1']], ['acme', ['s0,s1']], ['codex 日志', ['codex:p']], ['FIX web', ['s0']], ['登录 日志', []]] as const) {
    assert.deepEqual(places(known(sessions, words)).map(([, , keys]) => keys), found, words)
  }
})

test('the place on top comes to be open, and stays so once another one is on top; one that its owner has folded stays folded, until they open it', () => {
  const [web, api] = [{ id: 'local /web' }, { id: 'other:h2 /api' }]
  const first = withTopOpen(FIRST_VIEW, [web, api])
  assert.deepEqual(first.open, [web.id])
  const both = withTopOpen(first, [api, web])
  assert.deepEqual(both.open, [web.id, api.id])
  const folded = toggled(both, api.id)
  assert.deepEqual([withTopOpen(folded, [api, web]), folded.open], [folded, [web.id]])
  assert.deepEqual(toggled(folded, api.id), both)
  const searching = { ...first, words: '登录' }
  assert.deepEqual([withTopOpen(searching, [api]), withTopOpen(FIRST_VIEW, [])], [searching, FIRST_VIEW], 'what is found is all in sight, and says nothing of what is on top')
})

test('of a place that is open five rows are in sight, and with each press fifty more; none of one that is closed; while words are searched for nothing is closed', () => {
  const place = { id: 'local /web', keys: Array.from({ length: 70 }, (_, nth) => `k${nth}`) }
  const look = (state: Pick<State, 'ownView' | 'own'>, of = place) => {
    const { isFolded, keys, left } = rowsOf(of, state)
    return [isFolded, keys.length, left]
  }
  const { own } = initialState(NOON)
  const open = { ...FIRST_VIEW, open: [place.id] }
  assert.deepEqual(look({ ownView: FIRST_VIEW, own }), [true, 0, 0])
  assert.deepEqual(look({ ownView: open, own }), [false, 5, 50])
  const more = withMore({}, place.id)
  assert.deepEqual([look({ ownView: open, own: { ...own, rows: more } }), look({ ownView: open, own: { ...own, rows: withMore(more, place.id) } })], [[false, 55, 15], [false, 70, 0]])
  assert.deepEqual(look({ ownView: open, own }, { ...place, keys: place.keys.slice(0, 17) }), [false, 5, 12], '再看 12 个')
  assert.deepEqual(look({ ownView: { ...FIRST_VIEW, words: '登录' }, own }), [false, 50, 20])
})
