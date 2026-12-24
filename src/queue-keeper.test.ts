/** What is told of a queue that Orca has, and what is done with it: against a stand-in for Orca's runtime, see `queue-testing.ts`. */
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, assert, test } from 'orca/testing'
import { ServerError } from '../host/link.mjs'
import { markOfWords } from './orca-changes'
import { OrcaQueue } from './orca-queue'
import { QueueKeeper, type Asked, type Reach, type Telling } from './queue-keeper'
import { standInQueue } from './queue-testing'

const WHICH = { hostId: 'here', sessionId: 'claude-1', sharedId: 's1' }
/** A keeper goes on looking for as long as something waits: none may outlive its test. */
const keepers: QueueKeeper[] = []
afterEach(() => {
  for (const keeper of keepers.splice(0)) keeper.stop()
})

function play({ chatId = 'chat-1' as string | null, state = 'working', knowsRules = true, serverIsAway = false, isOutside = false } = {}) {
  const chat = standInQueue()
  const has = { chatId, asked: 0 }
  const told: Telling[] = []
  const logged: string[] = []
  const server = { isAway: serverIsAway, refuses: false }
  const link = {
    async call(method: string, path: string, body: Telling) {
      if (server.isAway) throw new Error('连不上服务器')
      if (server.refuses) throw new ServerError(404, 'not_found', '没有找到')
      if (path === '/api/users') return [{ id: 'li', name: '小李' }, { id: 'wang', name: '小王' }]
      assert.deepEqual([method, path], ['PUT', '/api/sessions/s1/queue'])
      told.push(body)
      return {}
    }
  }
  const cleaned = (_host: string, _session: string, words: string) => (knowsRules ? words.replaceAll('geheim', '[REDACTED:env:KEY]') : null)
  const keeper = new QueueKeeper({
    team: { link, cleaned, status: { me: { id: 'li', name: '小李', isAdmin: false } } } as unknown as ConstructorParameters<typeof QueueKeeper>[0]['team'],
    reach: { reached: async () => new Set(['here']), ask: async () => ({ state }) } as Reach,
    chats: { which: async () => (has.asked++, has.chatId ? { id: has.chatId, workspaceId: null, title: null } : null) }, queue: new OrcaQueue(chat.ask), isOutside: async () => isOutside, log: (line) => logged.push(line)
  })
  keepers.push(keeper)
  const act = (what: Omit<Asked, keyof typeof WHICH>) => keeper.act({ ...WHICH, ...what })
  return { chat, has, told, logged, keeper, server, act, follow: (lasts = 60_000) => keeper.follow({ ...WHICH, lasts }) }
}
const words = (queue?: Telling) => queue?.cards.map(({ by, text }) => `${by ?? ''}：${text}`)

test('Orca’s own mark of what a message says is made here the same, as it was on the real one', () => {
  assert.equal(markOfWords('1d43c02a-4cf2-42b7-8cd0-a4f1e0fb3462', { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '【小王】第一条，先跑测试' }] }), '9fad116127b40111d397dc3dc482316c4ab203940ddf5b14509e67819dbf4ee6')
})

test('what waits is told in its order, with who wrote it, when, and what holds it', async () => {
  const { chat, follow } = play()
  chat.put('【小王】一\n两行 🚀')
  chat.put('主人打的')
  chat.put('来信', { from: { agent: 'x' } })
  chat.put('自动的', { origin: 'automation-run' })
  chat.cards[1]!.paused = true
  const following = await follow()
  assert.equal(following.kind, 'chat')
  const { cards, paused } = (following as { queue: Telling }).queue
  assert.deepEqual(cards.map(({ by, from, text, stuck }) => [by, from, text, stuck]), [['小王', 'person', '一\n两行 🚀', undefined], [null, 'person', '主人打的', 'failed'], [null, 'agent', '来信', undefined]], 'what Orca keeps out of sight itself is not told either')
  assert.deepEqual([paused, cards[0]!.at], [null, 1_798_000_000_001])
})

test('every change is told by itself within a second or so; what became of a message that is gone, too; nothing is told twice', async () => {
  const { chat, told, follow } = play()
  chat.put('【小王】一')
  const second = chat.put('【小王】二')
  await follow()
  await sleep(1_300)
  assert.equal(told.length, 0, 'nothing changed')
  chat.turnEnds()
  await sleep(1_300)
  assert.deepEqual([words(told[0]), told[0]?.gone.map(({ fate }) => fate)], [['小王：二'], ['in']])
  chat.cards = []
  chat.fates.set(second, 'withdrawn')
  await sleep(1_300)
  assert.deepEqual([told.length, told[1]?.gone], [2, [{ id: second, fate: 'withdrawn' }]])
})

