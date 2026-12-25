/** Who answers somebody, chosen in Feishu itself: with a card of the sessions there are, or by a word that begins a new one. */
import { Refusal } from '../../http.mjs'
import { unwaited } from '../../unasked.mjs'
import { NEW } from './answerers.mjs'
import { choiceCard, note } from './cards.mjs'
import { nameOf, SAYS } from './words.mjs'

const MOST_CHOICES = 5
const STATES = { working: '正在运行', waiting: '等批准', starting: '正在打开', closed: '关着，有人问会打开' }
const stateWords = ({ state, lastState }) => (lastState ? '电脑没连上' : STATES[state] ?? '停着')

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, ownersOrca: ReturnType<typeof import('./owners-orca.mjs').createOwnersOrca>,
 *   answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, places: ReturnType<typeof import('./places.mjs').createPlaces>, people: ReturnType<typeof import('./people.mjs').createPeople>,
 *   bringing: ReturnType<typeof import('./bringing.mjs').createBringing>, outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, log: (line: string) => void }} server
 */
export function createChoosing({ store, records, answerers, places, people, bringing, ownersOrca, outbox, log }) {
  /** What was listed for a member last. */
  const listed = new Map()
  return { choicesFor, askToChoose, moreChoices, choose, beginAnew }

  /** A member's own sessions that this server has, the last used first. */
  function choicesFor(userId) {
    return store.listSessions({ me: userId, ownerId: userId, limit: 100 })
  }

  /** All of their own, as their Orca lists them; while that is not open, those that this server has. */
  async function listFor(userId) {
    const own = await ownersOrca.sessions(userId)
    const list = own ? { isAll: true, sessions: own.map(({ hostId, sourceId, title, state }) => ({ which: { here: { host: hostId, session: sourceId } }, sourceId, title, state })) }
      : { isAll: false, sessions: choicesFor(userId).map(({ id, sourceId, title, state, lastState }) => ({ which: { session: id }, sourceId, title, state, lastState })) }
    listed.set(userId, list)
    return list
  }

  function cardOf(place, words, { sessions, isAll }, { thread, held, from = 0 }) {
    const current = answerers.find(records.placeIn(place.id, thread)?.sessionId)?.at?.sourceId
    const shown = sessions.slice(from, from + MOST_CHOICES).map((session) => ({ which: session.which, name: nameOf(session.title), about: session.sourceId === current ? '现在这个' : stateWords(session) }))
    const over = [words, shown.length === 0 && SAYS.noneToChoose, !isAll && SAYS.onlyShared].filter(Boolean).join('\n')
    return choiceCard(over, shown, { thread, held, next: sessions.length > from + MOST_CHOICES ? from + MOST_CHOICES : 0 })
  }

  /** @param {{ thread?: string | null, held?: string | null, under?: string | null, once?: string }} [rest] */
  function askToChoose(place, words, { thread = null, held = null, under = null, once } = {}) {
    void outbox.quietly(async () => {
      const [message, openId] = [cardOf(place, words, await listFor(place.userId), { thread, held }), people.linkedOpenId(place.botId, place.userId)]
      if (!openId) return // it turned out meanwhile that they are somebody else, who is to read nothing of these sessions
      const sent = await outbox.say({ botId: place.botId, chatId: place.chatId, openId, under, inThread: Boolean(thread) }, message, { once })
      if (people.linkedOpenId(place.botId, place.userId) === openId) return records.noteCard(place.botId, openId, sent)
      await outbox.change(place.botId, sent.chatId, sent.messageId, note(SAYS.parted(store.findUser(place.userId)?.name ?? '那位同事'))) // they were parted as it went out
    })
  }

  /** The next few of those that were listed last, at once: Feishu does not wait long for the answer to a press. @returns {import('../api.mjs').Message | null} null when nothing is known of them any more */
  function moreChoices(place, { thread, held, from }) {
    const list = listed.get(place.userId)
    return list ? cardOf(place, SAYS.chooseOther, list, { thread, held, from }) : null
  }

  /**
   * A member chose who answers in their private chat, or in one topic of it.
   * @param {{ id: string, name: string }} user @param {{ session?: string, here?: { host: string, session: string }, thread?: string, ask?: string }} chosen `session`: its id, or `new`; `here`: which one of their computer
   * @returns {Promise<string>} what to say about it
   */
  async function choose(user, place, { session, here, thread, ask: held }) {
    const isNew = session === 'new'
    const answerer = here ? answerers.keep(user, { host: String(here.host), session: String(here.session) }) : answerers.choose(user, isNew ? NEW : session)
    if (!answerer) throw new Refusal(404, 'not_found', '这个会话不在了，换一个')
    if (thread) places.tieTopic(user, place, thread, answerer)
    else places.tie(user, place, answerer)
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
    if (kind === 'group' && !answerer) return { why: SAYS.noSession(store.findUser(bot.madeBy)?.name ?? '建它的人') }
    if (kind === 'group' && answerer.ownerId !== user.id) return { why: SAYS.onlyOwnerAnew(answerer.owner) }
    if (answerer?.kind === 'bot') {
      records.dropChat(id, threadId, answerer.key)
      return { place }
    }
    if (kind === 'group' && !place.canAct) return { why: SAYS.newCanAct }
    const anew = answerers.find(NEW, { ownerId: user.id })
    if (threadId) places.tieTopic(user, place, threadId, anew)
    else places.tie(user, place, anew)
    return { place: records.placeIn(id, threadId) }
  }
}
