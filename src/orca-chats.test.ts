/** What becomes of words that a chat of Orca's took: they are in the session only once the agent has them. Orca is a stand-in, which answers as the real one did. */
import { assert, test } from 'orca/testing'
import { NotStartedError, OrcaChats } from './orca-chats'
import { OrcaCommandError } from './orca-command'
import type { askRuntime } from './orca-runtime'

/** Of a message sent into a chat at rest whose workspace had been deleted: word for word what the real one answered on Windows (1.4.320), 0.1 s and 0.4 s later. */
const ID = '1798144887380-c5c8fb203db15555284b8dbfdd6afc9a'
const SENT = { clientMessageId: ID, payloadFingerprint: '4d29f62eefc67659cd06e452d5cbb64fe5eddbd8efef31b617e1e60f6d87fda0', providerItemId: null, submittedAt: 1798144887385, submittedSequence: 19, handoverRecorded: true, acceptedSequence: 19, origin: 'host', source: { kind: 'user' }, options: { model: 'claude-opus-5-6', fastMode: 'false' } }
const GONE = 'The folder this chat ran in no longer exists. Restore it to continue this chat.'
const STARTING = { submissions: [{ ...SENT, fence: 5, dispatchState: 'pending', reason: null, resolvedAt: null }], queuedMessages: [] }
const cameBack = (kind: string, reason = GONE) => ({
  submissions: [{ ...SENT, fence: 7, dispatchState: 'rejected', reason, resolvedAt: 1798144887650, rejection: { kind }, keptAsQueuedMessageId: ID, answeredInTurn: null, recovered: true }],
  queuedMessages: [{ messageId: ID, position: -1, body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: '还在吗' }] }, state: 'returned', queuePaused: false, returnedReason: reason, returnedRejection: { kind } }]
})
const RECEIPT = { status: 'accepted', receipt: { v: 1, kind: 'chat', requestId: 'd427dccd-d7e6-48c2-9574-98eac92fe39e', delivery: 'admitted_submitted', chat: { sessionId: 'chat-1', operationId: ID, fence: 5 } } }
/** The same when all is well: handed to the agent within a second. */
const handed = (more: object) => ({ submissions: [{ ...SENT, ...more }] })

/** Says one thing into a chat of which Orca shows these pages, one after the other, and the last one from then on. */
async function said(pages: (object | Error)[], receipt: object | undefined = RECEIPT) {
  const asked: string[] = []
  const chats = new OrcaChats({
    askOrca: (async () => receipt) as never,
    askRuntime: (async (method: string, params: { messageId?: string; direction?: string }) => {
      asked.push(method === 'agentSession.history' ? 'look' : `${method.split('.')[1]} ${params.messageId === ID}`)
      if (method !== 'agentSession.history') return { ok: true, value: { deleted: true } }
      const page = pages.length > 1 ? pages.shift()! : pages[0]!
      if (page instanceof Error) throw page
      return { ok: true, page: { fence: 2, ...page } }
    }) as typeof askRuntime
  }, () => {})
  const how = await chats.say({ id: 'chat-1' }, '还在吗').then((it) => it, (error: Error) => error)
  return { how, asked }
}

test('words are in once Orca has handed them to the agent, and not when it has only taken them; it is looked again until then', async () => {
  for (const there of [handed({ dispatchState: 'accepted' }), handed({ dispatchState: 'pending', handedOverAt: 1 }), { submissions: [] }]) {
    const { how, asked } = await said([STARTING, STARTING, there])
    assert.deepEqual([how, asked], [RECEIPT, ['look', 'look', 'look']], JSON.stringify(there))
  }
})

// Against: a workspace that was deleted, as one does when something is done. Orca took what was said in its session, and the panel said 已送进会话 for good.
test('an agent that Orca cannot start did not get them: they are taken out of the chat, and it is said which reason Orca gives', async () => {
  for (const kind of ['launchFolderMissing', 'notSignedIn']) {
    const { how, asked } = await said([STARTING, cameBack(kind)])
    assert.ok(how instanceof NotStartedError)
    assert.deepEqual([how.refused, asked], [kind, ['look', 'look', 'queuedMessageDelete true']])
  }
  const { how } = await said([handed({ dispatchState: 'rejected' })])
  assert.ok(how instanceof NotStartedError, 'also where it gives none')
})

