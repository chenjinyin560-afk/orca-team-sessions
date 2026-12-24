/**
 * For tests of what goes on between people about a session: 小李, whose session it is, 小王, a colleague, and 小周, a third one;
 * the computer on which the session runs, which types what the server tells it to; and 小李's Orca, with the queue of the
 * chat. The team server is a real one. What the computer and the Orca do, tests can hold, break off and look at.
 */
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { pass } from '../clock.mjs'
import { until } from './team-server.mjs'

export const [SECOND, MINUTE, HOUR, DAY] = [1_000, 60_000, 3_600_000, 86_400_000]
/** What everything listens with that a test began: what goes on listening keeps the whole run from ending. */
const ends = []
/** To be called after each test. */
export const endAll = () => {
  for (const end of ends.splice(0)) end()
}

export const said = (id, text, more = {}) => ({ id, kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text }], ...more })
export const replied = (id, text, at = '2026-12-24T08:01:00.000Z') => said(id, text, { kind: 'assistant', at })
const signerOf = (text) => /^【([^】]+)】/.exec(text)?.[1] ?? null
const nothing = async () => {}

/**
 * Has `one` answer what the server asks on this stream: from `connect` until `leave` or the end of the test. It comes back by
 * itself when the server is started anew, as programs do, and says first what it has to say then (`one.greets`). `one.isThere`: it is connected right now.
 */
function answering(one, link, where, answer) {
  let over = null
  return Object.assign(one, {
    isThere: false,
    async connect() {
      const mine = over = new AbortController()
      ends.push(() => mine.abort())
      await new Promise((resolve) => void link.listen(where, async ({ type, data }) => {
        if (mine.signal.aborted) return
        if (type === 'connected') {
          await one.greets?.()
          resolve()
        }
        one.isThere = type !== 'disconnected'
        if (type !== 'call') return
        const answered = data.method === 'ping' ? { value: null } : await answer(data)
        if (!mine.signal.aborted) await link.call('POST', `/api/calls/${data.callId}`, answered).catch(() => {}) // nobody waits for it any more
      }, mine.signal))
    },
    leave() {
      over?.abort()
      one.isThere = false
    }
  })
}

/**
 * The computer of the session, as far as writing into it goes: it does what host/inbox.mjs and host/live-session.mjs do.
 * `typed`: what the agent got, signed. `isAtWork`: in a terminal nothing is typed then. `beforeClaim`, `beforeAnswer`: what a
 * test wants to happen right then; one that never ends is a computer that says nothing more. `does`: how it answers other calls.
 */
function computerOn(li, hostId, orca, { oldProgram }) {
  /** The messages that it knows by their names, and under which name each waits in the chat: it forgets them when it is started anew. */
  const known = new Map()
  const pc = { typed: [], asked: [], isAtWork: false, isClosed: false, beforeClaim: nothing, beforeAnswer: nothing, does: {}, startAnew: () => known.clear() }
  const say = async ({ params: { messageId, from, text }, callId }) => {
    pc.asked.push(messageId)
    if (known.has(messageId)) return { value: { repeated: true, ...(known.get(messageId) && { queued: known.get(messageId) }) } }
    if (pc.isClosed) return { error: { code: 'closed', message: '这个会话没有打开，等它的主人在 Orca 里打开以后再发' } }
    if (pc.isAtWork) return { error: { code: 'working', message: '这个会话的 Claude 正在干活。等它停下来再发' } }
    await pc.beforeClaim()
    if (!oldProgram) {
      try {
        await li.call('POST', `/api/calls/${callId}/claim`, { into: orca.isChat ? 'chat' : 'terminal' })
      } catch ({ code, message }) {
        return { error: { code, message } }
      }
    }
    // For a terminal, where a line break is Enter: see `onOneLine` in host/message.mjs.
    const words = orca.isChat ? `【${from}】${text}` : `【${from}】${text}`.replace(/\s*\n\s*/g, ' ')
    const card = orca.isChat && orca.isBusy ? orca.queue(words) : null
    if (!card) pc.typed.push(words)
    known.set(messageId, card)
    await pc.beforeAnswer()
    return { value: orca.isChat ? { queued: card } : null }
  }
  return answering(pc, li, `/api/hosts/${hostId}/events${oldProgram ? '' : '?claims=1'}`, async (call) => (call.method === 'say' ? say(call) : await pc.does[call.method]?.(call) ?? { value: null }))
}

