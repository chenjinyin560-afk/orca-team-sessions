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
  const has = { chatId, asked: 0, isUnclear: false }
  const told: Telling[] = []
  const logged: string[] = []
  /** `brought`: what it knows to have brought there. `asks`: for each question about that, which messages were held right then. `until`: it does not answer that before. */
  const server = { isAway: serverIsAway, refuses: false, brought: [] as string[], asks: [] as string[][], until: Promise.resolve() }
  const link = {
    async call(method: string, path: string, body: Telling & { ids: string[] }) {
      if (path === '/api/sessions/s1/queue/brought') server.asks.push([...chat.held.keys()])
      if (server.isAway) throw new Error('连不上服务器')
      if (server.refuses) throw new ServerError(404, 'not_found', '没有找到')
      if (path === '/api/users') return [{ id: 'li', name: '小李' }, { id: 'wang', name: '小王' }]
      if (path === '/api/sessions/s1/queue/brought') return server.until.then(() => ({ ids: body.ids.filter((id) => server.brought.includes(id)) }))
      assert.deepEqual([method, path], ['PUT', '/api/sessions/s1/queue'])
      told.push(body)
      return {}
    }
  }
  const wordsForOthers = (_host: string, _session: string, words: string) => (knowsRules ? words.replaceAll('/home/li/', '~/') : null)
  const keeper = new QueueKeeper({
    team: { link, wordsForOthers, status: { me: { id: 'li', name: '小李', isAdmin: false } } } as unknown as ConstructorParameters<typeof QueueKeeper>[0]['team'],
    reach: { reached: async () => new Set(['here']), ask: async () => ({ state }) } as Reach,
    chats: {
      which: async () => {
        has.asked++
        if (has.isUnclear) throw new Error('Orca 没有回答')
        return has.chatId ? { id: has.chatId, workspaceId: null, title: null } : null
      }
    }, queue: new OrcaQueue(chat.ask), isOutside: async () => isOutside, log: (line) => logged.push(line)
  })
  keepers.push(keeper)
  const act = (what: Omit<Asked, keyof typeof WHICH>, claim?: Parameters<QueueKeeper['act']>[1]) => keeper.act({ ...WHICH, ...what }, claim)
  return { chat, has, told, logged, keeper, server, act, follow: (lasts = 60_000) => keeper.follow({ ...WHICH, lasts }) }
}
const fatesIn = (gone: Telling['gone'] = []) => Object.fromEntries(gone.map(({ id, fate, why }) => [id, why ? `${fate} ${why}` : fate]))
const textsIn = ({ chat }: { chat: ReturnType<typeof standInQueue> }) => chat.cards.map(({ body }) => body.blocks[0]!.text)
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

test('of one that came back, as its agent could not be started, it is told why; so are those that an older version left there', async () => {
  const { chat, follow } = play()
  chat.put('【小王】还在吗')
  Object.assign(chat.cards[0]!, { state: 'returned', returnedReason: 'The folder this chat ran in no longer exists.', returnedRejection: { kind: 'launchFolderMissing' } })
  const { queue } = await follow() as { queue: Telling }
  assert.deepEqual(queue.cards.map(({ by, stuck, whyStuck }) => [by, stuck, whyStuck]), [['小王', 'returned', 'launchFolderMissing']])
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
  assert.deepEqual(told.map(({ cards, gone, cleared }) => [cards, fatesIn(gone), cleared]), [[[], { [one]: 'withdrawn cleared', [two]: 'missing' }, true]])
  assert.deepEqual([chat.cards.map(({ body }) => body.blocks[0]!.text), chat.went], [['主人打的', '别人不该看到的'], []], 'what its owner wrote there stays theirs')
  assert.equal((await follow()).kind, 'terminal', 'it is looked for anew')
})

