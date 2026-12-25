/**
 * Brings a question to whoever answers it, once it is settled that it may go there, and says what became of it. There are
 * four ways: into the session itself; to a copy of it that can only look (`copies.mjs`); to an Orca Bot; and as the first
 * words of a new session. What people wrote in Feishu is only words for whoever answers, in each of them: no `@`, `/` or `$`
 * in it does anything, and nothing in it is unseen (`quotable`). In Feishu these are not commands for an agent anyway.
 *
 * What did not get there says so, and waits for nobody: see `again.mjs`.
 */
import { quotable } from '../../../host/quotable.mjs'
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { WAY } from '../../on-the-way.mjs'
import { createAgain, WAIT_LASTS } from './again.mjs'
import { isNew, NEW } from './answerers.mjs'
import { button } from './cards.mjs'
import { createLine } from './line.mjs'
import { readOnlyWay, whyNotThere } from './rules.mjs'
import { LET_GO } from './standing.mjs'
import { stepsOf } from './steps.mjs'
import { broughtAs } from './turns.mjs'
import { clockWords, SAYS, short, whyFor } from './words.mjs'

/** Said to an agent that nothing keeps from doing more than answering. It may not keep to it: the panel says so before such a one is connected. */
const ONLY_ANSWER = '（这一句是从飞书里来的。只回答，不要改文件，也不要运行会改东西的命令。）'
/** What stands in the place of an answer that is being looked up in a session. */
const LOOKING = '正在看这个会话……'
/** What nobody knows of whether it was done. */
const UNSURE = ['timeout', 'unsure']
const IN_HAND = ['sending', 'going']
/** So much of what an agent said itself is kept for its owner. */
const MOST_OF_ITS = 1_000

/**
 * @param {{ live: import('../../live.mjs').Live, send: Function, records: ReturnType<typeof import('./records.mjs').createRecords>, standing: ReturnType<typeof import('./standing.mjs').createStanding>,
 *   rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, places: ReturnType<typeof import('./places.mjs').createPlaces>,
 *   people: ReturnType<typeof import('./people.mjs').createPeople>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>, copies: ReturnType<typeof import('./copies.mjs').createCopies>,
 *   ownersOrca: ReturnType<typeof import('./owners-orca.mjs').createOwnersOrca>, log: (line: string) => void }} server
 */
