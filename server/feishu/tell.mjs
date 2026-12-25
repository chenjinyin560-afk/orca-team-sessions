/**
 * Says something in a group by itself, for the part of the server that follows the iterations: what changed there. What is
 * about the same thing in the same group is put together, so that nobody gets a message for each ticket, and a group never
 * gets more than a few in a minute, however much changes. And says what a member wants said there, once they pressed for it.
 */
import { createHash, randomUUID } from 'node:crypto'
import { now } from '../clock.mjs'
import { readable, Refusal } from '../http.mjs'
import { card, markdown, note } from './bot/cards.mjs'
import { clockWords } from './bot/words.mjs'

/** For so long after a message, what is about the same waits for the next one. */
const TOGETHER = 5 * 60_000
/** So many messages in a group within a minute. */
const MOST_A_MINUTE = 4
const MINUTE = 60_000
/** For so long, the same words of the same person in the same group are the same message: Feishu keeps to it as long, too. */
const SAME = 60 * MINUTE
const MOST_SAID = 2_000

/** Signs that Feishu's Markdown would read something into: these are plain words. */
const plainly = (text) => String(text).replace(/\s+/g, ' ').trim().replace(/[&<>*_~`[\]]/g, (sign) => `&#${sign.codePointAt(0)};`)
/** What a group is called where somebody chooses it to have something said there: with it, that people of other companies read it, or that Feishu does not say so. */
const whoReads = ({ name, isExternal }) => `${name}${isExternal ? '（有公司外面的人）' : isExternal === null ? '（没查到有没有公司外面的人）' : ''}`
const isAddress = (link) => /^https?:\/\/[^\s()]+$/.test(link ?? '')

/** What was not said. `code`: `not_in_group`, `no_bot`, `not_yours`, `not_known`, `not_sent`, or `unsure` where it may stand there all the same; the message is for people to read. */
export class NotTold extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/** What stands in a message is not what is to be said any more: it is put together anew. */
class Changed extends Error {}

/**
 * @typedef {{ chat?: string, person?: string, bot?: string, by?: string, about: string, link?: string }} Target `chat`: the group, as `groups` gives it; or `person`:
 *   a member, in their private chat with `bot`. `bot`: the one that says it, and no other in its place; without one, whichever is in the group. `by`: the member who wants it to be told. `about`: what stands over the lines, as the name of the iteration. `link`: where to see more
 * @typedef {{ text: string, link?: string }} Line plain words
 *
 * @param {{ records: ReturnType<typeof import('./bot/records.mjs').createRecords>, places: ReturnType<typeof import('./bot/places.mjs').createPlaces>, outbox: ReturnType<typeof import('./bot/outbox.mjs').createOutbox>, people: Pick<ReturnType<typeof import('./bot/people.mjs').createPeople>, 'linkedOpenId'>, clientOf: (botId: string) => any }} server
 */
export function createTell({ records, places, outbox, people, clientOf }) {
  /** Group or person, and what it is about -> what waits to be said there, and when the last message about it went out. */
  const waiting = new Map()
  /** Group or person -> when messages went out within the last minute. */
  const lately = new Map()
  /** What a person said -> when, and whether it got there. */
  const said = new Map()
  return { tell, groups, forMember, whyNot, bringWaiting, sayFor }

  /** The groups that a bot of this member's can tell something in; of those, the one with this `chat`. @param {string} chat '' for all @param {string} userId @returns {{ chat: string, name: string, people: number, bot: { id: string, name: string } }[]} */
  function groups(chat, userId) {
    return theirs(userId).flatMap(({ id, name }) => records.placesOf(id).filter(({ kind }) => kind === 'group')
      .filter((place) => !chat || place.chatId === chat)
      .map((place) => ({ chat: place.chatId, name: whoReads(place), people: place.people, bot: { id, name } })))
  }

  /** A bot is its maker's: nobody else has it say anything. Those of a member that are on. */
  function theirs(userId) {
    return records.bots().filter(({ isOn, madeBy }) => isOn && madeBy === userId)
  }

  /** The bots of a member that are on, and which of them know them: only those can say something to them alone. @returns {{ id: string, name: string, isKnown: boolean }[]} */
  function forMember(userId) {
    return theirs(userId).map(({ id, name }) => ({ id, name, isKnown: Boolean(people.linkedOpenId(id, userId)) }))
  }

  /** Why nothing is said there now, as far as this server knows without asking Feishu; '' when nothing keeps it. @param {Target} target @returns {string} */
  function whyNot(target) {
    try {
      speaker(target)
      return ''
    } catch (error) {
      if (error instanceof NotTold) return error.message
      throw error
    }
  }

  /**
   * @param {Target} target
   * @param {() => Line[]} lines asked when it is about to be said, and right before each try, as it can have waited for a while: what is not to be said any more is not in there. What it gave last is what was said
   * @param {{ alone?: boolean }} [how] `alone`: somebody has pressed for it and waits: it is put together with nothing, and not kept for the next message
   * @returns {Promise<void>} done once they stand in the group, or there is nothing left to say. What still waits when this server ends was not said
   */
  async function tell(target, lines, { alone = false } = {}) {
    speaker(target)
    const key = `${target.chat ?? target.person} ${target.bot ?? ''} ${target.about}${alone ? ` ${randomUUID()}` : ''}`
    const one = waiting.get(key) ?? { target, waiters: [], last: 0 }
    waiting.set(key, one)
    one.target = target
    const told = new Promise((resolve, reject) => one.waiters.push({ lines, resolve, reject }))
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
      const bot = speaker({ chat, by: user.id })
      const { name } = await inside(bot, chat)
      const whole = `${user.name}：${words}`
      await outbox.say({ botId: bot.id, chatId: chat }, note(link ? `${whole}\n[打开链接](${link})` : whole), { once, still: () => inside(theOne(bot.id, chat, user.id), chat), text: whole }).catch(notSent)
      return { name }
    } catch (error) {
      throw error instanceof NotTold ? new Refusal(409, error.code, error.message) : error
    }
  }

  /** Where it is said: in the group, or alone to a member, as long as the bot knows them for the one they are. */
  async function whereTo(bot, { chat, person }) {
    if (chat) {
      await inside(bot, chat)
      return { chatId: chat }
    }
    const openId = people.linkedOpenId(bot.id, person)
    if (!openId) throw new NotTold('not_known', `「${bot.name}」认不出你了，没法私聊。在“飞书 → 机器人”里点开它，用你自己的飞书扫一次`)
    return { openId }
  }

  /** The group, as long as the bot is in it. */
  async function inside(bot, chat) {
    const place = await places.lookAgain(records.group(bot.id, chat))
    if (!place) throw new NotTold('not_in_group', '机器人不在这个群里。在飞书里把它拉进去')
    return place
  }

  function notSent(error) {
    if (error instanceof NotTold) throw error
    const { kind, message, isUnheard } = error
    if (isUnheard) throw new NotTold('unsure', `不确定发出去没有，先到群里看一眼：${message}`)
    if (kind === 'notThere') throw new NotTold('not_in_group', '机器人不在这个群里。在飞书里把它拉进去')
    throw new NotTold('not_sent', `没有发出去：${message}`)
  }

  /** The bot that speaks there: the one that was chosen, or one that is in the group, turned on, and connected. Whoever wants it said has made it. */
  function speaker({ chat, person, bot: chosen, by }) {
    if (chosen || person) return theOne(chosen, chat, by)
    const bots = theirs(by)
    if (bots.length === 0) throw new NotTold('no_bot', '你还没有飞书机器人。在“飞书 → 机器人”里建一个')
    const there = bots.filter(({ id }) => records.group(id, chat))
    if (there.length === 0) throw new NotTold('not_in_group', '你的机器人不在这个群里。在飞书里把它拉进去')
    return there.find(({ id }) => clientOf(id)) ?? there[0]
  }

  /** Whoever chose this one does not find another one speaking there: why it does not is said to them instead. */
  function theOne(id, chat, by) {
    const bot = records.bot(id)
    if (bot && bot.madeBy !== by) throw new NotTold('not_yours', '选的机器人不是你建的，已经停下，不再由它来说。换一个你自己的机器人')
    if (!bot) throw new NotTold('no_bot', '选的机器人已经删掉了，换一个')
    if (!bot.isOn) throw new NotTold('no_bot', `「${bot.name}」停着，没有说。让它重新开始，或者换一个机器人`)
    if (chat && !records.group(id, chat)) throw new NotTold('not_in_group', `「${bot.name}」不在这个群里。在飞书里把它拉进去，或者换一个群`)
    return bot
  }

  /** Also from time to time: what has waited long enough. */
  function bringWaiting() {
    for (const [key, one] of waiting) {
      if (one.waiters.length === 0) {
        if (now() - one.last > TOGETHER) waiting.delete(key)
        continue
      }
      const place = one.target.chat ?? one.target.person
      const times = (lately.get(place) ?? []).filter((at) => now() - at < MINUTE)
      if (now() - one.last < TOGETHER || times.length >= MOST_A_MINUTE) continue
      lately.set(place, [...times, now()])
      one.last = now()
      const waiters = one.waiters.splice(0)
      void bring(one.target, () => waiters.flatMap(({ lines }) => lines())).then(() => waiters.forEach(({ resolve }) => resolve()), (error) => waiters.forEach(({ reject }) => reject(error)))
    }
  }

  async function bring(target, linesNow) {
    const bot = speaker(target)
    const lines = linesNow()
    if (lines.length === 0) return undefined
    const shown = lines.map(({ text, link }) => (isAddress(link) ? `[${plainly(text)}](${link})` : plainly(text)))
    const words = [`**${plainly(target.about)} · ${clockWords(now(), now())}**`, ...shown, ...(isAddress(target.link) ? [`[在飞书项目里看](${target.link})`] : [])]
    const message = card({ elements: [markdown(words.join('\n'))], summary: `${target.about}：${lines[0].text}` })
    const to = await whereTo(bot, target)
    const still = async () => {
      await whereTo(theOne(bot.id, target.chat, target.by), target) // it can have been stopped meanwhile
      if (JSON.stringify(linesNow()) !== JSON.stringify(lines)) throw new Changed()
    }
    try {
      return await outbox.say({ botId: bot.id, ...to }, message, { still, text: lines.map(({ text }) => text).join('\n') })
    } catch (error) {
      return error instanceof Changed ? bring(target, linesNow) : notSent(error)
    }
  }
}