test('nobody looks any more: it goes on only as long as a colleague’s message waits', async () => {
  const { chat, follow } = play()
  chat.put('主人自己的')
  await follow(100)
  await sleep(1_200)
  const reads = () => chat.asked.filter((method) => method === 'agentSession.history').length
  const before = reads()
  await sleep(1_300)
  assert.equal(reads(), before, 'it is over')
  chat.put('【小王】还在等')
  await follow(100)
  await sleep(2_400)
  assert.ok(reads() >= before + 3, 'its author wants to know what becomes of it')
})

test('after /clear the chat goes on with another session, which nobody shared: nothing more is told of it, and what a colleague wrote for the one before does not go into it', async () => {
  const { chat, has, told, follow } = play()
  const one = chat.put('【小王】还在等')
  const two = chat.put('主人打的')
  chat.paused = 'stopped'
  await follow()
  has.chatId = null
  chat.paused = null // Orca holds what waits after /clear, and says nothing of that
  chat.put('别人不该看到的')
  await sleep(2_400)
  assert.deepEqual(told.map(({ cards, gone, cleared }) => [cards, gone, cleared]), [[[], [{ id: one, fate: 'withdrawn', why: 'cleared' }, { id: two, fate: 'missing' }], true]])
  assert.deepEqual([chat.cards.map(({ body }) => body.blocks[0]!.text), chat.went], [['主人打的', '别人不该看到的'], []], 'what its owner wrote there stays theirs')
  assert.equal((await follow()).kind, 'terminal', 'it is looked for anew')
})

test('what the server did not hear of is told once it is there again', async () => {
  const { chat, told, logged, server, follow } = play()
  await follow()
  await sleep(0)
  server.isAway = true
  chat.put('一')
  await sleep(1_300)
  assert.deepEqual([told.length, logged.length], [0, 1])
  server.isAway = false
  await sleep(5_300)
  assert.deepEqual(words(told[0]), ['：一'])
})

test('a server that began anew is told all of it, though nothing changed; one that refuses it is not told again', async () => {
  const { chat, told, keeper, server, follow } = play()
  chat.put('【小王】一')
  await follow()
  keeper.tellAgain()
  await sleep(1_300)
  assert.deepEqual([told.length, words(told[0])], [1, ['小王：一']])
  server.refuses = true
  chat.put('【小王】二')
  await sleep(1_300)
  const reads = chat.asked.length
  await sleep(5_300)
  assert.equal(chat.asked.length, reads)
})

test('sending now, moving, taking out, going on: Orca does it, and the answer says what the queue is then', async () => {
  const { chat, act, follow } = play()
  const [one, two, three] = [chat.put('【小王】一'), chat.put('【小李】二'), chat.put('三')]
  await follow()
  assert.deepEqual(words((await act({ act: 'move', id: three, first: true })).queue), ['：三', '小王：一', '小李：二'])
  assert.deepEqual(words((await act({ act: 'move', id: three, after: one })).queue), ['小王：一', '：三', '小李：二'])
  assert.deepEqual([(await act({ act: 'now', id: two })).done, chat.went], ['in', ['【小李】二']])
  assert.equal((await act({ act: 'delete', id: three })).done, 'deleted')
  chat.paused = 'stopped'
  assert.deepEqual([(await act({ act: 'resume' })).queue?.paused, words((await act({ act: 'fates', ids: [] })).queue)], [null, undefined])
  assert.deepEqual((await act({ act: 'fates', ids: [one, two, three, 'x'] })).fates, { [one]: 'waits', [two]: 'in', [three]: 'withdrawn', x: 'missing' })
  assert.deepEqual(chat.cards.map(({ body }) => body.blocks[0]!.text), ['【小王】一'], 'and asking for that changes nothing')
})

test('an agent that takes nothing just now is not stopped: the message stands first', async () => {
  const { chat, act, follow } = play()
  chat.put('一')
  const two = chat.put('【小王】二')
  await follow()
  chat.takesNothing = true
  const { done, queue } = await act({ act: 'now', id: two })
  assert.deepEqual([done, words(queue)], ['next', ['小王：二', '：一']])
})

test('what cannot be done is an answer that says why: gone, taken out, waiting for the owner, moved beside one that is not there', async () => {
  const { chat, act, follow } = play()
  const [one, two] = [chat.put('【小王】一'), chat.put('【小王】二')]
  await follow()
  chat.asks = true
  assert.equal((await act({ act: 'now', id: one })).refused, 'waiting')
  chat.asks = false
  chat.turnEnds()
  for (const what of ['now', 'move', 'delete', 'hold']) assert.equal((await act({ act: what, id: one, editId: 'e' })).refused, 'gone', what)
  assert.equal((await act({ act: 'move', id: two, before: one })).refused, 'stale')
  await act({ act: 'delete', id: two })
  assert.equal((await act({ act: 'delete', id: two })).refused, 'removed')
  assert.deepEqual(chat.went, ['【小王】一'])
})

