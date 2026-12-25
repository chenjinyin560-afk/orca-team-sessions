/**
 * What the Orca of whoever answers is asked for: to give a question to one of their Orca Bots and bring back what it says,
 * and to begin a new session with a question. Both are done by the plugin there (`src/feishu/bot/`), so that Orca has to be open.
 */
import { SAYS } from './words.mjs'

/** A Bot can be at a question for a while; the plugin gives up a moment before this. */
const BOT_LIMIT = 10 * 60_000
/** An agent is started, and what was said to it is brought to this server. */
const BEGIN_LIMIT = 4 * 60_000
/** Somebody waits for the list, with Feishu open. */
const SESSIONS_LIMIT = 8_000
const MOST_ANSWER = 20_000

/** @param {{ live: import('../../live.mjs').Live, records: ReturnType<typeof import('./records.mjs').createRecords> }} server */
export function createOwnersOrca({ live, records }) {
  /** Chat of a Bot, by where it is spoken with -> when it is through with the last question. Asked two at once, it answers both together, and nobody could say which words are for whom. */
  const turns = new Map()
  return { isThere, askBot, begin, sessions }

  function isThere(ownerId) {
    return live.isOpen(`user:${ownerId}`)
  }

  /**
   * Another computer of theirs is only asked where the first one has surely not begun: it says so (`BegunError` in src/worker/begun.ts).
   * @param {() => void} mayStart asked right before it is done there; throws when it is not to be done any more
   */
  function call(ownerId, method, params, timeout, mayStart) {
    return live.call(`user:${ownerId}`, method, params, { timeout, mayStart, words: { notStarted: '没有送到', unsure: '不确定送到没有' } })
  }

  /**
   * Each topic is a chat of its own of the Bot, and so is each place without topics: what is said in one is not known in
   * another. The first question of a topic begins the chat, and the next one waits until the one before has its answer.
   * @param {object} ask @param {import('./answerers.mjs').Answerer} answerer @param {string} title what a new chat is called @param {() => void} mayStart see `call`
   * @returns {Promise<{ text: string, uses: object[] }>}
   */
  function askBot(ask, answerer, title, mayStart) {
    const chat = `${ask.placeId} ${ask.threadId ?? ''} ${answerer.key}`
    const mine = (turns.get(chat) ?? Promise.resolve()).then(() => askNow(ask, answerer, title, mayStart))
    const over = mine.then(() => {}, () => {}).then(() => {
      if (turns.get(chat) === over) turns.delete(chat)
    })
    turns.set(chat, over)
    return mine
  }

  async function askNow(ask, { botId, key, owner, ownerId }, title, mayStart) {
    const chat = records.chatFor(ask.placeId, ask.threadId, key) ?? null
    const said = await call(ownerId, 'feishu.bot.askOrcaBot', { bot: botId, chat, title, text: ask.brought }, BOT_LIMIT, mayStart).catch((error) => {
      if (/不认识 feishu\./.test(error.message)) throw Object.assign(new Error(`${owner} 的插件还是旧版，不会问 Orca Bot。请他更新插件`), { code: 'old_program' })
      throw error
    })
    if (said?.chat) {
      const { threadId, threadMade, placeId } = records.changeAsk(ask.id, { orcaChat: String(said.chat) })
      // In a place where every answer begins a topic, the chat belongs to that one, which the answer makes: see `keepTopic` in answers.mjs.
      const thread = threadId ?? threadMade
      const { reply, hasTopics } = records.place(placeId) ?? {}
      if (thread || reply === 'quote' || !hasTopics) records.keepChat(placeId, thread, key, String(said.chat))
    }
    const text = String(said?.text ?? '').trim().slice(0, MOST_ANSWER)
    if (!text) throw Object.assign(new Error(SAYS.noAnswer(owner)), { code: 'failed' })
    return { text, uses: Array.isArray(said.uses) ? said.uses.map(({ name }) => ({ name: String(name) })) : [] }
  }

  /** Their own sessions as their Orca lists them, the last used first: for them alone, to choose from, and kept nowhere here. @returns {Promise<{ hostId: string, sourceId: string, title: string, state: string }[] | null>} null while their Orca does not say it */
  async function sessions(ownerId) {
    const said = isThere(ownerId) ? await call(ownerId, 'feishu.bot.sessions', {}, SESSIONS_LIMIT).catch(() => null) : null
    return Array.isArray(said) ? said.map(({ hostId, sourceId, title, state }) => ({ hostId: String(hostId), sourceId: String(sourceId), title: String(title ?? ''), state: String(state ?? '') })) : null
  }

  /**
   * Begins a session with a question as its first words. It stays on its owner's computer, as every session that they have not shared.
   * @param {() => void} mayStart see `call`
   * @returns {Promise<{ host: string, session: string }>} which one it is there
   */
  async function begin(ownerId, owner, { title, text }, mayStart) {
    const said = await call(ownerId, 'feishu.bot.begin', { title, text }, BEGIN_LIMIT, mayStart).catch((error) => {
      if (/不认识 feishu\./.test(error.message)) throw Object.assign(new Error(`${owner} 的插件还是旧版，不会新开会话。请他更新插件，或者接一个已有的`), { code: 'old_program' })
      throw error
    })
    // One from before shares it for that, which nobody has asked for: what it began is not used.
    if (said?.sharedId) throw Object.assign(new Error(`${owner} 的插件还是旧版，新开的会话接不上。请他更新插件，或者接一个已有的`), { code: 'old_program' })
    if (!said?.hostId || !said.sourceId) throw Object.assign(new Error('没有开成新的会话'), { code: 'failed' })
    return { host: String(said.hostId), session: String(said.sourceId) }
  }
}
