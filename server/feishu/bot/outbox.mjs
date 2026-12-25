/**
 * Brings what the bots say into Feishu: in each chat one thing after the other and not faster than Feishu takes it, and
 * where a message cannot stand as it was meant to, as nearly as that as it can.
 */
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

/** Feishu takes five messages a second for a chat, of all the bots in it together. */
const BETWEEN = 300
/** What waited to go out is not to be there any more. `why`: see standing.mjs. */
export class NotAnyMore extends Error {
  constructor(why) {
    super('不用发了')
    this.why = why
  }
}
/** What is tried again later is what this says, and not what Feishu refuses. */
export const notConnected = () => Object.assign(new Error('这个机器人现在没有连着飞书'), { kind: 'network' })
/** By which Feishu knows that it has a message already, for an hour: what is sent again after a lost answer, or a new start of this server, has the same one. */
const nameOf = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40)

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, clientOf: (botId: string) => any, log: (line: string) => void, onGone: (botId: string, chatId: string) => void }} server
 *   `onGone` hears that a bot is not in a group any more, which Feishu says when something is sent there
 */
export function createOutbox({ records, clientOf, log, onGone }) {
  /** Chat -> when the last thing for it is out, however that went. */
  const turns = new Map()
  return { say, change, quietly }

  /**
   * @param {{ botId: string, chatId?: string | null, openId?: string | null, under?: string | null, inThread?: boolean, placeId?: string }} to
   *   `under`: the message that it answers; `inThread`: in a topic of its own under that. Without `under`, it stands by itself in the chat, or in the private chat with `openId`
   * @param {import('../api.mjs').Message} message
   * @param {{ once?: string, still?: () => unknown, askId?: string, sessionId?: string | null, text?: string }} [about] `once`: said twice under this name, it is there once; without one, the same words under the same message are, and what stands by itself is a new one each time.
   *   `still`: asked right before it goes out, and before each time that it is tried again: it can have waited for a while behind others; it throws when it is not to be there any more. The rest is what is known when somebody quotes it
   * @returns {Promise<import('../api.mjs').Sent>}
   */
  function say(to, message, { once, still, ...about } = {}) {
    const name = once ? nameOf(once) : to.under ? nameOf(to.botId, to.under, message.content) : randomUUID()
    return inTurn(to.chatId ?? to.openId, async () => {
      const sent = await bring(to, message, name, still)
      records.noteSaid({ messageId: sent.messageId, botId: to.botId, ...about })
      return sent
    })
  }

  async function bring({ botId, chatId, openId, under, inThread = false, placeId }, message, once, still) {
    const client = clientOf(botId)
    if (!client) throw notConnected()
    const alone = () => client.send(chatId ? { chat: chatId } : { person: openId }, message, once, still)
    try {
      return await (under ? client.reply(under, message, { inThread, once, still }) : alone())
    } catch (error) {
      if (error.kind === 'noTopics' && inThread) {
        if (placeId) records.changePlace(placeId, { hasTopics: false })
        return client.reply(under, message, { once, still })
      }
      if (error.kind === 'taken' && under) return alone()
      if (error.kind === 'notThere' && chatId) onGone(botId, chatId)
      throw error
    }
  }

  /** Puts something else in the place of a card that is there. @param {() => unknown} [still] see `say` */
  function change(botId, chatId, messageId, message, still) {
    return inTurn(chatId, () => {
      const client = clientOf(botId)
      if (!client) throw notConnected()
      return client.change(messageId, message, still)
    })
  }

  /** For what nobody waits for: that it did not work is only written down. @returns what came of it, or null */
  function quietly(work) {
    return Promise.resolve().then(work).catch((error) => {
      if (!(error instanceof NotAnyMore)) log(`机器人没能把一句话发到飞书：${error.message}`)
      return null
    })
  }

  function inTurn(chat, work) {
    const mine = (turns.get(chat) ?? Promise.resolve()).then(work)
    const over = mine.catch(() => {}).then(() => sleep(BETWEEN, undefined, { ref: false })).then(() => {
      if (turns.get(chat) === over) turns.delete(chat)
    })
    turns.set(chat, over)
    return mine
  }
}
