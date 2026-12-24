/**
 * Brings what the bots say into Feishu: in each chat one thing after the other and not faster than Feishu takes it, and
 * where a message cannot stand as it was meant to, as nearly as that as it can.
 */
import { setTimeout as sleep } from 'node:timers/promises'

/** Feishu takes five messages a second for a chat, of all the bots in it together. */
const BETWEEN = 300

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
   * @param {{ once?: string, askId?: string, sessionId?: string | null, text?: string }} [about] `once`: said twice under this name, it is there once. The rest is what is known when somebody quotes it
   * @returns {Promise<import('../api.mjs').Sent>}
   */
  function say(to, message, { once, ...about } = {}) {
    return inTurn(to.chatId ?? to.openId, async () => {
      const sent = await bring(to, message, once)
      records.noteSaid({ messageId: sent.messageId, botId: to.botId, ...about })
      return sent
    })
  }

  async function bring({ botId, chatId, openId, under, inThread = false, placeId }, message, once) {
    const client = clientOf(botId)
    if (!client) throw new Error('这个机器人现在没有连着')
    const alone = () => client.send(chatId ? { chat: chatId } : { person: openId }, message, once)
    try {
      return await (under ? client.reply(under, message, { inThread, once }) : alone())
    } catch (error) {
      if (error.kind === 'noTopics' && inThread) {
        if (placeId) records.changePlace(placeId, { hasTopics: false })
        return client.reply(under, message, { once })
      }
      if (error.kind === 'taken' && under) return alone()
      if (error.kind === 'notThere' && chatId) onGone(botId, chatId)
      throw error
    }
  }

  /** Puts something else in the place of a card that is there. */
  function change(botId, chatId, messageId, message) {
    return inTurn(chatId, () => clientOf(botId)?.change(messageId, message))
  }

  /** For what nobody waits for: that it did not work is only written down. @returns what came of it, or null */
  function quietly(work) {
    return Promise.resolve().then(work).catch((error) => {
      log(`机器人没能把一句话发到飞书：${error.message}`)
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
