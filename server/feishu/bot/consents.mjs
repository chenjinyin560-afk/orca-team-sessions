/**
 * Somebody asks an agent whose owner has not let them in: the owner says yes, for this time or for always, or no. They are
 * asked in their panel, and in their private chat with the bot where it knows them; whichever comes first counts.
 */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { unwaited } from '../../unasked.mjs'
import { NEW } from './answerers.mjs'
import { consentCard } from './cards.mjs'
import { answersAll, whyNotThere } from './rules.mjs'
import { LET_GO } from './standing.mjs'
import { HERE_WORDS, nameOf, SAYS } from './words.mjs'

/** For how long the owner is waited for. */
const CONSENT_LASTS = 24 * 3_600_000
const HINTED_AGAIN = 24 * 3_600_000
/** So many sessions stand on the card to choose from; all of them are in the panel. */
const MOST_OFFERED = 3
/** By which the inbox knows that a question waits for its owner. */
export const askKey = ({ id }) => `feishu ask ${id}`

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>,
 *   places: ReturnType<typeof import('./places.mjs').createPlaces>, standing: ReturnType<typeof import('./standing.mjs').createStanding>, people: ReturnType<typeof import('./people.mjs').createPeople>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>,
 *   choosing: ReturnType<typeof import('./choosing.mjs').createChoosing>, bringing: ReturnType<typeof import('./bringing.mjs').createBringing>, outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, log: (line: string) => void, notes: { leave: (userId: string, note: { key: string, kind: string, text: string, quote?: string, isNews?: boolean }) => void, done: (key: string) => void } }} server
 *   `notes`: what waits for a member until they have done something about it, also while their Orca is closed
 */