/** 小李's Orca. In a chat (`isChat`) it keeps a queue while the agent is at work (`isBusy`), and has it stand still once 小李 stopped the agent (`paused`). */
function orcaOf(li, pc, isChat) {
  const orca = {
    isChat, isBusy: false, paused: null, cards: [], opened: 0, last: 0,
    queue(text) {
      const id = `${1_798_000_000_000 + ++orca.last}-a`
      orca.cards.push({ id, text })
      return id
    },
    /** The agent takes the first one that waits. */
    takesOne() {
      const { text } = orca.cards.shift()
      pc().typed.push(text)
    }
  }
  const told = () => ({ paused: orca.paused, gone: [], cards: orca.cards.map(({ id, text }) => ({ id, by: signerOf(text), from: 'person', text: text.replace(/^【[^】]+】/, ''), at: 1 })) })
  const cardOf = (id) => orca.cards.find((one) => one.id === id)
  const acts = {
    delete({ id }) {
      if (!cardOf(id)) return { refused: 'gone' }
      orca.cards = orca.cards.filter((one) => one.id !== id)
      return { done: 'deleted' }
    },
    hold: ({ id }) => (cardOf(id) ? { done: 'held', seen: cardOf(id).text, text: cardOf(id).text.replace(/^【[^】]+】/, '') } : { refused: 'gone' }),
    release: () => ({ done: 'released' }),
    edit({ id, text, keepsName }) {
      cardOf(id).text = keepsName ? `【${signerOf(cardOf(id).text)}】${text}` : text
      return { done: 'edited' }
    },
    resume() {
      orca.paused = null
      return { done: 'resumed' }
    }
  }
  return answering(orca, li, '/api/events', async ({ method, params }) => {
    if (method === 'open') {
      orca.opened++
      pc().isClosed = false
      return { value: null }
    }
    if (method === 'queue.follow') return { value: orca.isChat ? { kind: 'chat', queue: told() } : { kind: 'terminal' } }
    if (method !== 'queue.act') return { value: null }
    if (params.act === 'fates') return { value: { fates: Object.fromEntries(params.ids.map((id) => [id, cardOf(id) ? 'waits' : 'in'])) } }
    return { value: { ...acts[params.act](params), queue: told() } }
  })
}

/**
 * @param {ReturnType<typeof import('./team-server.mjs').teamServer>} team
 * @param {object} [how]
 * @param {object} [how.access] who may do what in the session; 小王 may only read it where nothing is said
 * @param {boolean} [how.isChat] the session is in one of Orca's chats, and not in a terminal
 * @param {boolean} [how.oldProgram] the program on the computer is from before a computer asked right before it types
 * @param {boolean} [how.isStored] the team stores this session by itself, so that it stays on the server when it is shared no more
 */
