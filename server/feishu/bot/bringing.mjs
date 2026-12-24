/**
 * Brings a question to whoever answers it, once it is settled that it may go there, and says what became of it. There are
 * four ways: into the session itself; to a copy of it that can only look (`copies.mjs`); to an Orca Bot; and as the first
 * words of a new session.
 *
 * Nothing is brought later by itself. What did not get there says so, and waits for nobody; only if whoever asked, or the
 * session's owner, pressed for it, it goes there once the computer is on, and not after two hours any more.
 */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { isNew, NEW } from './answerers.mjs'
import { button } from './cards.mjs'
import { createLine } from './line.mjs'
import { readOnlyWay } from './rules.mjs'
import { stepsOf } from './steps.mjs'
import { broughtAs } from './turns.mjs'
import { clockWords, SAYS, short, whyFor } from './words.mjs'

const LATER_LASTS = 2 * 3_600_000
/** Said to an agent that nothing keeps from doing more than answering. It may not keep to it: the panel says so before such a one is connected. */
const ONLY_ANSWER = '（这一句是从飞书里来的。只回答，不要改文件，也不要运行会改东西的命令。）'
/** What stands in the place of an answer that is being looked up in a session. */
const LOOKING = '正在看这个会话……'

/**
 * @param {{ live: import('../../live.mjs').Live, send: Function, records: ReturnType<typeof import('./records.mjs').createRecords>,
 *   rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, places: ReturnType<typeof import('./places.mjs').createPlaces>,
 *   people: ReturnType<typeof import('./people.mjs').createPeople>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>, copies: ReturnType<typeof import('./copies.mjs').createCopies>,
 *   ownersOrca: ReturnType<typeof import('./owners-orca.mjs').createOwnersOrca>, log: (line: string) => void }} server
 */
