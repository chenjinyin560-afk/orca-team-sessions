/** 小李, whose session others write into: their computer, and their Orca with the queue of its chat. For the tests of what waits there. */
import { afterEach } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { until } from './team-server.mjs'

const item = (id, text) => ({ id, kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text }] })

/** Call it once, at the top of a test file. @param {ReturnType<typeof import('./team-server.mjs').teamServer>} team */
export function queueScene(team) {
  const { join } = team
  /** What ends the listening of the computer and the Orca of a test: what goes on listening keeps the whole run from ending. */
  const ends = []
  afterEach(() => {
    for (const end of ends.splice(0)) end()
  })
  return { play }

  /**
   * 小李 with a session that 小王 may write into and 小周 may only look at; their computer, which puts messages into the
   * session's chat; and their Orca with the queue of that chat, which does with it what Orca does. Each can be had stand still
   * at any step with `gate`, to have something else happen right then.
   * @param {{ oldProgram?: boolean, oldPlugin?: boolean }} [how] an old program does not say of a message that it waits, nor where it
   *   puts it; an old plugin knows of no queues
   */
  async function play({ oldProgram = false, oldPlugin = false } = {}) {
    const li = await join('小李', 'setup')
    const [wang, zhou] = [await join('小王', (await li.call('POST', '/api/invites')).code), await join('小周', (await li.call('POST', '/api/invites')).code)]
    const { id: hostId } = await li.call('POST', '/api/hosts', { name: '小李的电脑', place: 'local' })
    const access = { visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role: 'edit' }, { userId: zhou.user.id, role: 'view' }] }
    const { id } = await li.call('POST', '/api/sessions', { hostId, sourceId: 'claude-1', title: '修登录', project: 'web', branch: 'main', commit: 'abc', remote: '', version: '1', shared: true, access })
    await li.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [item('1', '一')], currentFrom: 0 })

    const orca = { cards: [], fates: {}, paused: null, asked: [], busy: true, waiting: false, takesNothing: false, inChat: true, asksOwner: false, isClosed: false, loses: 0, delay: 0, went: [], last: 0, stopped: null, turns: 0, heard: [] }
    /** Message -> the name that it waits under, or null: sent once more, it is not brought in a second time. */
    const typed = new Map()
    const nameIn = (text) => /^【([^】]+)】/.exec(text)?.[1] ?? null
    /** Of a pause Orca tells only while something waits; which turn was stopped it tells until another one begins. */
    const told = () => ({
      paused: orca.cards.length > 0 ? orca.paused : null, gone: [], ...(orca.stopped && { stopped: orca.stopped }),
      cards: orca.cards.map(({ id: card, text, ...more }) => ({ id: card, by: nameIn(text), from: 'person', text: text?.replace(/^【[^】]+】/, '') ?? null, at: 1, ...more }))
    })
    const goes = (card) => {
      orca.cards = orca.cards.filter((one) => one !== card)
      orca.fates[card.id] = 'in'
      orca.went.push(card.text)
    }
    /** With the first words that get in after a stop, whoever wrote them, the agent is at work again. */
    const begins = () => Object.assign(orca, { busy: true, paused: null, stopped: null })
    const stops = () => Object.assign(orca, { busy: false, paused: 'stopped', stopped: `turn-${++orca.turns}` })
    /** Step -> what stands still there once: see `gate`. */
    const gates = new Map()
    /**
     * The next time that somebody comes to this step, they stand still there until `open` is called. `brought`: the computer has a message, and has not
     * asked yet whether it may still go in; `claimed`: it has, and begins; `pasted`: the words stand in the terminal's box, without Enter; `in`: they are
     * in, and nobody has said so yet. `asked`: the Orca is to do something with its queue, and has not asked yet whether it still may; `done`: it did.
     * @param {(about: object) => boolean} [matches] of what it was asked for
     */
    const gate = (step, matches = () => true) => {
      const [reached, opened] = [Promise.withResolvers(), Promise.withResolvers()]
      gates.set(step, { matches, reached, opened })
      return { reached: reached.promise, open: () => opened.resolve() }
    }
    const comesTo = async (step, about) => {
      const one = gates.get(step)
      if (!one?.matches(about)) return
      gates.delete(step)
      one.reached.resolve(about)
      await one.opened.promise
    }
    const does = {
      now({ id: card }) {
        const one = orca.cards.find((other) => other.id === card)
        if (orca.waiting) return { refused: 'waiting' }
        if (!one) return { refused: orca.fates[card] === 'in' ? 'gone' : 'removed' }
        if (orca.takesNothing) orca.cards = [one, ...orca.cards.filter((other) => other !== one)]
        else goes(one)
        return { done: orca.takesNothing ? 'next' : 'in' }
      },
      move({ id: card, before, after, first }) {
        const one = orca.cards.find((other) => other.id === card)
        if (!one) return { refused: 'gone' }
        const rest = orca.cards.filter((other) => other !== one)
        const at = first ? 0 : rest.findIndex((other) => other.id === (before ?? after)) + (after ? 1 : 0)
        if (at === -1) return { refused: 'stale' }
        orca.cards = rest.toSpliced(at, 0, one)
        return { done: 'moved' }
      },
      delete({ id: card }) {
        if (!orca.cards.some((other) => other.id === card)) return { refused: orca.fates[card] === 'in' ? 'gone' : 'removed' }
        orca.cards = orca.cards.filter((other) => other.id !== card)
        orca.fates[card] = 'withdrawn'
        return { done: 'deleted' }
      },
      hold({ id: card }) {
        const one = orca.cards.find((other) => other.id === card)
        return one ? { done: 'held', seen: one.text, text: one.text.replace(/^【[^】]+】/, '') } : { refused: 'gone' }
      },
      renew: () => ({ done: 'held' }), release: () => ({ done: 'released' }),
      edit({ id: card, seen, text, keepsName }) {
        const one = orca.cards.find((other) => other.id === card)
        if (!one) return { refused: 'gone' }
        if (one.text !== seen) return { refused: 'changed' }
        one.text = keepsName && nameIn(one.text) ? `【${nameIn(one.text)}】${text}` : text
        return { done: 'edited' }
      },
      resume() {
        orca.paused = null
        if (orca.stopped && orca.cards.length > 0) {
          goes(orca.cards[0])
          begins()
        }
        return { done: 'resumed' }
      }
    }
    const claims = (callId, said) => li.call('POST', `/api/calls/${callId}/claim`, said).then(() => null, ({ code, message }) => ({ error: { code, message } }))
    const plugin = async ({ method, params, callId }) => {
      if (method === 'ping' || method === 'open') return { value: null }
      orca.asked.push([method, params.act].filter(Boolean).join(' '))
      if (oldPlugin) return { error: { code: 'failed', message: `这个版本不认识 ${method}，请更新插件` } }
      await sleep(orca.delay)
      if (method === 'queue.follow') return { value: orca.inChat ? { kind: 'chat', queue: told() } : { kind: orca.isClosed ? 'none' : 'terminal' } }
      if (params.act === 'fates') return { value: { fates: Object.fromEntries(params.ids.map((one) => [one, orca.cards.some((card) => card.id === one) ? 'waits' : orca.fates[one] ?? 'missing'])) } }
      await comesTo('asked', params)
      const card = told().cards.find(({ id: one }) => one === params.id)
      const no = params.mustClaim && await claims(callId, { ...(card && { card }) })
      if (no) return no
      const done = does[params.act](params)
      await comesTo('done', params)
      return { value: { ...done, queue: told() } }
    }
    const computer = async ({ method, params, callId }) => {
      if (method !== 'say') return { value: null }
      if (orca.waiting) return { error: { code: 'busy', message: '这个会话正在等它的主人确认一步操作，确认之后才能送消息' } }
      if (orca.isClosed) return { error: { code: 'closed', message: '这个会话没有打开' } }
      // At work in a terminal, the agent may ask its owner something at any moment, which an Enter would answer.
      if (!orca.inChat && orca.busy && orca.asksOwner) return { error: { code: 'working', message: '这个会话的 Claude 正在干活，等它停下来再发' } }
      if (typed.has(params.messageId)) return { value: { repeated: true, ...(typed.get(params.messageId) && { queued: typed.get(params.messageId) }) } }
      const into = orca.inChat ? 'chat' : 'terminal'
      await sleep(orca.sending ?? 0)
      await comesTo('brought', params)
      const no = await claims(callId, oldProgram ? {} : { into })
      if (no) return no
      await comesTo('claimed', params)
      if (into === 'chat' && orca.isClosed) return { error: { code: 'failed', message: '没能确认这个会话还在原来的那个聊天里，没有送' } }
      const text = `【${params.from}】${params.text}`
      if (into === 'terminal' && !oldProgram) {
        await comesTo('pasted', params)
        const notAnyMore = await claims(callId, { into, again: true })
        if (notAnyMore) return notAnyMore // and the words are taken out of the box
        // So many times a question comes up right then, and takes them.
        if (orca.loses-- > 0) return { error: { code: 'lost', message: `Claude 没有收到这句话，多半是它正好停下来问主人` } }
      }
      const card = orca.busy && orca.inChat ? { id: `${1_798_000_000_000 + ++orca.last}-a`, text } : null
      if (card) orca.cards.push(card)
      else {
        orca.went.push(text)
        if (orca.stopped) begins()
      }
      typed.set(params.messageId, card?.id ?? null)
      await comesTo('in', params)
      return { value: orca.inChat && !oldProgram ? { queued: card?.id ?? null } : null }
    }
    const answering = (answer) => async ({ type, data }) => {
      if (type !== 'call') orca.heard.push({ type, data })
      else void li.call('POST', `/api/calls/${data.callId}`, await answer(data)).catch(() => {})
    }
    const connect = async (where, answer) => {
      const over = new AbortController()
      ends.push(() => over.abort())
      await new Promise((resolve) => void li.listen(where, (event) => (event.type === 'connected' ? resolve() : void answering(answer)(event)), over.signal))
      return () => over.abort()
    }
    const computerComes = () => connect(`/api/hosts/${hostId}/events?claims=1`, computer)
    const orcaComes = () => connect('/api/events', plugin)
    const computerGoes = await computerComes()
    const orcaGoes = await orcaComes()

    const at = `/api/sessions/${id}`
    const queue = (person) => person.call('GET', `${at}/queue`)
    /** What this person sees once it is so. */
    const sees = (person, check) => until(async () => {
      const list = await queue(person)
      return check(list) && list
    })
    const words = ({ entries = [] }) => entries.map(({ by, text }) => `${by?.name ?? '?'}：${text}`)
    return {
      li, wang, zhou, id, hostId, at, orca, queue, sees, words, access, orcaGoes, orcaComes, computerGoes, computerComes, goes, gate,
      /** @param {string} [messageId] what the author's program calls it: sent again under the same name, it is the same message */
      says: (person, text, now, messageId) => person.call('POST', `${at}/messages`, { text, ...(now && { now }), ...(messageId && { messageId }) }),
      act: (person, act, card, more = {}) => person.call('POST', `${at}/queue/acts`, { act, id: card, ...more }),
      /** What the computer tells that the session is at. */
      isAt: (state) => li.call('PUT', `${at}/state`, { hostId, state }),
      /** The Orca tells by itself that something changed. */
      tells: (gone = []) => li.call('PUT', `${at}/queue`, { ...told(), gone }),
      /** The owner stops the agent, or writes something themselves, and their Orca tells of it. */
      ownerStops: () => (stops(), li.call('PUT', `${at}/queue`, told())),
      ownerWrites(text) {
        orca.went.push(text)
        begins()
        return li.call('PUT', `${at}/queue`, told())
      },
      /** The owner goes on with another session in this chat: their Orca takes out what is from the team, says so, and tells nothing more. */
      ownerClears() {
        const outs = orca.cards.filter(({ text }) => nameIn(text))
        for (const { id: card } of outs) does.delete({ id: card })
        Object.assign(orca, { isClosed: true, inChat: false, cards: [], stopped: null, paused: null })
        return li.call('PUT', `${at}/queue`, { cards: [], paused: null, gone: outs.map(({ id: card }) => ({ id: card, fate: 'withdrawn', why: 'cleared' })), cleared: true })
      },
      /** What became of these messages, as their author reads it when they ask. */
      async fatesOf(person, ...ids) {
        const { fates } = await person.call('POST', `${at}/queue/fates`, { ids })
        return ids.map((one) => fates[one])
      },
      /** What the owner's Orca showed them on top of what was taken out, as its author may not write there any more. */
      saidOfTakenOut: () => orca.heard.filter(({ type, data }) => type === 'notice' && data.text.includes('排着的话')).map(({ data }) => data.text),
      /** The server starts anew on the same database, with everybody connected again; whoever waited for an answer gets none. */
      async serverRestarts() {
        await team.end()
        for (const end of ends.splice(0)) end()
        await team.start()
        await computerComes()
        await orcaComes()
      },
      listed: (person) => sees(person, ({ kind }) => kind === 'listed')
    }
  }
}
