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
import { SAYS, short } from './words.mjs'

/** Feishu puts the card there that a press is answered with, and only after that another one can take its place. */
const SETTLED = 1_000
const words = (content, type = 'success') => ({ toast: { type, content } })
const shows = (message, more = {}) => ({ ...more, card: { type: 'raw', data: message.content } })

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, people: ReturnType<typeof import('./people.mjs').createPeople>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>, outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>,
 *   consents: ReturnType<typeof import('./consents.mjs').createConsents>, choosing: ReturnType<typeof import('./choosing.mjs').createChoosing>, bringing: ReturnType<typeof import('./bringing.mjs').createBringing>, wrongs: ReturnType<typeof import('./wrongs.mjs').createWrongs>, approvals: ReturnType<typeof import('./approvals.mjs').createApprovals>, log: (line: string) => void }} server
 */
export function createPresses({ store, records, people, answers, outbox, consents, choosing, bringing, wrongs, approvals, log }) {
  /** What each kind of button does. `at`: the press; `member`: who pressed, if the bot knows them as one of the team. */
  const DOES = { wrong, wrongSaid, back, let: letIn, choose, swap, later, now, drop, apart, approve, notMe }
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

  // ----- an answer was wrong -----

  function wrong({ ask }) {
    if (!ask.answer) return words('这一句已经作废了', 'warning')
    return ask.wrong ? shows(answers.cardOf(ask), words('已经转过去了', 'info')) : shows(answers.cardOf(ask, { isAsking: true }))
  }

  async function wrongSaid({ bot, ask, said, openId, chatId }) {
    const { name } = await people.whoIs(bot.id, openId, chatId)
    const known = wrongs.report(ask, name, said)
    return known ? shows(answers.cardOf(known), words(`转给 ${known.toName} 了`)) : words('写一句实际是怎样的', 'warning')
  }

  /** That it was sent is said once Feishu has it; when it does not get there, they can press again. */
  function back({ bot, ask, member, said, messageId, chatId }) {
    if (!member) return words(SAYS.whoAreYou, 'warning')
    wrongs.keepBack(member, ask, said)
    const became = (how) => outbox.quietly(() => outbox.change(bot.id, chatId, messageId, wrongs.cardFor(ask, how)))
    void Promise.all([wrongs.bringBack(ask).then(() => ({ isOver: `你回了：${said}` }), ({ message }) => ({ why: message })), sleep(SETTLED)]).then(([how]) => became(how))
    return shows(wrongs.cardFor(ask, { isOver: `正在发：${said}` }), words('收到，正在发', 'info'))
  }

  // ----- the owner's yes -----

  async function letIn({ ask, member, value }) {
    if (!member) return words(SAYS.whoAreYou, 'warning')
    await consents.decide(member, ask, { how: value.how, ...(value.session && { key: String(value.session) }) })
    const said = { always: `以后 ${ask.name} 都能直接问。`, once: `只答 ${ask.name} 这一次。`, no: `没理 ${ask.name}。` }[value.how]
    return shows(note(`${ask.name}：“${short(ask.words, 80)}”\n${said}`), words(said))
  }

  async function approve({ member, value }) {
    if (!member) return words(SAYS.whoAreYou, 'warning')
    return words(await approvals.answer(member, String(value.key), value.yes === true))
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
    const isWaiting = ask && ask.userId === member.id && ['off', 'stale', 'failed'].includes(ask.how)
    if (isWaiting) records.changeAsk(ask.id, { how: 'held' })
    choosing.askToChoose(place, SAYS.chooseOther, { thread: value.thread ?? null, held: isWaiting ? ask.id : null, once: id && `swap ${id}` })
    return undefined
  }

  function later({ ask, openId }) {
    if (ask.openId !== openId) return words('只有问的人能按', 'warning')
    bringing.bringLater(ask)
    return shows(note(SAYS.willBring(ask.toName)))
  }

  function now({ ask, openId }) {
    if (ask.openId !== openId) return words('只有问的人能按', 'warning')
    void unwaited(log, () => bringing.bringAgain(ask).catch(({ message }) => answers.sayTo(ask, message)))
    return shows(note('正在送……'))
  }

  /** What it leads to takes a while: only whether it can be is waited for. */
  function apart({ ask, openId, member }) {
    if (ask.openId !== openId) return words('只有问的人能按', 'warning')
    if (!member) return words(SAYS.whoAreYou, 'warning')
    void unwaited(log, () => bringing.bringApart(ask, member).catch(({ message }) => answers.sayTo(ask, message)))
    return shows(note(SAYS.apart))
  }

  function drop({ ask, openId }) {
    if (ask.openId !== openId) return words('只有问的人能按', 'warning')
    records.changeAsk(ask.id, { how: 'left', why: '他说不用了' })
    return shows(note('好，不送了。'))
  }

  /** The bot took somebody for a member of the team, or was about to, and they are not. `value.user`: which one the card spoke of. */
  function notMe({ bot, openId, value }) {
    const user = store.findUser(String(value.user ?? ''))
    if (!user) return words('好的', 'info')
    people.partFrom(bot, openId, user.id)
    return shows(note(`好，不把你当成 ${user.name} 了，以后也不会自己再连。${SAYS.ifInTeam}`))
  }
}
