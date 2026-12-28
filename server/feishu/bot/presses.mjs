/**
 * What a press on a button of a card leads to. Feishu waits three seconds for the answer, which can be a few words that
 * show for a moment, and another card in the place of the one that was pressed. Whatever takes longer goes on by itself.
 *
 * A card in a group can be pressed by everybody there, and one can be passed on: so who pressed is looked at each time,
 * and never what the card was made for.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { unwaited } from '../../unasked.mjs'
import { button, note } from './cards.mjs'
import { pressIn } from './reading.mjs'
import { SAYS } from './words.mjs'

/** Feishu puts the card there that a press is answered with, and only after that another one can take its place. */
const SETTLED = 1_000
const words = (content, type = 'success') => ({ toast: { type, content } })
const shows = (message, more = {}) => ({ ...more, card: { type: 'raw', data: message.content } })

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, people: ReturnType<typeof import('./people.mjs').createPeople>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>,
 *   choosing: ReturnType<typeof import('./choosing.mjs').createChoosing>, bringing: ReturnType<typeof import('./bringing.mjs').createBringing>, log: (line: string) => void }} server
 */
export function createPresses({ store, records, people, answers, choosing, bringing, log }) {
  /** What each kind of button does. `at`: the press; `member`: who pressed, if the bot knows them as one of the team. */
  const DOES = { let: letIn, choose, swap, now, later: now, apart, notMe } // `later`: on a card of before
  return { press }

  /** @param {object} bot @param {object} event as Feishu gives it @returns {Promise<object | undefined>} what Feishu is to show */
  async function press(bot, event) {
    const at = pressIn(event)
    if (!at || !Object.hasOwn(DOES, at.value.do)) return undefined
    try {
      const ask = at.value.ask ? records.ask(at.value.ask) : null
      if (at.value.ask && ask?.botId !== bot.id) return words('这一句太久以前了，找不到了', 'warning')
      return await DOES[at.value.do]({ ...at, bot, ask, member: memberFor(bot, at.openId) })
    } catch (error) {
      if (!error.status) log(`飞书里按了一下，没有做成：${error.stack}`)
      return words(error.status ? error.message : '没有做成，再按一次', 'error')
    }
  }

  function memberFor(bot, openId) {
    const userId = records.person(bot.id, openId)?.userId
    const user = userId && store.findUser(userId)
    return user && !user.leftAt ? { id: user.id, name: user.name } : null
  }

  /** On a card of before, which asked its owner for a yes. */
  function letIn() {
    return words('不用再点头了：谁问都直接答', 'info')
  }

  // ----- in one's own private chat -----

  async function choose({ bot, member, value }) {
    const place = member && records.ownOfUser(bot.id, member.id)
    if (!place) return words(SAYS.whoAreYou, 'warning')
    const said = await choosing.choose(member, place, value)
    return shows(note(said, button('换会话', { do: 'swap', ...(value.thread && { thread: value.thread }) }, 'text')))
  }

  /** `ask`: a question that was not brought, and is to go to the one that is chosen now. */
  function swap({ id, bot, ask, member, value }) {
    const place = member && records.ownOfUser(bot.id, member.id)
    if (!place) return words(SAYS.whoAreYou, 'warning')
    const more = value.from ? choosing.moreChoices(place, { thread: value.thread ?? null, held: ask?.id ?? null, from: Number(value.from) || 0 }) : null
    if (more) return shows(more)
    const isWaiting = ask && ask.userId === member.id && ['off', 'failed', 'held'].includes(ask.how)
    if (isWaiting) records.changeAsk(ask.id, { how: 'held' })
    choosing.askToChoose(place, SAYS.chooseOther, { thread: value.thread ?? null, held: isWaiting ? ask.id : null, once: id && `swap ${id}` })
    return undefined
  }

  /** What becomes of it takes the place of the card that was pressed. */
  function now({ ask, openId, messageId }) {
    if (ask.openId !== openId) return words('只有问的人能按', 'warning')
    void unwaited(log, () => sleep(SETTLED).then(() => bringing.bringAgain(ask, null, messageId)).catch(({ message }) => answers.sayTo(ask, message)))
    return shows(note('正在送……'))
  }

  /** What it leads to takes a while: only whether it can be is waited for. */
  function apart({ ask, openId, member }) {
    if (ask.openId !== openId) return words('只有问的人能按', 'warning')
    if (!member) return words(SAYS.whoAreYou, 'warning')
    void unwaited(log, () => bringing.bringApart(ask, member).catch(({ message }) => answers.sayTo(ask, message)))
    return shows(note(SAYS.apart))
  }

  /** The bot took somebody for a member of the team, or was about to, and they are not. `value.user`: which one the card spoke of. */
  function notMe({ bot, openId, value, messageId }) {
    const user = store.findUser(String(value.user ?? ''))
    if (!user) return words('好的', 'info')
    people.partFrom(bot, openId, user.id, messageId)
    return shows(note(`好，不把你当成 ${user.name} 了，以后也不会自己再连。${SAYS.ifInTeam}`))
  }
}