// Against: a project was taken out of Orca. A colleague's words did not get into its session, and the same chat was opened for them again and again.
test('a chat that lacks its place is known until words get in again; one that could not be started for something else is not', async () => {
  const chatOf = (page: object) => new OrcaChats({ askOrca: async () => RECEIPT, askRuntime: async (what: string) => (what === 'agentSession.history' ? { page } : { deleted: true }) } as never, () => {})
  const CHAT = { id: RECEIPT.receipt.chat.sessionId }
  const [lacks, other] = [chatOf(cameBack('launchFolderMissing')), chatOf(cameBack('notSignedIn'))]
  const isLostAfter = async (chats: OrcaChats) => { await chats.say(CHAT, '在吗').catch(() => {}); return [chats.isLost(CHAT), other.isLost(CHAT)] }
  assert.deepEqual([await isLostAfter(lacks), await isLostAfter(other), await isLostAfter(lacks), await isLostAfter(chatOf(handed({ dispatchState: 'accepted' })))], [[true, true], [false, false], [true, true], [false, false]])
})

test('those that wait for their turn are not waited for: the agent is at work, the queue is paused, or the message is held', async () => {
  const card = { messageId: ID, position: 1, state: 'waiting', body: {} }
  for (const page of [
    { queuedMessages: [card], latestTurn: { itemId: 't', turn: { state: 'running' } } }, { queuedMessages: [card], queuePause: { reason: 'stopped' } }, { queuedMessages: [{ ...card, paused: true }] }
  ]) assert.deepEqual((await said([page])).asked, ['look'])
  const { how, asked } = await said([{ queuedMessages: [card] }, cameBack('cliMissing')])
  assert.ok(how instanceof NotStartedError, 'one that is next, in a chat at rest, is about to go in')
  assert.equal(asked.length, 3)
})

test('where Orca does not say how it went, what it said first counts', async () => {
  assert.deepEqual((await said([new OrcaCommandError('not_running', 'no')])).how, RECEIPT)
  assert.deepEqual(await said([STARTING], { status: 'accepted' }), { how: { status: 'accepted' }, asked: [] }, 'an older one gives no name to ask by')
})

test('nothing is in a chat only where Orca’s command reads all of it and finds nothing: what it left out, and what it does not say, may be something (item 7)', async () => {
  const asked: string[] = []
  const reads = (answer: object | Error) => {
    const said = async (...words: unknown[]) => { asked.push(JSON.stringify(words.slice(0, 2))); if (answer instanceof Error) throw answer; return answer }
    return new OrcaChats({ askOrca: said as never, askRuntime: said as never }, () => {}).isEmpty({ id: 'chat-1' })
  }
  const read = { orcaSessionId: 'chat-1', kind: 'chat', agent: 'claude', source: 'chat', entries: [], limited: false }
  assert.deepEqual([await reads(read), asked], [true, ['["agent.read",{"id":"orca_session_id:chat-1"}]']])
  assert.deepEqual(await Promise.all([{ ...read, limited: true }, { ...read, entries: [{ kind: 'message', role: 'user', text: '在吗' }] }, {}, new OrcaCommandError('agent_unavailable', 'Try again')].map(reads)), [false, false, false, false])
})

test('which chat has a session: none is another answer than that Orca did not say it, also of the second thing that it is asked (item 7)', async () => {
  const commands: string[] = []
  const which = (second: { kind: string; places: object[] } | Error, knows = true) => {
    const said = async (id: string) => {
      if (id === 's') throw new OrcaCommandError('agent_provider_id', 's is the agent’s own conversation id. Address it as orca_session_id:chat-1.')
      if (second instanceof Error) throw second
      return second
    }
    return new OrcaChats({
      askOrca: (async (...words: string[]) => { commands.push(words[2]!); return said(words[2]!) }) as never,
      askRuntime: (async (_: string, { id }: { id: string }) => { if (!knows) throw new OrcaCommandError('method_not_found', 'Unknown method'); return said(id) }) as never
    }, () => {}).which('s').then((chat) => chat?.id ?? null, (error: Error) => error.message)
  }
  assert.deepEqual(await Promise.all([{ kind: 'chat', places: [] }, new OrcaCommandError('agent_unknown', 'none')].map((second) => which(second))), ['chat-1', null])
  // Against: for each message that a colleague wrote four programs were started to ask this, which took a second and a half (2026-12-26).
  assert.deepEqual(commands, [], 'Orca itself has said it')
  assert.deepEqual([await which(new OrcaCommandError('timed_out', 'no answer')), await which({ kind: 'chat', places: [] }, false), commands], ['no answer', 'chat-1', ['orca_session_id:chat-1', 's', 'orca_session_id:chat-1']])
})
