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
 * @param {{ agent?: string, access?: object, pace?: number, isHere?: boolean, remote?: string }} [how] `agent`: as Orca calls it; `pace`: how long it is at work on one thing; `isHere`: it is only on its owner's computer until `upload`; `remote`: the repository that it is in
 */
export async function startSession({ link, hostId }, title, { agent = 'claude', access = FOR_ALL, pace = 20, isHere = false, remote = '' } = {}) {
  const name = `${String(++count).padStart(8, '0')}-2222-4333-8444-555555555555`
  const session = {
    id: '', title, sourceId: agent === 'claude' ? name : `${agent}:${name}`,
    /** All that it was told, as it stood there; and all that copies of it were asked: `{ from, text, recent }`. */
    heard: [], copies: [],
    /** With this, a copy gives no answer: as host/feishu/index.mjs says why. */
    copyFails: null,
    /** With these words its computer fails at it, and not the copy. */
    copyThrows: '',
    /** So often a copy says that it tries once more to reach its model: `{ nth, status, wait }`. */
    copyTries: [],
    /** Why it gives no answer itself, or that it tries again, as `previewOf` makes it of its file: said by its computer as long as it is only there. */
    failed: null,
    /** Whether a copy can look things up on its computer. */
    reads: true,
    /** What was said in it, as long as it is only on its owner's computer. */
    items: [],
    /** What waits in Orca's queue: `{ id, text }`. */
    cards: [],
    paused: null, isClosed: false, lacksFolder: '', isWaiting: false, state: 'idle',
    /** After `failsWith`, its program goes on saying that it is at work. */
    staysAtWork: false,
    /** What the agent says to a question; a test can have it say something else. */
    answersWith: (question) => `「${title}」答：${question}`,
    /** With this, the agent gets no answer: its program writes these words down instead. */
    failsWith: '',
    takes, copy, told, ownerSays, alsoSays, saysMore, queues, clears, opens, holds, goesOn, stops, continues, withdraws, waitsForOwner, share, is, upload, closes
  }
  let [last, nth, turn, gate, run] = [null, 0, null, null, 0]
  const about = { hostId, sourceId: session.sourceId, title, project: 'web', branch: 'main', commit: 'abcdef0', remote, version: '1' }
  let at = ''
  if (!isHere) await upload()
  return session

  async function upload(whom = access) {
    session.id = (await link.call('POST', '/api/sessions', { ...about, shared: true, access: whom })).id
    last = null
    at = `/api/sessions/${session.id}`
    await link.call('PUT', `${at}/items`, { hostId, items: [itemOf('user', '开头')], currentFrom: 0 })
    await is('idle')
  }

  function itemOf(kind, text, more = {}) {
    last = `${session.sourceId} ${++nth}`
    return { id: last, kind, at: new Date().toISOString(), blocks: [{ t: 'text', text }], ...more }
  }

  /** What its computer tells the server. While that is away it is told again until it is back, as the program on a computer does it; and nobody hears of it any more once the test is over. */
  async function tellsServer(...request) {
    for (const end = Date.now() + 30_000; Date.now() < end; await sleep(100)) {
      try {
        return await link.call(...request)
      } catch (error) {
        if (error.code !== 'unreachable') throw error
      }
    }
  }

  async function add(kind, text, more) {
    const after = last
    if (!session.id) return void session.items.push({ seq: session.items.length + 1, ...itemOf(kind, text, more) })
    await tellsServer('POST', `${at}/items`, { hostId, changes: [{ item: itemOf(kind, text, more), after, reset: false }] })
  }

  /** What its computer says that it is at; without a `state`, once more what it is, as when the computer is connected again. */
  async function is(state = session.state) {
    session.state = state
    if (session.id) await tellsServer('PUT', `${at}/state`, { hostId, state, inChat: true })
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
    if (!session.id) return Promise.resolve()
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
    if (session.failsWith) await add('assistant', session.failsWith, { failed: {} })
    else await add('assistant', session.answersWith(questionIn(text)))
    if (!session.failsWith || !session.staysAtWork) await is('idle')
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

  /** The agent says one more thing, and is still at work. */
  function saysMore(text) {
    return add('assistant', text)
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

  /** As the plugin does it: a folder that its owner's Orca does not have is added whoever wrote, and which one that was is said for them alone. */
  async function opens({ addsFolder = false } = {}) {
    const addedFolder = addsFolder && session.lacksFolder
    Object.assign(session, { isClosed: false, lacksFolder: '' })
    await is('idle')
    return addedFolder ? { addedFolder } : null
  }

  /** It is closed, and its folder, by this name, is not in its owner's Orca. */
  async function closes(lacksFolder = '') {
    Object.assign(session, { isClosed: true, lacksFolder })
    await is('closed')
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

  async function copy({ from, text, recent = [] }, claim) {
    session.copies.push({ from, text, recent })
    for (const trying of session.copyTries) await claim({ again: true, trying })
    await sleep(pace)
    await gate?.open
    if (session.copyThrows) throw new Error(session.copyThrows)
    return session.copyFails ? { failed: session.copyFails } : { text: session.answersWith(questionIn(text)), uses: [] }
  }
}
