/**
 * A session with a made-up agent, for tests of the bots: it answers each thing that it is told with those words and its own
 * title. So every answer says out of which session it is, and to what. It takes one thing after the other, as Orca's chats
 * do: what comes while it is at work waits in the queue there.
 */
import { setTimeout as sleep } from 'node:timers/promises'

export const FOR_ALL = { visibility: 'team', role: 'view', grants: [] }
/** What somebody asked, without whose words they are and what the bots put behind them. */
const questionIn = (words) => words.replace(/^【[^】]*】/, '').split('\n')[0]
let count = 0

/**
 * @param {{ link: import('../../host/link.mjs').ServerLink, hostId: string }} owner @param {string} title
 * @param {{ agent?: string, access?: object, pace?: number }} [how] `agent`: as Orca calls it; `pace`: how long it is at work on one thing
 */
export async function startSession({ link, hostId }, title, { agent = 'claude', access = FOR_ALL, pace = 20 } = {}) {
  const name = `${String(++count).padStart(8, '0')}-2222-4333-8444-555555555555`
  const session = {
    id: '', title, sourceId: agent === 'claude' ? name : `${agent}:${name}`,
    /** All that it was told, as it stood there; and all that copies of it were asked: `{ from, text, recent }`. */
    heard: [], copies: [],
    /** What waits in Orca's queue: `{ id, text }`. */
    cards: [],
    paused: null, isClosed: false, isWaiting: false, state: 'idle',
    /** What the agent says to a question; a test can have it say something else. */
    answersWith: (question) => `「${title}」答：${question}`,
    takes, copy, told, ownerSays, alsoSays, queues, clears, opens, holds, goesOn, stops, continues, withdraws, waitsForOwner, share, is
  }
  let [last, nth, turn, gate, run] = [null, 0, null, null, 0]
  const about = { hostId, sourceId: session.sourceId, title, project: 'web', branch: 'main', commit: 'abcdef0', remote: '', version: '1' }
  session.id = (await link.call('POST', '/api/sessions', { ...about, shared: true, access })).id
  const at = `/api/sessions/${session.id}`
  await link.call('PUT', `${at}/items`, { hostId, items: [itemOf('user', '开头')], currentFrom: 0 })
  await is('idle')
  return session

  function itemOf(kind, text) {
    last = `${session.sourceId} ${++nth}`
    return { id: last, kind, at: new Date().toISOString(), blocks: [{ t: 'text', text }] }
  }

  async function add(kind, text) {
    const after = last
    await link.call('POST', `${at}/items`, { hostId, changes: [{ item: itemOf(kind, text), after, reset: false }] })
  }

  /** What its computer says that it is at; without a `state`, once more what it is, as when the computer is connected again. */
  async function is(state = session.state) {
    session.state = state
    await link.call('PUT', `${at}/state`, { hostId, state, inChat: true })
  }

  function share(change) {
    return link.call('PATCH', at, { ...access, ...change })
  }

  // ----- the queue -----

  /** @returns {{ queued: string | null }} as its computer says it: under which name it waits, or that it went straight in */
  function takes(text) {
    if (session.isClosed) throw Object.assign(new Error('这个会话没有打开'), { code: 'closed' })
    if (session.isWaiting) throw Object.assign(new Error('这个会话正在等它的主人确认一步操作，确认之后才能送消息'), { code: 'busy' })
    if (turn || session.paused) {
      const card = { id: `${1_798_000_000_000 + ++count}-a`, text }
      session.cards.push(card)
      return { queued: card.id }
    }
    turn = work(text)
    return { queued: null }
  }

  function told(gone = []) {
    const cards = session.cards.map(({ id, text }) => ({ id, by: /^【([^】]+)】/.exec(text)?.[1] ?? null, from: 'person', text: text.replace(/^【[^】]+】/, ''), at: 1 }))
    return { hostId, paused: session.paused, stopped: session.paused === 'stopped' ? 'stop-1' : null, cards, gone }
  }

  /** Its owner's Orca tells by itself that something changed there. */
  function tells(gone, more = {}) {
    return link.call('PUT', `${at}/queue`, { ...told(gone), ...more }).catch(() => {}) // the server can be away just then
  }

  async function work(text) {
    const mine = run
    session.heard.push(text)
    await add('user', text)
    await is('working')
    await sleep(pace)
    await gate?.open
    if (mine !== run) return // its chat went on with another session meanwhile
    await add('assistant', session.answersWith(questionIn(text)))
    await is('idle')
    next()
  }

  function next() {
    turn = null
    if (session.paused || session.cards.length === 0) return
    const { id, text } = session.cards.shift()
    turn = work(text)
    void tells([{ id, fate: 'in' }])
  }

  // ----- what its owner does -----

  /** They speak with it themselves. */
  function ownerSays(text) {
    return takes(text)
  }

  /** They say something while the agent is at work, and it hears that in the middle. */
  function alsoSays(text) {
    return add('user', text)
  }

  /** They write something that waits in the queue, whatever the agent is at. */
  function queues(text) {
    session.cards.push({ id: `${1_798_000_000_000 + ++count}-a`, text })
  }

  /** From now on it is at work until `goesOn`. */
  function holds() {
    let open = () => {}
    gate = { open: new Promise((resolve) => { open = resolve }), release: () => open() }
  }

  function goesOn() {
    gate?.release()
    gate = null
  }

  /** `/clear`: the chat goes on with another session, and this one is closed. What it was at is not answered, and what waited is gone. */
  async function clears() {
    run++
    turn = null
    session.isClosed = true
    session.cards = []
    await tells([], { cleared: true })
    await is('closed')
  }

  async function opens() {
    session.isClosed = false
    await is('idle')
  }

  /** The owner stops the agent: what others say waits until they have it go on. */
  async function stops() {
    session.paused = 'stopped'
    await tells([])
  }

  async function continues() {
    session.paused = null
    if (!turn) next() // what waits there goes before what the server brings by that
    await tells([])
  }

  async function withdraws(id) {
    session.cards = session.cards.filter((card) => card.id !== id)
    await tells([{ id, fate: 'withdrawn' }])
  }

  /** It wants to do something, and asks its owner: `command`. */
  async function waitsForOwner(command) {
    session.isWaiting = true
    const after = last
    const item = itemOf('assistant', '要跑一条命令')
    item.blocks.push({ t: 'use', id: `step ${item.id}`, name: 'Bash', input: { command, description: '跑一下' } })
    await link.call('POST', `${at}/items`, { hostId, changes: [{ item, after, reset: false }] })
    await is('waiting')
  }

  // ----- a copy of it -----

  async function copy({ from, text, recent = [] }) {
    session.copies.push({ from, text, recent })
    await sleep(pace)
    await gate?.open
    return { text: session.answersWith(questionIn(text)), uses: [] }
  }
}