export function createBringing({ live, send, records, rules, answerers, places, people, answers, copies, ownersOrca, log }) {
  /** What is to be said about questions of before the server was started, once their bot is connected. */
  const unsaid = []
  const line = createLine({ records, rules, answerers, people, answers, isReachable, bring, isTooOld })
  return { bring, isReachable, bringLater, bringAgain, bringApart: line.bringApart, lookForLater, lookForLine: line.look, noAnswer, afterRestart, sayUnsaid }

  function isReachable({ session, ownerId }) {
    return session ? live.isOpen(`host:${session.hostId}`) : ownersOrca.isThere(ownerId)
  }

  /**
   * @param {object} asked @param {object} place @param {import('./answerers.mjs').Answerer} answerer
   * @param {Awaited<ReturnType<ReturnType<typeof import('./people.mjs').createPeople>['whoIs']>>} person who asked
   * @param {{ isAllowed?: boolean, letsIn?: string | null, isItsTurn?: boolean, isApart?: boolean }} [how] `isAllowed`: the owner has said yes to this one question. `letsIn`: they said it for all that come, and are this one.
   *   `isItsTurn`: it has waited behind others. `isApart`: only this question goes there, and whoever answers in this place stays the same
   */
  async function bring(asked, place, answerer, person, { isAllowed = false, letsIn = null, isItsTurn = false, isApart = false } = {}) {
    const { key, kind, title, owner, ownerId, session } = answerer
    const onlyAnswers = place.kind === 'group' ? !place.hands : !person.user
    const isCopy = place.kind === 'group' && onlyAnswers && kind === 'session' && readOnlyWay(answerer) !== 'asked'
    // A session has heard what was said to it before; a copy is a new one each time.
    const words = asked.quoted && (isCopy || !records.wasQuoted(asked, key)) ? `${asked.words}\n${asked.quoted}` : asked.words
    const ahead = session && !isCopy && !isItsTurn && isReachable(answerer) ? line.aheadOf(key, asked.id) : 0
    const ask = records.changeAsk(asked.id, {
      sessionId: key, sessionTitle: title, ownerId, toId: ownerId, toName: owner, how: ahead > 0 ? 'line' : 'sending', why: '', until: ahead > 0 ? now() + LATER_LASTS : null, way: kind === 'bot' ? 'bot' : isCopy ? 'copy' : 'session',
      brought: onlyAnswers && !isCopy ? `${words}\n${ONLY_ANSWER}` : words, afterSeq: null
    })
    if (!isItsTurn) answers.gotIt(ask)
    if (ahead > 0) return line.stand(ask, owner, ahead, person, isAllowed)
    if (!isReachable(answerer)) return isOff(ask, place, answerer)
    try {
      if (isNew(key)) await beginWith(ask, place, answerer, person, letsIn, isApart)
      else if (kind === 'bot') await askOnce(ask, place, () => ownersOrca.askBot(ask, answerer, `${place.kind === 'group' ? place.name : person.name}：${short(ask.words, 24)}`))
      else if (isCopy) await askOnce(ask, place, () => copies.ask(ask, session, rules.signedIn(person, answerer), () => requireAllowed(person, key, isAllowed)), LOOKING)
      else await putInto(ask, place, answerer, person, isAllowed)
    } catch (error) {
      wasNotBrought(records.ask(ask.id), place, answerer, error)
    }
  }

  // ----- the four ways -----

  /** Into the session itself, like a colleague's message from their panel: `turns.mjs` finds the answer there. */
  async function putInto(ask, place, answerer, person, isAllowed) {
    const { session } = answerer
    const name = rules.signedIn(person, answerer)
    if (session.state === 'waiting') throw Object.assign(new Error(SAYS.ownerDecides(session.owner)), { code: 'owner_decides' })
    const isBusy = session.state === 'working'
    // As it will stand there; and everything that is there now is from before it.
    records.changeAsk(ask.id, { brought: broughtAs(name, ask.brought), afterSeq: records.lastSeq(session.id) })
    const author = { id: person.user?.id ?? `feishu ${person.openId}`, name, mayStill: () => ({ hasLeft: false }), stillOpen: (id) => requireAllowed(person, id, isAllowed) }
    const { queued } = await send(author, session, { text: ask.brought, messageId: ask.id })
    const going = records.changeAsk(ask.id, { how: 'going' })
    // After its owner stopped the agent, what others say waits for them (after-stop.mjs); else it waits for the agent at most.
    const waits = queued?.id.startsWith('way-') ? SAYS.waitsForGoOn(session.owner) : queued || isBusy ? SAYS.afterOthers(session.owner) : ''
    answers.begin(going, place, waits || undefined)
    if (waits && place.style === 'plain') void answers.sayTo(going, waits)
  }

  /** Between a question and the moment it gets there, its author can have lost the right to it. @returns the session as it is now */
  function requireAllowed(person, sessionId, isAllowed) {
    const answerer = answerers.find(sessionId)
    if (!answerer?.session) throw new Refusal(404, 'not_found', '这个会话不在了，这条没有送进去')
    if (!isAllowed && !rules.mayWrite(person, answerer)) throw new Refusal(403, 'forbidden', '主人不再让他往这个会话里发话，这条没有送进去')
    return answerer.session
  }

  /** To one that gives its answer back at once. */
  async function askOnce(ask, place, work, words) {
    const going = records.changeAsk(ask.id, { how: 'going' })
    answers.begin(going, place, words)
    const { text, uses } = await work()
    answers.finish([records.ask(ask.id)], { text, steps: stepsOf(uses) })
  }

  /** The question is the first thing that is said in it. From then on, that session answers there. */
  async function beginWith(ask, place, { ownerId, owner }, person, letsIn, isApart) {
    const signed = person.user?.id === ownerId ? ask.brought : broughtAs(`${person.name}（飞书）`, ask.brought)
    records.changeAsk(ask.id, { brought: signed, afterSeq: 0 })
    const sessionId = await ownersOrca.begin(ownerId, owner, { title: `${place.kind === 'group' ? place.name : person.name} 问的`, text: signed })
    const answerer = answerers.find(sessionId)
    if (!answerer) throw new Error('新开的会话没有到团队服务器上')
    if (letsIn) records.letIn(sessionId, person.botId, person.openId, letsIn)
    const user = { id: ownerId, name: owner, isAdmin: false }
    if (!isApart && (place.sessionId === NEW || place.kind === 'own')) places.tie(user, records.place(place.id), answerer, { hands: place.hands })
    const going = records.changeAsk(ask.id, { sessionId, sessionTitle: answerer.title, how: 'going' })
    answers.begin(going, place)
  }

  // ----- when it did not get there -----

  /** @param {Error & { code?: string }} error */
  function wasNotBrought(ask, place, answerer, error) {
    const { owner } = answerer
    if (error.code === 'offline') return isOff(ask, place, answerer)
    if (ask.way === 'session' && ['timeout', 'unsure'].includes(error.code)) {
      records.changeAsk(ask.id, { how: 'unsure', why: '不确定送到没有' })
      return void answers.giveUp(ask, SAYS.unsure)
    }
    if (!error.code) log(`没能把飞书里的一句话送给 ${answerer.title}：${error.stack}`)
    const why = whyFor(owner, error.message)
    records.changeAsk(ask.id, { how: 'failed', why })
    void answers.giveUp(ask, error.code === 'owner_decides' ? why : SAYS.notBrought(why))
  }

  function isOff(ask, place, { owner, session }) {
    records.changeAsk(ask.id, { how: 'off', why: '' })
    const words = SAYS.off(owner, session?.lostAt ? clockWords(session.lostAt, now()) : '')
    if (place.kind === 'own') void answers.giveUp(ask, words, button('等他上线再送', { do: 'later', ask: ask.id }), button('换会话', { do: 'swap', ask: ask.id }))
    else if (records.bot(ask.botId)?.tellsOff) void answers.giveUp(ask, words)
  }

  /** Whoever was to answer did not. @param {object[]} asks @param {'cut' | 'elsewhere' | 'gone' | 'late'} why */
  function noAnswer(asks, why) {
    for (const ask of asks) {
      const words = why === 'elsewhere' ? SAYS.goesOnElsewhere(ask.toName) : why === 'gone' ? SAYS.goneFor(ask.sessionTitle).replace(/。.*$/, '。') : SAYS.noAnswer(ask.toName)
      records.changeAsk(ask.id, { how: 'failed', why: words })
      void answers.giveUp(ask, words)
    }
  }

  // ----- once more -----

  /** Somebody pressed that it is to go there once the computer is on. */
  function bringLater(ask) {
    if (!['off', 'stale'].includes(ask.how)) throw new Refusal(409, 'settled', '这一句已经处理过了')
    records.changeAsk(ask.id, { how: 'later', until: now() + LATER_LASTS })
  }

  /** Somebody pressed that it is to go there now, or to another one. @param {import('./answerers.mjs').Answerer | null} [other] whom its owner chose instead */
  async function bringAgain(ask, other = null) {
    if (!['off', 'stale', 'later', 'failed', 'held'].includes(ask.how)) throw new Refusal(409, 'settled', '这一句已经处理过了')
    const place = records.place(ask.placeId)
    const answerer = other ?? answerers.find(ask.sessionId, { title: ask.sessionTitle, ownerId: ask.ownerId })
    if (!place || !answerer) throw new Refusal(409, 'gone', '原来答它的会话不在了，换一个')
    const person = await people.whoIs(ask.botId, ask.openId, ask.chatId)
    if (!other && !rules.mayWrite(person, answerer)) throw new Refusal(403, 'forbidden', '他不能往这个会话里发话了')
    records.changeAsk(ask.id, { replyId: null, cardId: null })
    await bring(ask, place, answerer, person, { isAllowed: Boolean(other) })
  }

  /** From time to time. */
  function lookForLater() {
    for (const ask of records.asksThat('later')) {
      const answerer = answerers.find(ask.sessionId, { title: ask.sessionTitle, ownerId: ask.ownerId })
      if (answerer && ask.until >= now()) {
        if (!isReachable(answerer)) continue
        void answers.sayTo(ask, SAYS.brought)
        void bringAgain(ask).catch(({ message }) => records.changeAsk(ask.id, { how: 'failed', why: message }))
        continue
      }
      isTooOld(ask)
    }
  }

  /** What has waited for so long is not brought any more unless somebody still wants it. */
  function isTooOld(ask) {
    const hours = Math.floor((now() - ask.at) / 3_600_000)
    records.changeAsk(ask.id, { how: 'stale', why: `放了 ${hours} 个多小时，没有自己送进去` })
    if (records.place(ask.placeId)?.kind === 'own') void answers.sayTo(ask, SAYS.tooOld(hours), button('现在送', { do: 'now', ask: ask.id }, 'primary'), button('不用了', { do: 'drop', ask: ask.id }))
  }

  /** The server was started anew: of what was on its way then nobody heard how it went, and a copy or a Bot cannot be waited for any more. */
  function afterRestart() {
    for (const ask of records.asksThat('sending', 'going')) {
      if (ask.way === 'session' && ask.how === 'going') continue // its answer is still found in the session
      const isMaybeThere = ask.way === 'session' && ask.afterSeq !== null
      records.changeAsk(ask.id, isMaybeThere ? { how: 'unsure', why: '不确定送到没有' } : { how: 'failed', why: '团队服务器重启了，没有答完' })
      unsaid.push({ ask, words: isMaybeThere ? SAYS.unsure : SAYS.restarted })
    }
  }

  function sayUnsaid(botId) {
    for (const one of unsaid.filter(({ ask }) => ask.botId === botId)) {
      unsaid.splice(unsaid.indexOf(one), 1)
      void answers.giveUp(one.ask, one.words)
    }
  }
}