test('a session that its owner has open outside Orca meanwhile: nothing goes into its chat, where a second agent would write into it; the rest can be done', async () => {
  const { chat, act, follow } = play({ isOutside: true })
  const [one, two] = [chat.put('【小王】一'), chat.put('【小王】二')]
  chat.paused = 'stopped'
  await follow()
  const said = [await act({ act: 'now', id: one }), await act({ act: 'resume' })]
  assert.deepEqual([said.map(({ refused }) => refused), chat.went, chat.paused], [['outside', 'outside'], [], 'stopped'])
  assert.deepEqual(words((await act({ act: 'move', id: two, first: true })).queue), ['小王：二', '小王：一'])
  assert.equal((await act({ act: 'delete', id: one })).done, 'deleted')
})

test('an answer that is lost on the way: it is asked for once more, and nothing is done twice', async () => {
  const { chat, act, follow } = play()
  const [one, two, three] = [chat.put('一'), chat.put('二'), chat.put('三')]
  await follow()
  chat.loses = 1
  assert.equal((await act({ act: 'move', id: three, before: two })).done, 'moved')
  assert.deepEqual(chat.cards.map(({ messageId }) => messageId), [one, three, two])
  chat.loses = 1
  assert.equal((await act({ act: 'now', id: one })).done, 'in')
  assert.deepEqual(chat.went, ['一'])
})

test('changing a message: it does not go in meanwhile; its author’s name stays in front of it, unless somebody else changed it', async () => {
  const { chat, act, follow } = play()
  const id = chat.put('【小王】跑测试')
  await follow()
  const held = await act({ act: 'hold', id, editId: 'e1' })
  assert.deepEqual([held.done, held.text], ['held', '跑测试'])
  chat.turnEnds()
  assert.equal(chat.cards.length, 1, 'Orca waits for whoever is at it')
  assert.equal((await act({ act: 'renew', id, editId: 'e1' })).done, 'held')
  chat.held.clear() // two minutes without a word
  assert.deepEqual([(await act({ act: 'renew', id, editId: 'e1' })).seen, chat.held.size], [held.seen, 1], 'it is held anew, and whoever types learns whether it still says the same')
  await act({ act: 'edit', id, editId: 'e1', seen: held.seen, text: '先跑登录的\n再跑别的', keepsName: true })
  assert.deepEqual([chat.cards[0]!.body.blocks[0]!.text, chat.held.size], ['【小王】先跑登录的\n再跑别的', 0])
  assert.equal((await act({ act: 'edit', id, editId: 'e2', seen: held.seen, text: '照旧的改', keepsName: true })).refused, 'changed')
  const again = await act({ act: 'hold', id, editId: 'e3' })
  await act({ act: 'edit', id, editId: 'e3', seen: again.seen, text: '先别跑', keepsName: false })
  assert.equal(chat.cards[0]!.body.blocks[0]!.text, '先别跑')
})

test('passwords do not leave this computer; words that nobody here can clean are not told, also not of a message that begins with a colleague’s name', async () => {
  const { chat, follow } = play()
  chat.put('【小王】用 geheim 登录')
  const { cards } = (await follow() as { queue: Telling }).queue
  assert.deepEqual([cards[0]!.text, cards[0]!.cleaned], ['用 [REDACTED:env:KEY] 登录', true])
  const remote = play({ knowsRules: false })
  remote.chat.put('【小王】随便说说')
  remote.chat.put('主人写了 geheim')
  remote.chat.put('【重要】geheim 不要外传')
  const told = (await remote.follow() as { queue: Telling }).queue
  assert.deepEqual(told.cards.map(({ by, text }) => [by, text]), [['小王', null], [null, null], [null, null]], 'what came through the team, the server knows by itself')
  assert.ok(!JSON.stringify(told).includes('geheim'))
})

test('a session that is in no chat is one in a terminal, or closed; one on another computer is not this Orca’s to tell of; an Orca without queues tells nothing', async () => {
  assert.deepEqual(await play({ chatId: null }).follow(), { kind: 'terminal' })
  assert.deepEqual(await play({ chatId: null, state: 'closed' }).follow(), { kind: 'none' })
  const { keeper } = play()
  await assert.rejects(keeper.follow({ ...WHICH, hostId: 'elsewhere', lasts: 1 }), (error) => (error as { code?: string }).code === 'not_here')
  const old = play()
  old.chat.capabilities = ['agent-session.structured.v1']
  assert.deepEqual(await old.follow(), { kind: 'none' })
})
