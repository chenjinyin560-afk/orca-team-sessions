/** Reads what Feishu says that somebody wrote or pressed, and nothing more than what is said there. */

/** What has no words in it. */
const NO_WORDS = new Set(['image', 'file', 'audio', 'media', 'sticker', 'share_chat', 'share_user', 'location', 'video_chat'])
const MOST_WORDS = 10_000

const parsed = (json) => {
  try {
    return Object(JSON.parse(json))
  } catch {
    return {}
  }
}

/**
 * The words of a message, with the names of those who are called in it, and without that of the bot. A name stands there as
 * a mark, `@_user_1`, which is not to be mistaken for the beginning of `@_user_10`.
 * @param {{ type: string, content: string, mentions?: { key: string, name?: string, id?: string | { open_id?: string } }[] }} message
 * @param {string | null} [botOpenId]
 * @returns {string | null} null where there are none, as in a picture
 */
export function wordsIn({ type, content, mentions = [] }, botOpenId = null) {
  if (NO_WORDS.has(type)) return null
  const said = parsed(content)
  const text = type === 'text' ? said.text : type === 'post' ? postIn(said) : type === 'interactive' ? cardIn(said) : ''
  if (typeof text !== 'string') return null
  const names = new Map(mentions.map(({ key, name, id }) => [key, idOf(id) === botOpenId ? '' : `@${name ?? ''}`]))
  const words = text.replace(/@_user_\d+|@_all/g, (mark) => names.get(mark) ?? (mark === '@_all' ? '@所有人' : ''))
  return words.replace(/[^\S\n]+/g, ' ').trim().slice(0, MOST_WORDS) || null
}

const idOf = (id) => (typeof id === 'string' ? id : id?.open_id)

/** A message with a title and paragraphs. It can be there once for each language. */
function postIn(said) {
  const post = Array.isArray(said.content) ? said : Object.values(said).find((one) => Array.isArray(one?.content)) ?? {}
  const lines = (post.content ?? []).map((line) => (Array.isArray(line) ? line.map(pieceIn).join('') : ''))
  return [post.title, ...lines].filter(Boolean).join('\n')
}
const pieceIn = ({ tag, text = '', href, user_id: mark } = {}) => (tag === 'at' ? `${mark} ` : tag === 'a' && href && href !== text ? `${text}（${href}）` : text)

/** Of a card, Feishu gives back only some of its words. */
function cardIn(said) {
  const words = []
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk)
    else if (value !== null && typeof value === 'object') {
      if (typeof value.text === 'string') words.push(value.text)
      else if (typeof value.content === 'string') words.push(value.content)
      Object.values(value).filter((one) => typeof one === 'object').forEach(walk)
    }
  }
  walk(said)
  return words.join('\n')
}

/**
 * @param {object} event as the long connection gives it
 * `company`: whose app the bot is, by Feishu's name for it.
 * @returns {{ company: string | null, messageId: string, chatId: string, isGroup: boolean, threadId: string | null, quotes: string | null, openId: string, isPerson: boolean, isExternal: boolean, at: number,
 *   type: string, content: string, mentions: object[], calls: (openId: string | null) => boolean } | null} `quotes`: the message that it answers. `calls`: whether somebody is called by name in it
 */
export function messageIn({ message, sender, tenant_key: company }) {
  if (!message?.message_id || !message.chat_id || !sender?.sender_id?.open_id) return null
  const mentions = Array.isArray(message.mentions) ? message.mentions : []
  return {
    company: company ?? null, messageId: message.message_id, chatId: message.chat_id, isGroup: message.chat_type !== 'p2p', threadId: message.thread_id ?? null, quotes: message.parent_id ?? null,
    openId: sender.sender_id.open_id, isPerson: sender.sender_type === undefined || sender.sender_type === 'user', isExternal: Boolean(company && sender.tenant_key && sender.tenant_key !== company),
    at: Number(message.create_time) || 0, type: String(message.message_type ?? ''), content: String(message.content ?? ''), mentions,
    calls: (openId) => mentions.some(({ id }) => idOf(id) === openId)
  }
}

/** A press on a button of a card. `said`: what was written into the field beside it. */
export function pressIn({ event_id: id, operator, action, context, open_message_id: messageId, open_chat_id: chatId }) {
  const value = typeof action?.value === 'string' ? parsed(action.value) : action?.value
  if (!operator?.open_id || !value?.do) return null
  return { id: String(id ?? ''), openId: operator.open_id, value, said: String(action.form_value?.said ?? '').trim(), messageId: context?.open_message_id ?? messageId ?? null, chatId: context?.open_chat_id ?? chatId ?? null }
}