export async function play(team, { access, isChat = false, oldProgram = false, isStored = false } = {}) {
  const li = await team.join('小李', 'setup')
  const invited = async (name) => team.join(name, (await li.call('POST', '/api/invites')).code)
  const [wang, zhou] = [await invited('小王'), await invited('小周')]
  if (isStored) await li.call('PUT', '/api/rules', { repositories: ['git.example.com/web'], visibility: 'private', keepDays: 0 })
  const { id: hostId } = await li.call('POST', '/api/hosts', { name: '小李的电脑', place: 'local' })
  const about = { hostId, title: '修登录', project: 'web', branch: 'main', commit: 'abc', remote: 'git.example.com/web', version: '1' }
  const { id } = await li.call('POST', '/api/sessions', { ...about, sourceId: 'claude-1', shared: true, access: access?.(wang, zhou) ?? { visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role: 'view' }] } })
  await li.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [said('1', '登录为什么失败')], currentFrom: 0 })

  let pc = null
  const orca = orcaOf(li, () => pc, isChat)
  pc = computerOn(li, hostId, orca, { oldProgram })
  await pc.connect()
  await orca.connect()

  const circle = `/api/session-circle/sessions/${id}`
  const on = {
    li, wang, zhou, id, hostId, pc, orca, about, at: `/api/sessions/${id}`, circle,
    /** What the session is at, as its computer says. */
    async is(state) {
      pc.isAtWork = state === 'working'
      pc.greets = () => li.call('PUT', `/api/sessions/${id}/state`, { hostId, state })
      await pc.greets()
    },
    /** The computer is gone, and the server has noticed. */
    async leaves() {
      pc.leave()
      await until(async () => !(await li.call('GET', '/api/hosts')).find((one) => one.id === hostId).online)
    },
    says: (person, text) => person.call('POST', `/api/sessions/${id}/messages`, { text }),
    brings: (items) => li.call('PUT', `/api/sessions/${id}/items`, { hostId, items, currentFrom: 0 }),
    shares: (wanted) => li.call('PATCH', `/api/sessions/${id}`, wanted),
    onlyFor: (...people) => li.call('PATCH', `/api/sessions/${id}`, { visibility: 'people', role: 'view', grants: people.map(([person, role = 'view']) => ({ userId: person.user.id, role })) }),

    // ----- 请他让我发话 -----
    wish: (person, text) => person.call('POST', `${circle}/wish`, { text }),
    wishes: async (person) => (await person.call('GET', circle)).wishes,
    /** 小李 reads what is there and says yes, or no. */
    async answers(allow, wish) {
      const [first] = await on.wishes(li)
      return li.call('POST', `${circle}/wishes/${wish ?? first.wish}`, { allow })
    },
    takesBack: async (person) => person.call('DELETE', `${circle}/wishes/${(await on.wishes(person))[0].wish}`),

    /** What waits in the session as this person sees it, once there is something. */
    waiting: (person) => until(async () => {
      const { kind, entries = [] } = await person.call('GET', `/api/sessions/${id}/queue`)
      return kind === 'listed' && entries.length > 0 && entries
    }),
    act: (person, act, entry, more = {}) => person.call('POST', `/api/sessions/${id}/queue/acts`, { act, ...(entry && { id: entry.id }), ...more }),

    // ----- 交给同事 -----
    passes: (person) => person.call('GET', '/api/session-circle/passes'),
    gives: (to, words = '还差退款', goes = []) => li.call('POST', `${circle}/pass`, { userId: to.user.id, words, goes }),
    step: (person, pass, which, body) => person.call('POST', `/api/session-circle/passes/${pass}/${which}`, body ?? {}),
    /** This person goes on with it: their computer has the leave, and then the copy. */
    async takes(person, pass, sourceId = 'copy-1') {
      const { permit } = await on.step(person, pass, 'take')
      await on.step(person, pass, 'copy', { permit, sourceId })
    },

    /** What waits for this person, of these kinds if any are said, the newest first. */
    inbox: async (person, ...kinds) => (await person.call('GET', '/api/session-circle/inbox')).filter(({ kind }) => kinds.length === 0 || kinds.includes(kind)),
    comesTo: (person, kind) => until(async () => (await on.inbox(person, kind))[0]),
    canOpen: async (person) => (await person.call('GET', '/api/sessions')).find((one) => one.id === id)?.canOpen ?? false,

    /** The server ends and is started anew on what it wrote down; the computer and the Orca come back by themselves. */
    async serverStartsAnew() {
      const [wasThere, hadOrca] = [pc.isThere, orca.isThere]
      await team.end()
      await until(() => !pc.isThere && !orca.isThere)
      await team.start()
      await until(() => (!wasThere || pc.isThere) && (!hadOrca || orca.isThere))
      // What was let in and is not there is looked at once a minute.
      return on.aMinute()
    },
    /** So much later: what is done from time to time is done, and what comes of it gets its moment. */
    async later(ms) {
      pass(ms)
      await new Promise((resolve) => setTimeout(resolve, 50))
    },
    aMinute: () => on.later(MINUTE + SECOND),
    /** Nothing more comes of it, as far as anybody would see within a moment. */
    settled: () => new Promise((resolve) => setTimeout(resolve, 150)),

    /** Something on the disk of the server that a test breaks, and puts right again with what it gets. */
    breaks(what) {
      const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
      database.exec(`CREATE TRIGGER full BEFORE ${what} BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END`)
      return () => {
        database.exec('DROP TRIGGER full')
        database.close()
      }
    }
  }
  return on
}
