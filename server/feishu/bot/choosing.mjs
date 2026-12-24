/** Who answers somebody, chosen in Feishu itself: with a card of the sessions there are, or by a word that begins a new one. */
import { Refusal } from '../../http.mjs'
import { unwaited } from '../../unasked.mjs'
import { NEW } from './answerers.mjs'
import { button, choiceCard, note } from './cards.mjs'
import { nameOf, SAYS } from './words.mjs'

const MOST_CHOICES = 5
const STATES = { working: '正在运行', waiting: '等批准', starting: '正在打开', closed: '关着，有人问会打开' }
const stateWords = ({ state, lastState }) => (lastState ? '电脑没连上' : STATES[state] ?? '停着')

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>,
 *   answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, places: ReturnType<typeof import('./places.mjs').createPlaces>, people: ReturnType<typeof import('./people.mjs').createPeople>,
 *   bringing: ReturnType<typeof import('./bringing.mjs').createBringing>, tickets: ReturnType<typeof import('../tickets.mjs').createTickets>, outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, log: (line: string) => void }} server
 */
export function createChoosing({ store, records, rules, answerers, places, people, bringing, tickets, outbox, log }) {
  return { choicesFor, askToChoose, choose, beginAnew }

  /** Those that a member may have in their private chat: the ones they may write into, the last used first. */
  function choicesFor(userId) {
    return store.listSessions({ me: userId, limit: 100 }).filter((session) => !session.ownerLeft && ['owner', 'edit'].includes(store.roleOf(userId, session)))
  }

  /** @param {{ thread?: string | null, held?: string | null, under?: string | null, once?: string }} [rest] */
  function askToChoose(place, words, { thread = null, held = null, under = null, once } = {}) {
    const current = records.placeIn(place.id, thread)?.sessionId
    const sessions = choicesFor(place.userId).slice(0, MOST_CHOICES).map((session) => ({
      id: session.id, name: `${session.ownerId === place.userId ? '' : `${session.owner} 的 `}${nameOf(session.title)}`, about: session.id === current ? '现在这个' : stateWords(session)
    }))
    const message = sessions.length > 0 ? choiceCard(words, sessions, { thread, held }) : note(`${words}\n${SAYS.noneToChoose}`, button('+ 新开一个', { do: 'choose', session: 'new', ...(thread && { thread }), ...(held && { ask: held }) }))
    void outbox.quietly(() => outbox.say({ botId: place.botId, chatId: place.chatId, openId: people.linkedOpenId(place.botId, place.userId), under, inThread: Boolean(thread) }, message, { once }))
  }

  /**
   * A member chose who answers in their private chat, or in one topic of it.
   * @param {{ id: string, name: string }} user @param {{ session: string, thread?: string, ask?: string }} chosen `session`: its id, or `new`
   * @returns {Promise<string>} what to say about it
   */
  async function choose(user, place, { session, thread, ask: held }) {
    const isNew = session === 'new'
    const answerer = answerers.find(isNew ? NEW : session, { ownerId: user.id })
    if (!answerer) throw new Refusal(404, 'not_found', '这个会话不在了，换一个')
    if (thread && !isNew) {
      if (!rules.mayTie(user, answerer, place)) throw new Refusal(403, 'forbidden', '你不能往这个会话里发话')
      records.tie(place.id, thread, { sessionId: answerer.key, sessionTitle: answerer.title, sessionOwner: answerer.owner, tiedBy: user.id })
    } else {
      if (thread) records.untie(place.id, thread)
      places.tie(user, place, answerer)
    }
    const waiting = held && records.ask(held)
    if (waiting?.how === 'held') void unwaited(log, async () => bringing.bring(waiting, records.placeIn(place.id, waiting.threadId), answerer, await people.whoIs(place.botId, waiting.openId, null)))
    return isNew ? SAYS.anew : SAYS.nowWith(answerer.title)
  }

  /**
   * From now on, somebody new answers there: of a session, a new one of this person's; of an Orca Bot, a new chat of it.
   * In a group, all that read it get another one by that: so only whoever's agent answers there can say it.
   * @returns {{ why: string } | { place: object }} why not; or the place as it is now, with whoever answers there from here on
   */
  function beginAnew(bot, { id, kind }, { user }, threadId) {
    if (!user) return { why: SAYS.whoAreYou }
    const place = records.placeIn(id, threadId)
    const answerer = places.answererAt(place)
    if (kind === 'group' && !answerer) return { why: SAYS.noSession(store.findUser(bot.madeBy)?.name ?? '建它的人', tickets.isThere()) }
    if (kind === 'group' && answerer.ownerId !== user.id) return { why: SAYS.onlyOwnerAnew(answerer.owner) }
    if (answerer?.kind === 'bot') {
      records.dropChat(id, threadId, answerer.key)
      return { place }
    }
    if (kind === 'group' && !place.hands) return { why: SAYS.newCanAct }
    if (threadId) records.untie(id, threadId)
    places.tie(user, place, answerers.find(NEW, { ownerId: user.id }), { hands: place.hands })
    return { place: records.place(id) }
  }
}