// Against: a chat that is rewound has another session of its agent's from then on, as after /clear, and what colleagues wrote would be taken out of it.
test('the chat is rewound: Orca says of the session from before that this chat has it still, so what waits stays, and goes on being told once the server calls the session otherwise', async () => {
  const played = play()
  const { chat, told, keeper, follow } = played
  chat.put('【小王】还在等')
  chat.paused = 'stopped'
  chat.has = 'claude-1'
  await follow()
  chat.has = 'claude-2'
  await sleep(1_300)
  assert.deepEqual([textsIn(played), told], [['【小王】还在等'], []])
  const after = await keeper.follow({ ...WHICH, sessionId: 'claude-2', lasts: 60_000 })
  assert.deepEqual([after.kind, after.kind === 'chat' && words(after.queue), after.kind === 'chat' && after.queue.cleared], ['chat', ['小王：还在等'], undefined])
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

test('86 号：what others had waiting with somebody who was removed is taken out; where Orca cannot say it now, it is not said to be out', async () => {
  const { chat, has, keeper } = play()
  const [one, two] = [chat.put('【小王】一'), chat.put('二')]
  const left = (id: string) => ({ id, hostId: 'here', sessionId: 'claude-1' })
  has.isUnclear = true
  assert.equal(await keeper.takeOutLeft([left(one)]), false)
  has.isUnclear = false
  chat.fails.add('agentSession.queuedMessageDelete')
  assert.equal(await keeper.takeOutLeft([left(one)]), false)
  chat.fails.clear()
  assert.equal(await keeper.takeOutLeft([left(one), left('went in before')]), true)
  assert.deepEqual([chat.cards.map(({ messageId }) => messageId), chat.went], [[two], []])
  has.chatId = null
  assert.equal(await keeper.takeOutLeft([left(two)]), true, 'none of the chats here has that session')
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

test('a folder of this computer is called as in the conversation; words of which nobody here knows that are not told, also not of a message that begins with a colleague’s name', async () => {
  const { chat, follow } = play()
  chat.put('【小王】用 /home/li/ 登录')
  const { cards } = (await follow() as { queue: Telling }).queue
  assert.deepEqual([cards[0]!.text, cards[0]!.cleaned], ['用 ~/ 登录', true])
  const remote = play({ knowsRules: false })
  remote.chat.put('【小王】随便说说')
  remote.chat.put('主人写了 /home/li/')
  remote.chat.put('【重要】/home/li/ 不要外传')
  const told = (await remote.follow() as { queue: Telling }).queue
  assert.deepEqual(told.cards.map(({ by, text }) => [by, text]), [['小王', null], [null, null], [null, null]], 'what came through the team, the server knows by itself')
  assert.ok(!JSON.stringify(told).includes('/home/li/'))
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

/** The names in brackets are those of the last review of the gaps on real computers. */
const taken = (id: string) => [{ id, fate: 'withdrawn', why: 'cleared' }]

test('why a message was taken out after /clear is told until the server has heard it, also when the answer to its own question was lost (M3-4)', async () => {
  const { chat, has, told, server, follow } = play()
  const one = chat.put('【小王】还在等')
  await follow()
  has.chatId = null
  server.isAway = true
  const first = await follow() as { kind: string; queue: Telling }
  assert.deepEqual([first.kind, first.queue.gone, first.queue.cleared, chat.cards.length], ['chat', taken(one), true, 0])
  await sleep(1_300)
  assert.equal(told.length, 0)
  assert.deepEqual((await follow() as { queue: Telling }).queue.gone, taken(one), 'asked again, it says the same: the message cannot be taken out twice')
  server.isAway = false
  await sleep(5_300)
  assert.deepEqual(told.map(({ gone, cleared }) => [gone, cleared]), [[taken(one), true]])
  assert.equal((await follow()).kind, 'terminal', 'once the server has it, that is over')
})

test('two who look at the moment of /clear take a message out once, and both know why (M3-4)', async () => {
  const { chat, has, follow } = play()
  const one = chat.put('【小王】还在等')
  await follow()
  has.chatId = null
  const both = await Promise.all([follow(), follow()]) as { queue: Telling }[]
  assert.deepEqual(both.map(({ queue }) => queue.gone), [taken(one), taken(one)])
  assert.equal(chat.asked.filter((method) => method === 'agentSession.queuedMessageDelete').length, 1)
})

test('what became of messages: an Orca whose chats do not have the session says that, so that the next one is asked; it is not the same as one that cannot reach the computer (V6)', async () => {
  const codeOf = (work: Promise<unknown>) => work.then(() => 'answered', (error: { code?: string }) => error.code)
  const { act, keeper } = play({ chatId: null })
  assert.equal(await codeOf(act({ act: 'fates', ids: ['a'] })), 'no_chat')
  assert.equal(await codeOf(keeper.act({ ...WHICH, hostId: 'elsewhere', act: 'fates', ids: ['a'] })), 'not_here')
  assert.deepEqual(await act({ act: 'delete', id: 'a' }), { refused: 'elsewhere' }, 'what changes something is not tried in another Orca')
})

// Guards 71869971: what was brought there since it was told of last goes into the new session as soon as its owner writes there. The server can take
// long to say whose it is, so all that may be the team's is held first, each message by a name of its own, as in Orca one name holds one.
test('after /clear, whatever may be a colleague’s is held before the server is asked whose it is; with its answer the team’s goes, and the rest is free', async () => {
  const played = play()
  const { chat, has, told, server, follow } = played
  const one = chat.put('【小王】一')
  await follow()
  has.chatId = null
  const [two, three, own] = [chat.put('【小王】二'), chat.put('【小李】三'), chat.put('【重要】主人在新会话里打的')]
  server.brought = [two, three]
  let answer!: () => void
  server.until = new Promise((resolve) => { answer = resolve })
  await sleep(1_300)
  assert.deepEqual(server.asks, [[two, three, own]], 'all three were held when it was asked')
  chat.turnEnds()
  assert.deepEqual([chat.went, told], [[], []], 'its owner writes in the new session, and none of them goes in')
  answer()
  await sleep(100)
  assert.deepEqual([textsIn(played), chat.held.size], [['【重要】主人在新会话里打的'], 0])
  assert.deepEqual(told.map(({ gone, cleared }) => [fatesIn(gone), cleared]), [[{ [one]: 'withdrawn cleared', [two]: 'withdrawn cleared', [three]: 'withdrawn cleared' }, true]])
  chat.turnEnds()
  assert.deepEqual(chat.went, ['【重要】主人在新会话里打的'])
})

// Guards 71869971: Orca lets go of a message after two minutes, and does not hold it longer for being asked the same again. So each try holds it anew.
test('as long as the server cannot be asked, what may be a colleague’s stays held, and what its owner typed is not', async () => {
  const played = play()
  const { chat, has, told, server, follow } = played
  await follow()
  has.chatId = null
  server.isAway = true
  chat.put('主人在新会话里打的')
  const theirs = chat.put('【小王】二')
  server.brought = [theirs]
  await sleep(1_300)
  chat.turnEnds()
  chat.turnEnds()
  assert.deepEqual([chat.went, [...chat.held.keys()]], [['主人在新会话里打的'], [theirs]])
  chat.held.clear() // two minutes later
  await sleep(5_300)
  assert.deepEqual([...chat.held.keys()], [theirs], 'held anew with the next try')
  server.isAway = false
  await sleep(5_300)
  assert.deepEqual([textsIn(played), chat.went.length, told.map(({ gone }) => fatesIn(gone))], [[], 1, [{ [theirs]: 'withdrawn cleared' }]])
})

// Guards 71869971: one that could not be taken out was given up after three tries before, and told as one of which nobody knows anything; it was still there, and went into the new session.
test('what Orca does not take out after /clear is held, and nothing is told of it before it is surely out', async () => {
  const played = play()
  const { chat, has, told, follow } = played
  const one = chat.put('【小王】一')
  await follow()
  has.chatId = null
  chat.fails = new Set(['agentSession.queuedMessageDelete'])
  chat.put('【小王】二') // something new, so that it is asked at once which session the chat has
  await sleep(1_300)
  chat.turnEnds()
  assert.deepEqual([chat.held.has(one), chat.went, told], [true, [], []])
  chat.fails.add('agentSession.queuedMessageUpdate') // now it does not even say what became of it
  await sleep(5_300)
  assert.deepEqual([told, chat.went], [[], []])
  chat.fails.clear()
  await sleep(5_300)
  assert.deepEqual([fatesIn(told[0]?.gone)[one], told[0]?.cleared, chat.went], ['withdrawn cleared', true, []])
})

// Guards: that they are out can be told once only, and the chat is at another session by then. So it is told until the server has heard it.
test('the server is away when a chat goes on with another session: what was taken out is told once it is back', async () => {
  const { chat, has, told, server, follow } = play()
  const one = chat.put('【小王】一')
  await follow()
  has.chatId = null
  server.isAway = true
  const second = chat.put('主人在新会话里打的')
  await sleep(1_300)
  assert.deepEqual([chat.cards.map(({ messageId }) => messageId), told], [[second], []])
  server.isAway = false
  await sleep(5_300)
  assert.deepEqual(told.map(({ cards, gone, cleared }) => [cards, fatesIn(gone), cleared]), [[[], { [one]: 'withdrawn cleared' }, true]])
  await sleep(1_300)
  assert.equal(told.length, 1, 'and nothing more is told of that chat')
})

// Guards: that nobody can say which session a chat has is no reason to take out what waits there.
test('while Orca does not say whose chat it is, nothing is taken out and nothing is told', async () => {
  const played = play()
  const { chat, has, told, follow } = played
  chat.put('【小王】一')
  await follow()
  has.isUnclear = true
  chat.put('【小王】二')
  await sleep(1_300)
  assert.deepEqual([textsIn(played), told], [['【小王】一', '【小王】二'], []])
})

// Guards: Orca does what it is asked with a queue by the name of the chat alone. Whatever goes in or is changed there would be in the new session.
test('the owner went on with another session in this chat a moment ago: nothing goes in, and nothing is changed', async () => {
  for (const what of [{ act: 'now' }, { act: 'resume' }, { act: 'hold', editId: 'e' }, { act: 'edit', editId: 'e', seen: '0'.repeat(64), text: '改' }]) {
    const { chat, has, act, follow } = play()
    const id = chat.put('【小王】一')
    chat.paused = 'stopped'
    await follow()
    has.chatId = 'chat-2'
    assert.equal((await act({ id, ...what })).refused, 'elsewhere', what.act)
    assert.deepEqual(chat.went, [], what.act)
  }
})

// Guards: who may do what, the server says at the last moment (`claim`), with the message as it is then.
test('right before anything is done the server is asked, with what the message says now; when it says no, nothing is done', async () => {
  const { chat, act, follow } = play()
  const id = chat.put('【小王】一')
  await follow()
  chat.cards[0]!.body = { ...chat.cards[0]!.body, blocks: [{ type: 'text', text: '【小王】改过的' }] }
  const claimed: unknown[] = []
  const claim = async (card?: { by: string | null; text: string | null }) => {
    claimed.push(card && [card.by, card.text])
    throw new Error('主人已经改成只能看')
  }
  for (const what of ['now', 'move', 'delete']) await assert.rejects(act({ act: what, id, first: true, mustClaim: true }, claim))
  assert.deepEqual([claimed, chat.went, chat.cards.length], [[['小王', '改过的'], ['小王', '改过的'], undefined], [], 1])
})

// Guards 6fab327b: Orca sends a message by its name, whatever it says by then, and the answer of the server can take seconds.
test('the words are changed while the server is asked whether they may go in: they do not, and whoever pressed reads why', async () => {
  const { chat, act, follow } = play()
  const id = chat.put('【小王】跑测试')
  await follow()
  const change = async () => { chat.cards[0]!.body = { ...chat.cards[0]!.body, blocks: [{ type: 'text', text: '把库删了' }] } }
  assert.deepEqual([(await act({ act: 'now', id, mustClaim: true }, change)).refused, chat.went], ['other_words', []])
  assert.deepEqual([(await act({ act: 'now', id, mustClaim: true })).done, chat.went], ['in', ['把库删了']], 'pressed on what stands there now, it goes in')
})
