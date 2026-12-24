/**
 * Says something in a group by itself, for the part of the server that follows the iterations: what changed there. What is
 * about the same thing in the same group is put together, so that nobody gets a message for each ticket, and a group never
 * gets more than a few in a minute, however much changes. And says what a member wants said there, once they pressed for it.
 */
import { createHash } from 'node:crypto'
import { now } from '../clock.mjs'
import { readable, Refusal } from '../http.mjs'
import { card, markdown, note } from './bot/cards.mjs'
import { clockWords } from './bot/words.mjs'

/** For so long after a message, what is about the same waits for the next one. */
const TOGETHER = 5 * 60_000
/** So many messages in a group within a minute, and so many lines in one. */
const [MOST_A_MINUTE, MOST_LINES] = [4, 20]
const MINUTE = 60_000
/** For so long, the same words of the same person in the same group are the same message: Feishu keeps to it as long, too. */
const SAME = 60 * MINUTE
const MOST_SAID = 2_000

/** Signs that Feishu's Markdown would read something into: these are plain words. */
const plainly = (text) => String(text).replace(/\s+/g, ' ').trim().replace(/[&<>*_~`[\]]/g, (sign) => `&#${sign.codePointAt(0)};`)
const isAddress = (link) => /^https?:\/\/[^\s()]+$/.test(link ?? '')

/** What was not said. `code`: `not_in_group`, `no_bot`, `external`, `not_sent`, or `unsure` where it may stand there all the same; the message is for people to read. */
class NotTold extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/**
 * @typedef {{ chat: string, by?: string, about: string, link?: string }} Target `chat`: the group, as `groups` gives it. `by`: the member who
 *   wants it to be told. `about`: what stands over the lines, as the name of the iteration. `link`: where to see more
 * @typedef {{ text: string, link?: string }} Line plain words
 *
 * @param {{ records: ReturnType<typeof import('./bot/records.mjs').createRecords>, places: ReturnType<typeof import('./bot/places.mjs').createPlaces>, outbox: ReturnType<typeof import('./bot/outbox.mjs').createOutbox>, clientOf: (botId: string) => any }} server
 */
export function createTell({ records, places, outbox, clientOf }) {
  /** Group and what it is about -> what waits to be said there, and when the last message about it went out. */
  const waiting = new Map()
  /** Group -> when messages went out within the last minute. */
  const lately = new Map()
  /** What a person said -> when, and whether it got there. */
  const said = new Map()
  return { tell, groups, bringWaiting, sayFor }

  /** The groups that something can be told in; of those, the one with this `chat`. @param {string} [chat] @returns {{ chat: string, name: string, people: number, bot: { id: string, name: string } }[]} */
  function groups(chat) {
    return records.bots().filter(({ isOn }) => isOn).flatMap(({ id, name }) => records.placesOf(id).filter(({ kind, isExternal }) => kind === 'group' && isExternal === false)
      .filter((place) => !chat || place.chatId === chat)
      .map((place) => ({ chat: place.chatId, name: place.name, people: place.people, bot: { id, name } })))
  }

  /**
   * @param {Target} target @param {Line[]} lines
   * @returns {Promise<void>} done once they stand in the group. What still waits when this server ends was not said
   */
  async function tell(target, lines) {
    speaker(target.chat)
    if (lines.length === 0) return
    const key = `${target.chat} ${target.about}`
    const one = waiting.get(key) ?? { target, lines: [], waiters: [], last: 0 }
    waiting.set(key, one)
    one.target = target
    one.lines.push(...lines)
    const told = new Promise((resolve, reject) => one.waiters.push({ resolve, reject }))
    bringWaiting()
    await told
  }

  /**
   * A member says something in a group themselves, by the bot: they have seen the words and pressed for it. It goes out at
   * once, by itself, with their name before it. Asked for again with the very same words, it is there once; other words
   * about the same thing are another message.
   * @param {{ id: string, name: string }} user @param {{ chat: string, about: string, text: string, link?: string }} what
   * @returns {Promise<{ name: string, isNew: boolean }>} the group. `isNew`: false when it stood there already
   */
  async function sayFor(user, { chat, about, text, link }) {
    const words = readable(text).trim()
    if (!words) throw new Refusal(400, 'bad_input', '还没有写字')
    if ([...words].length > MOST_SAID) throw new Refusal(400, 'bad_input', `太长了，最多 ${MOST_SAID} 个字`)
    if (link && !isAddress(link)) throw new Refusal(400, 'bad_input', '链接不对，要以 http:// 或 https:// 开头')
    for (const [key, { at }] of said) if (now() - at > SAME) said.delete(key)
    const key = createHash('sha256').update(JSON.stringify([user.id, chat, about, words, link ?? ''])).digest('hex').slice(0, 40)
    const before = said.get(key)
    if (before) return { ...await before.sent, isNew: false }
    const sent = sayOnce(user, chat, words, link, key)
    said.set(key, { at: now(), sent })
    return { ...await sent.catch((error) => {
      said.delete(key) // it may be tried again
      throw error
    }), isNew: true }
  }

  async function sayOnce(user, chat, words, link, once) {
    try {
      const bot = speaker(chat)
      const { name } = await inside(bot, chat)
      const whole = `${user.name}：${words}`
      await outbox.say({ botId: bot.id, chatId: chat }, note(link ? `${whole}\n[打开链接](${link})` : whole), { once, still: () => inside(bot, chat), text: whole }).catch(notSent)
      return { name }
    } catch (error) {
      throw error instanceof NotTold ? new Refusal(409, error.code, error.message) : error
    }
  }

  /** The group, as long as nobody of another company reads what is said there. */
  async function inside(bot, chat) {
    const place = await places.lookAgain(records.group(bot.id, chat))
    if (!place) throw new NotTold('not_in_group', '机器人不在这个群里。在飞书里把它拉进去')
    if (place.isExternal) throw new NotTold('external', '这个群里有公司外面的人，机器人不在那里说')
    if (place.isExternal === null) throw new NotTold('not_sent', '没有发出去：现在问不到这个群里有没有公司外面的人，过一会儿再试')
    return place
  }

  function notSent(error) {
    if (error instanceof NotTold) throw error
    const { kind, message, isUnheard } = error
    if (isUnheard) throw new NotTold('unsure', `不确定发出去没有，先到群里看一眼：${message}`)
    if (kind === 'notThere') throw new NotTold('not_in_group', '机器人不在这个群里。在飞书里把它拉进去')
    throw new NotTold('not_sent', `没有发出去：${message}`)
  }

  /** The bot that speaks there: one that is in the group, turned on, and connected. */
  function speaker(chat) {
    const bots = records.bots().filter(({ isOn }) => isOn)
    if (bots.length === 0) throw new NotTold('no_bot', '还没有飞书机器人。在“飞书 → 机器人”里建一个')
    const there = bots.filter(({ id }) => records.group(id, chat))
    if (there.length === 0) throw new NotTold('not_in_group', '机器人不在这个群里。在飞书里把它拉进去')
    return there.find(({ id }) => clientOf(id)) ?? there[0]
  }

  /** Also from time to time: what has waited long enough. */
  function bringWaiting() {
    for (const [key, one] of waiting) {
      if (one.lines.length === 0) {
        if (now() - one.last > TOGETHER) waiting.delete(key)
        continue
      }
      const times = (lately.get(one.target.chat) ?? []).filter((at) => now() - at < MINUTE)
      if (now() - one.last < TOGETHER || times.length >= MOST_A_MINUTE) continue
      lately.set(one.target.chat, [...times, now()])
      one.last = now()
      const [lines, waiters] = [one.lines.splice(0), one.waiters.splice(0)]
      void bring(one.target, lines).then(() => waiters.forEach(({ resolve }) => resolve()), (error) => waiters.forEach(({ reject }) => reject(error)))
    }
  }

  async function bring(target, lines) {
    const bot = speaker(target.chat)
    const shown = lines.slice(0, MOST_LINES).map(({ text, link }) => (isAddress(link) ? `[${plainly(text)}](${link})` : plainly(text)))
    const left = lines.length - shown.length
    const words = [`**${plainly(target.about)} · ${clockWords(now(), now())}**`, ...shown, ...(left > 0 ? [`还有 ${left} 条`] : []), ...(isAddress(target.link) ? [`[在飞书项目里看](${target.link})`] : [])]
    const message = card({ elements: [markdown(words.join('\n'))], summary: `${target.about}：${lines[0].text}` })
    await outbox.say({ botId: bot.id, chatId: target.chat }, message, { still: () => inside(bot, target.chat), text: lines.map(({ text }) => text).join('\n') }).catch(notSent)
  }
}