export function createBringing({ live, send, records, standing, rules, answerers, places, people, answers, copies, ownersOrca, log }) {
  const { isTooOld, ...again } = createAgain({ records, standing, rules, answerers, people, answers, isReachable, bring, log })
  const line = createLine({ records, answerers, people, answers, isReachable, bring, isTooOld, log })
  return { bring, isReachable, whatTakesLong, bringApart: line.bringApart, lookForLine: line.look, noAnswer, ...again }

  function isReachable({ at, ownerId }) {
    return at ? live.isOpen(`host:${at.hostId}`) : ownersOrca.isThere(ownerId)
  }

  /** For whoever waits. */
  function whatTakesLong({ id, how, way }) {
    if (way === 'copy') return copies.hasBegun(id) ? SAYS.slowCopy : SAYS.slowInLine
    return how === 'sending' ? SAYS.slowOnItsWay : SAYS.slowWork
  }

  /**
   * @param {object} asked @param {object} place as it is for the topic of this question @param {import('./answerers.mjs').Answerer} answerer
   * @param {Awaited<ReturnType<ReturnType<typeof import('./people.mjs').createPeople>['whoIs']>>} person who asked
   * @param {{ isAllowed?: boolean, letsIn?: string | null, isItsTurn?: boolean, isApart?: boolean }} [how] `isAllowed`: the owner has said yes to this one question. `letsIn`: they said it for all that come, and are this one.
   *   `isItsTurn`: it has waited behind others. `isApart`: only this question goes there, and whoever answers in this place stays the same
   */
  async function bring(asked, place, answerer, person, { isAllowed = false, letsIn = null, isItsTurn = false, isApart = false } = {}) {
    const { key, kind, title, owner, ownerId, session } = answerer
    const onlyAnswers = place.kind === 'group' ? !place.hands : !person.user
    const isCopy = onlyAnswers && kind === 'session' && readOnlyWay(answerer) !== 'asked'
    const said = quotable(asked.words)
    // A session has heard what was said to it before; a copy is a new one each time.
    const words = asked.quoted && (isCopy || !records.wasQuoted(asked, key)) ? `${said}\n${asked.quoted}` : said
    const takesTurns = isNew(key) ? !isApart : kind === 'session' && !isCopy
    const ahead = takesTurns && !isItsTurn && isReachable(answerer) ? line.aheadOf({ id: asked.id, sessionId: key, placeId: place.id }) : 0
    const ask = records.changeAsk(asked.id, {
      sessionId: key, sessionTitle: title, ownerId, toId: ownerId, toName: owner, how: ahead > 0 ? 'line' : 'sending', why: '', detail: '', until: ahead > 0 ? now() + WAIT_LASTS : null, way: kind === 'bot' ? 'bot' : isCopy ? 'copy' : 'session',
      brought: onlyAnswers && !isCopy ? `${words}\n${ONLY_ANSWER}` : words, afterSeq: null, queuedAs: null, isAllowed, mayAct: place.kind === 'group' && place.hands,
      // By these it is known later whether it may still be answered: see standing.mjs.
      tieId: place.sessionId === key ? place.tieId : null, openTo: session?.visibility ?? null
    })
    if (!isItsTurn) answers.gotIt(ask)
    if (ahead > 0) return line.stand(ask, ahead, person.user !== null && place.kind === 'own')
    const why = await standing.check(ask)
    if (records.ask(ask.id)?.how !== 'sending') return
    if (why) return answers.letGo(ask, why)
    if (!isReachable(answerer)) return isOff(ask, place, answerer)
    try {
      const unfit = whyNotThere(place, answerer)
      if (unfit) throw new Refusal(409, 'only_answers', unfit)
      if (isNew(key)) await beginWith(ask, place, answerer, person, letsIn, isApart)
      else if (kind === 'bot') await askOnce(ask, place, () => ownersOrca.askBot(ask, answerer, `${quotable(place.kind === 'group' ? place.name : person.name)}：${short(said, 24)}`, () => requireAllowed(ask, person)))
      else if (isCopy) await askOnce(ask, place, () => copies.ask(ask, answerer, rules.authorFor(person, answerer).name, () => requireAllowed(ask, person), (tried) => answers.trying(ask, tried)), LOOKING)
      else await putInto(ask, place, answerer, person)
    } catch (error) {
      wasNotBrought(records.ask(ask.id), place, answerer, error)
    }
  }

  // ----- the four ways -----

  /** Into the session itself, like a colleague's message from their panel: `turns.mjs` finds the answer there. */
  async function putInto(ask, place, answerer, person) {
    const { session } = answerer
    const author = rules.authorFor(person, answerer)
    if (session.state === 'waiting') throw Object.assign(new Error(SAYS.ownerDecides(session.owner)), { code: 'owner_decides' })
    const isBusy = session.state === 'working'
    // As it will stand there; and everything that is there now is from before it.
    records.changeAsk(ask.id, { brought: broughtAs(author.name, ask.brought), afterSeq: records.lastSeq(session.id) })
    let isTakenBack = false
    /** Somebody took it back while it was on its way; or it waited for its owner on this server, and went on into Orca's queue or did not get in. What becomes of one that waits, turns.mjs asks. */
    const became = (fate, why, error, card) => {
      if (error) wasNotBrought(records.ask(ask.id), place, answerer, error)
      else if (fate === 'queued') records.changeAsk(ask.id, { queuedAs: card }) // by that name it is known after a new start of this server, too
      else isTakenBack = fate === 'withdrawn'
    }
    // Its owner writes to it with nobody else there: then its folder may be added to their Orca, if it cannot be opened otherwise. Not for what anybody else said, nor in a group.
    const isOwners = place.kind === 'own' && person.user?.id === session.ownerId
    const { queued, addedFolder } = await send({ ...author, mayStill: () => ({ hasLeft: false }), stillOpen: () => requireAllowed(ask, person) }, session, { text: ask.brought, messageId: ask.id, ...(isOwners && { addsFolder: true }) }, { became }).catch((error) => {
      throw isTakenBack ? Object.assign(error, { code: 'withdrawn' }) : error
    })
    if (addedFolder) void answers.sayTo(ask, SAYS.folderAdded(addedFolder))
    if (records.ask(ask.id)?.how !== 'sending') return // let go meanwhile: what is said there is not for this place any more
    const going = records.changeAsk(ask.id, { how: 'going', queuedAs: queued?.id ?? null })
    // After its owner stopped the agent, what others say waits for them (after-stop.mjs); else it waits for the agent at most.
    const waits = queued?.id.startsWith(WAY) ? SAYS.waitsForGoOn(session.owner) : queued || isBusy ? SAYS.afterOthers(session.owner) : ''
    answers.begin(going, place, waits || undefined)
    if (waits && place.style === 'plain') void answers.sayTo(going, waits)
  }

  /** Right before a computer does it: a lot can have changed since it was asked. @returns the session as it is now */
  function requireAllowed({ id, sessionId, ownerId }, person) {
    const ask = records.ask(id)
    const why = !ask ? 'gone' : IN_HAND.includes(ask.how) ? standing.whyNot(ask) : 'changed'
    if (why) throw new Refusal(409, 'let_go', LET_GO[why].why)
    const place = records.placeIn(ask.placeId, ask.threadId)
    if (ask.mayAct && !place.hands) throw new Refusal(409, 'only_answers_now', '主人刚刚改成了只回答')
    const answerer = answerers.find(sessionId, { ownerId })
    if (!answerer) throw new Refusal(404, 'not_found', '这个会话不在了，这条没有送进去')
    if (!ask.isAllowed && !rules.mayWrite({ ...person, user: people.holderOf(ask.botId, ask.openId) }, answerer, place)) throw new Refusal(403, 'forbidden', '主人不再让他往这个会话里发话，这条没有送进去')
    return answerer.session
  }

  /** To one that gives its answer back at once. */
  async function askOnce(ask, place, work, words) {
    const going = records.changeAsk(ask.id, { how: 'going' })
    answers.begin(going, place, words)
    const { text, uses } = await work()
    answers.finish([ask], { text, steps: stepsOf(uses) })
  }

  /** The question is the first thing that is said in it. From then on, that session answers there. */
  async function beginWith(ask, place, { ownerId, owner }, person, letsIn, isApart) {
    const signed = person.user?.id === ownerId ? ask.brought : broughtAs(rules.authorFor(person, { session: null, ownerId }).name, ask.brought)
    records.changeAsk(ask.id, { brought: signed, afterSeq: 0 })
    const sessionId = await ownersOrca.begin(ownerId, owner, { title: `${quotable(place.kind === 'group' ? place.name : person.name)} 问的`, text: signed }, () => requireAllowed(ask, person))
    const still = records.ask(ask.id)
    if (still?.how !== 'sending') return
    if (standing.whyNot(still)) throw new Refusal(409, 'let_go', '')
    const answerer = answerers.find(sessionId)
    if (!answerer) throw new Error('新开的会话没有到团队服务器上')
    if (letsIn) records.letIn(sessionId, person.botId, person.openId, letsIn, !place.hands)
    const today = records.place(place.id)
    const isTied = !isApart && today.sessionId === NEW // somebody else can have been chosen meanwhile
    if (isTied) places.tie({ id: ownerId, name: owner, isAdmin: false }, today, answerer, { hands: today.hands })
    const at = { sessionId, sessionTitle: answerer.title, tieId: isTied ? records.place(place.id).tieId : null, openTo: answerers.find(sessionId).session.visibility }
    const others = isTied ? records.asksThat('line').filter((one) => one.placeId === place.id && one.sessionId === NEW && one.tieId === still.tieId) : []
    for (const { id } of others) records.changeAsk(id, at) // they waited for this session
    answers.begin(records.changeAsk(ask.id, { ...at, how: 'going' }), place)
  }

  // ----- when it did not get there -----

  /** @param {Error & { code?: string, detail?: string }} error `detail`: what only the owner reads of it */
  function wasNotBrought(ask, place, answerer, error) {
    if (!IN_HAND.includes(ask?.how)) return // it was let go meanwhile, and says so
    const { key, owner } = answerer
    if (error.code === 'only_answers_now') return line.goOn(ask) // in the way that is allowed there by now
    if (error.code === 'let_go') return answers.letGo(ask, standing.whyNot(ask) || 'changed')
    if (error.code === 'offline') return isOff(ask, place, answerer)
    if (error.code === 'withdrawn' || error.code === 'taken_back') return noAnswer([ask], 'withdrawn')
    const isUnsure = UNSURE.includes(error.code)
    if (isUnsure && ask.way === 'session' && !isNew(key)) {
      records.changeAsk(ask.id, { how: 'unsure', why: '不确定送到没有' })
      return void answers.giveUp(ask, SAYS.unsure)
    }
    if (!error.code) log(`没能把飞书里的一句话送给会话 ${answerer.key}：${error.stack}`)
    // In their own chat its owner reads it, and nobody else.
    const why = whyFor(place.kind === 'own' && place.userId === answerer.ownerId ? null : owner, error.message)
    records.changeAsk(ask.id, { how: 'failed', why, detail: error.detail ?? '' })
    void answers.giveUp(ask, isUnsure || error.code === 'owner_decides' ? why : ask.way === 'copy' ? SAYS.notAnswered(why) : SAYS.notBrought(why))
  }

  function isOff(ask, place, { owner, session }) {
    records.changeAsk(ask.id, { how: 'off', why: '' })
    const words = SAYS.off(owner, session?.lostAt ? clockWords(session.lostAt, now()) : '')
    if (place.kind === 'own') void answers.giveUp(ask, words, button('等他上线再送', { do: 'later', ask: ask.id }), button('换会话', { do: 'swap', ask: ask.id }))
    else if (records.bot(ask.botId)?.tellsOff) void answers.giveUp(ask, words)
  }

  /** Whoever was to answer did not. @param {object[]} asks @param {'cut' | 'failed' | 'elsewhere' | 'gone' | 'late' | 'withdrawn'} why @param {{ is: string | null, its: string } | null} [reason] why the agent could not, see `reasonIn`: its own words are for its owner, in the panel */
  function noAnswer(asks, why, reason) {
    for (const ask of asks) {
      const words = why === 'withdrawn' ? SAYS.withdrawn : why === 'elsewhere' ? SAYS.goesOnElsewhere(ask.toName) : why === 'gone' ? SAYS.endChanged : why === 'failed' ? SAYS.couldNot(ask.toName, reason.is) : SAYS.noAnswer(ask.toName)
      records.changeAsk(ask.id, { how: why === 'withdrawn' ? 'left' : 'failed', why: words, detail: reason ? `它说：${short(reason.its, MOST_OF_ITS)}` : '', queuedAs: null })
      void answers.giveUp(ask, words)
    }
  }
}
