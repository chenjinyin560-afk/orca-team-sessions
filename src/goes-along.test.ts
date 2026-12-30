/** What hangs on a session by the name that it has here goes along when its chat is rewound. The team server and Orca's storage are stand-ins. */
import { assert, test } from 'orca/testing'
import { GoesAlong } from './goes-along'

const PLACES = 'feishu.project.places'

/** `refuses`: with which status the team server says no. */
function begin(refuses?: number) {
  const kept = new Map<string, unknown>([[PLACES, { s1: { agent: 'claude', sessionId: 'a' }, s2: { agent: 'claude', sessionId: 'other' } }]])
  const [asked, told, logs]: [unknown[], unknown[], string[]] = [[], [], []]
  const orca = { storage: { get: async (key: string) => kept.get(key), set: async (key: string, value: unknown) => void kept.set(key, value) }, log: (line: string) => void logs.push(line) }
  const callUntilReached = async (method: string, where: string, body: unknown) => {
    asked.push([method, where, body])
    if (refuses) throw Object.assign(new Error('不行'), { status: refuses })
  }
  const team = { hostId: 'h1', link: { callUntilReached }, tell: (change: unknown) => void told.push(change) }
  return { along: new GoesAlong({ orca, team } as unknown as ConstructorParameters<typeof GoesAlong>[0]), kept, asked, told, logs }
}
const { signal } = new AbortController()

test('a chat that is rewound twice in a row: its iteration and the places where it answers go along to the last one, and the panels hear of the first', async () => {
  const { along, kept, asked, told, logs } = begin()
  await Promise.all([along.rewound('a', 'b', signal), along.rewound('b', 'c', signal)])
  assert.deepEqual(kept.get(PLACES), { s1: { agent: 'claude', sessionId: 'c' }, s2: { agent: 'claude', sessionId: 'other' } })
  assert.deepEqual(asked, [['a', 'b'], ['b', 'c']].map(([before, now]) => ['POST', '/api/feishu/bot/here/goes-on', { host: 'h1', before, now }]))
  assert.deepEqual([told, logs], [Array(2).fill({ what: 'page', page: 'feishu.project', about: 'following' }), []])
})

test('one on which nothing hangs is nobody’s news; a team server from before is no trouble, and any other no is in the log', async () => {
  const before = begin(404)
  await before.along.rewound('x', 'y', signal)
  assert.deepEqual([before.told, before.logs], [[], []])
  const { along, kept, logs } = begin(403)
  await along.rewound('a', 'b', signal)
  assert.deepEqual([(kept.get(PLACES) as { s1: { sessionId: string } }).s1.sessionId, logs.length], ['b', 1])
  await along.rewound('b', 'c', signal)
  assert.equal(logs.length, 2, 'and the next one is told all the same')
})