export function createConsents({ store, records, rules, answerers, places, standing, people, answers, choosing, bringing, outbox, log, notes }) {
  /** Person and place -> when they were told last how a member shows who they are. */
  const hinted = new Map()
  return { askOwner, withHint, decide, lookFor }

  /** To somebody in their private chat whom the bot does not know. They may be in the team all the same: once in a while they hear how to say so. */
  function withHint(place, openId, words) {
    const key = `${place.id} ${openId}`
    if (place.kind !== 'own' || now() - (hinted.get(key) ?? 0) < HINTED_AGAIN) return words
    hinted.set(key, now())
    return `${words}\n\n${SAYS.ifInTeam}`
  }

  function leaveIt(ask, why, words) {
    records.changeAsk(ask.id, { how: 'left', why })
    notes.done(askKey(ask))
    void answers.sayTo(ask, words)
  }

  /** @param {import('./answerers.mjs').Answerer | null} answerer null: nobody knows whom to ask but whoever made the bot */
  function askOwner(bot, place, ask, answerer) {
    const owner = answerer ? { id: answerer.ownerId, name: answerer.owner } : store.findUser(bot.madeBy)
    if (!owner) return leaveIt(ask, '没有人能点头', SAYS.onlyTeam)
    // In a private chat, the last word is the one that counts.
    if (place.kind === 'own') for (const old of records.asksThat('no')) {
      if (old.placeId !== place.id) continue
      records.changeAsk(old.id, { how: 'left', why: '又问了一句，以后面那句为准' })
      notes.done(askKey(old))
    }
    const waiting = records.changeAsk(ask.id, {
      how: 'no', until: now() + CONSENT_LASTS, ownerId: owner.id, toId: owner.id, toName: owner.name,
      ...(answerer && { sessionId: answerer.key, sessionTitle: answerer.title, tieId: place.sessionId === answerer.key ? place.tieId : null, openTo: answerer.session?.visibility ?? null })
    })
    void answers.sayTo(waiting, withHint(place, ask.openId, SAYS.askedOwner(owner.name, place.kind === 'group')))
    const where = place.kind === 'group' ? `在 ${place.name}` : '私聊机器人'
    notes.leave(owner.id, { key: askKey(ask), kind: 'bot.asks', text: `${ask.name} ${where}，想问你的 AI 一句。在“飞书 → 机器人”里点头，或者在飞书里点`, quote: ask.words })
    const openId = people.linkedOpenId(bot.id, owner.id)
    if (openId) void outbox.quietly(() => outbox.say({ botId: bot.id, openId }, consentCard({ who: ask.name, where, words: ask.words, name: answerer ? nameOf(answerer.title || (answerer.kind === 'new' ? '新会话' : HERE_WORDS), 10) : null, offered: answerer ? [] : offeredTo(owner.id, place), askId: ask.id }), { once: `${ask.id} asks` }))
  }

  /** The sessions of this person that can answer somebody outside the team, the last used first. */
  function offeredTo(ownerId, place) {
    const fits = choosing.choicesFor(ownerId).filter((session) => session.ownerId === ownerId && !whyNotThere(place, answerers.find(session.id)))
    return fits.slice(0, MOST_OFFERED).map(({ id, title }) => ({ id, name: nameOf(title, 10) }))
  }

  /**
   * The owner has decided, in their panel or in Feishu.
   * @param {{ id: string, isAdmin?: boolean }} user @param {{ how: 'always' | 'once' | 'no', key?: string | null }} said `key`: whom they chose for it, if not the one it was for
   */
  async function decide(user, ask, { how, key = null }) {
    if (ask.how !== 'no') throw new Refusal(409, 'settled', '这一句已经处理过了')
    if (!rules.mayDecide(user, ask)) throw new Refusal(403, 'forbidden', '只有会话的主人能点头')
    const owner = store.findUser(user.id)
    if (how === 'no') return leaveIt(ask, '没理', SAYS.ownerSaidNo(owner.name))
    const why = standing.whyNot(ask)
    if (why) throw new Refusal(409, 'let_go', LET_GO[why].says || '机器人已经不在那里了')
    const place = records.placeIn(ask.placeId, ask.threadId)
    const answerer = answerers.find(key ?? ask.sessionId, { title: key === NEW ? '' : ask.sessionTitle, ownerId: user.id })
    if (!answerer) throw new Refusal(409, 'no_answerer', '先选一个会话来答他')
    if (answerer.ownerId !== user.id) throw new Refusal(403, 'forbidden', '只能让你自己的会话来答')
    const unfit = whyNotThere(place, answerer)
    if (unfit) throw new Refusal(409, 'only_answers', unfit)
    const person = await people.whoIs(ask.botId, ask.openId, ask.chatId)
    if (records.ask(ask.id)?.how !== 'no') throw new Refusal(409, 'settled', '这一句已经处理过了') // pressed twice, or in both places
    notes.done(askKey(ask))
    if (how === 'always') {
      if (answerer.key !== NEW) records.letIn(answerer.key, ask.botId, ask.openId, user.id, !place.hands)
      if (place.kind === 'own' && !place.userId && place.sessionId !== answerer.key) places.tie(user, place, answerer)
    }
    void unwaited(log, () => bringing.bring(ask, records.placeIn(place.id, ask.threadId), answerer, person, { isAllowed: true, letsIn: how === 'always' ? user.id : null }))
  }

  /** From time to time: an owner who has said nothing for a day; and one who has everybody in the group answered by now. */
  function lookFor() {
    for (const ask of records.asksThat('no')) {
      if (ask.until < now()) leaveIt(ask, '一天没有点头，没再等', SAYS.ownerDidNotSay(ask.toName))
      else if (!standing.whyNot(ask)) void unwaited(log, () => letThrough(ask))
    }
  }

  async function letThrough(ask) {
    const place = records.placeIn(ask.placeId, ask.threadId)
    const answerer = answerers.find(ask.sessionId, { title: ask.sessionTitle, ownerId: ask.ownerId })
    if (!answerer || !answersAll(place, answerer)) return
    const person = await people.whoIs(ask.botId, ask.openId, ask.chatId)
    if (records.ask(ask.id)?.how !== 'no') return // the owner has said something meanwhile
    notes.done(askKey(ask))
    await bringing.bring(ask, place, answerer, person)
  }
}
