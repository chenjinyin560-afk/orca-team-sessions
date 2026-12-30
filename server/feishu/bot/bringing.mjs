/**
 * Brings a question to whoever answers it, once it is settled that it may go there, and says what became of it. There are
 * four ways: into the session itself, whether this server has it or not (`into-here.mjs`); to a copy of it that can only look (`copies.mjs`); to an Orca Bot; and as the first
 * words of a new session. What people wrote in Feishu is only words for whoever answers, in each of them: no `@`, `/` or `$`
 * in it does anything, and nothing in it is unseen (`quotable`). In Feishu these are not commands for an agent anyway.
 *
 * What did not get there says so, and waits for nobody: see `again.mjs`.
 */
import { quotable } from '../../../host/quotable.mjs'
import { sentenceOf } from '../../../host/sentences.mjs'
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { createAgain } from './again.mjs'
import { isHere, isNew, NEW } from './answerers.mjs'
import { button, sendAgain } from './cards.mjs'
import { createLine, WAIT_LASTS } from './line.mjs'
import { readOnlyWay, whyNotThere } from './rules.mjs'
import { LET_GO } from './standing.mjs'
import { stepsOf } from './steps.mjs'
import { broughtAs } from './turns.mjs'
import { clockWords, SAYS, short, whyFor } from './words.mjs'

/** What stands in the place of an answer that is being looked up in a session. */
const LOOKING = '正在看这个会话……'
/** What nobody knows of whether it was done. */
const UNSURE = ['timeout', 'unsure']
/** Its computer typed it, and it did not get in: see `LOST` in host/not-delivered.mjs. */
const LOST = 'lost'
/** Of one of which nobody knows, the computer of the session is asked so often whether it surely did not get in, and for so long. That it did, turns.mjs sees there. */
const [LOOK_AGAIN, LOOKS_LAST] = [10_000, 15 * 60_000]
const IN_HAND = ['sending', 'going']
/** While a question was on its way into a session, that was shared, or is not any more. Nothing was put in yet, and the question goes on to where the session is now. */
const MOVED = 'moved'
const moved = () => new Refusal(409, MOVED, '会话刚刚开始共享，或者停止了共享，这条没有送进去')
/** So much of what an agent said itself is kept for its owner. */
const MOST_OF_ITS = 1_000

/**
 * @param {{ live: import('../../live.mjs').Live, send: Function, hasArrived: Function, records: ReturnType<typeof import('./records.mjs').createRecords>, standing: ReturnType<typeof import('./standing.mjs').createStanding>,
 *   rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, places: ReturnType<typeof import('./places.mjs').createPlaces>,
 *   people: ReturnType<typeof import('./people.mjs').createPeople>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>, copies: ReturnType<typeof import('./copies.mjs').createCopies>, intoHere: ReturnType<typeof import('./into-here.mjs').createIntoHere>,
 *   ownersOrca: ReturnType<typeof import('./owners-orca.mjs').createOwnersOrca>, log: (line: string) => void }} server
 */
export function createBringing({ live, send, hasArrived, records, standing, rules, answerers, places, people, answers, copies, intoHere, ownersOrca, log }) {
  const again = createAgain({ records, standing, rules, answerers, people, answers, bring })
  const line = createLine({ records, answerers, people, answers, isReachable, bring, log })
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
   * @param {{ isAllowed?: boolean, isItsTurn?: boolean, isApart?: boolean }} [how] `isAllowed`: the owner sends this one question there themselves.
   *   `isItsTurn`: it has waited behind others. `isApart`: only this question goes there, and whoever answers in this place stays the same
   */
  async function bring(asked, place, answerer, person, { isAllowed = false, isItsTurn = false, isApart = false } = {}) {
    const { key, kind, title, owner, ownerId, session } = answerer
    const isCopy = kind === 'session' && readOnlyWay(answerer) !== 'asked' && rules.howFor(person, answerer, place) !== 'into'
    const said = quotable(asked.words)
    // A session has heard what was said to it before; a copy is a new one each time.
    const words = asked.quoted && (isCopy || !records.wasQuoted(asked, key)) ? `${said}\n${asked.quoted}` : said
    const takesTurns = isNew(key) ? !isApart : kind === 'session' && !isCopy
    const ahead = takesTurns && !isItsTurn && isReachable(answerer) ? line.aheadOf({ id: asked.id, sessionId: key, placeId: place.id }) : 0
    const ask = records.changeAsk(asked.id, {
      sessionId: key, sessionTitle: title, ownerId, toName: owner, how: ahead > 0 ? 'line' : 'sending', why: '', detail: '', until: ahead > 0 ? now() + WAIT_LASTS : null, way: kind === 'bot' ? 'bot' : isCopy ? 'copy' : 'session',
      brought: words, afterSeq: null, queuedAs: null, isAllowed,
      // By these it is known later whether it may still be answered: see standing.mjs.
      tieId: place.sessionId === key ? place.tieId : null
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
      if (isNew(key)) await beginWith(ask, place, answerer, person, isApart)
      else if (kind === 'bot') await askOnce(ask, place, () => ownersOrca.askBot(ask, answerer, `${quotable(place.kind === 'group' ? place.name : person.name)}：${short(said, 24)}`, () => requireAllowed(ask, person)))
      else if (isCopy) await askOnce(ask, place, () => copies.ask(ask, answerer, rules.authorFor(person, answerer).name, () => requireAllowed(ask, person), (tried) => answers.trying(ask, tried)), LOOKING)
      else await putInto(ask, place, answerer, person, asked.how === 'unsure' && asked.way === 'session' ? { ago: now() - asked.at, ...(asked.sessionId === key && { found: { brought: asked.brought, afterSeq: asked.afterSeq } }) } : {})
    } catch (error) {
      wasNotBrought(records.ask(ask.id), place, answerer, error)
    }
  }

  // ----- the four ways -----

  /**
   * Into the session itself, like a colleague's message from their panel: `turns.mjs` finds the answer there.
   * @param {{ ago?: number, found?: { brought: string, afterSeq: number } }} first of one that may be in a session since it was asked, so many ms ago: its computer looks for it there first, also where the session goes by another name by now, as it was shared
   *   meanwhile. `found`: how it stands in this one then, and behind which number the answer is */
  async function putInto(ask, place, answerer, person, first) {
    const { session } = answerer
    if (!session) return putHere(ask, place, answerer, person, first)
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
    // A folder that has to be added to its owner's Orca first is added whoever writes. Which one it was is said where its owner writes with nobody else there, and nowhere else.
    const isOwners = place.kind === 'own' && person.user?.id === session.ownerId
    const { queued, addedFolder, repeated } = await send({ ...author, mayStill: () => ({ hasLeft: false }), stillOpen: () => requireAllowed(ask, person) }, session, { text: ask.brought, messageId: ask.id, ago: first.ago, ...(isOwners && { addsFolder: true }) }, { became }).catch((error) => {
      throw isTakenBack ? Object.assign(error, { code: 'withdrawn' }) : error
    })
    if (addedFolder) void answers.sayTo(ask, SAYS.folderAdded(addedFolder))
    if (records.ask(ask.id)?.how !== 'sending') return // let go meanwhile: what is said there is not for this place any more
    const going = records.changeAsk(ask.id, { how: 'going', queuedAs: queued?.id ?? null, ...(repeated && isStillIn(ask, answerer) && first.found) })
    // After its owner stopped the agent, what others say waits for them (until-owner.mjs); else it waits for the agent at most.
    const waits = queued?.isStopped ? SAYS.waitsForGoOn(session.owner) : queued || isBusy ? SAYS.afterOthers(session.owner) : ''
    answers.begin(going, place, waits || undefined)
    if (queued?.isStopped && place.style === 'plain') void answers.sayTo(going, waits) // for its owner to press, and it may be long; that it is at something else is no news
  }

  /** Likewise, into one that is only on its owner's computer. */
  async function putHere(ask, place, answerer, person, first) {
    const { owner, ownerId } = answerer
    const { lastSeq, state } = await intoHere.now(answerer)
    if (records.ask(ask.id)?.sessionId !== answerer.key) throw moved() // that number is the one of its computer
    if (state === 'waiting') throw Object.assign(new Error(SAYS.ownerDecides(owner)), { code: 'owner_decides' })
    const isOwners = person.user?.id === ownerId
    const from = isOwners ? '' : rules.authorFor(person, answerer).name
    records.changeAsk(ask.id, { brought: isOwners ? ask.brought : broughtAs(from, ask.brought), afterSeq: lastSeq })
    const { queued, addedFolder, repeated } = await intoHere.say(answerer, { from, text: ask.brought, messageId: ask.id, isOwners, addsFolder: isOwners && place.kind === 'own', ago: first.ago }, () => requireAllowed(ask, person))
    if (addedFolder) void answers.sayTo(ask, SAYS.folderAdded(addedFolder))
    if (records.ask(ask.id)?.how !== 'sending') return
    const waits = queued || state === 'working' ? SAYS.afterOthers(owner) : ''
    const going = records.changeAsk(ask.id, { how: 'going', ...(repeated && isStillIn(ask, answerer) && first.found) })
    answers.begin(going, place, waits || undefined)
  }

  /** Else the numbers of what is said in it are others by now, see `MOVED`. */
  const isStillIn = ({ id }, { key }) => records.ask(id).sessionId === key

  /** Right before a computer does it: a lot can have changed since it was asked. @returns the session as it is now */
  function requireAllowed({ id, sessionId, ownerId }, person) {
    const ask = records.ask(id)
    const why = !ask ? 'gone' : IN_HAND.includes(ask.how) ? standing.whyNot(ask) : 'changed'
    if (why) throw new Refusal(409, 'let_go', LET_GO[why].why)
    if (ask.way === 'session' && ask.sessionId !== sessionId) throw moved()
    const place = records.placeIn(ask.placeId, ask.threadId)
    const answerer = answerers.find(ask.sessionId, { ownerId })
    if (!answerer) throw new Refusal(404, 'not_found', '这个会话不在了，这条没有送进去')
    const how = rules.howFor({ ...person, user: people.holderOf(ask.botId, ask.openId) }, answerer, place)
    if (ask.way === 'session' && how === 'copy') throw new Refusal(409, 'only_answers_now', '主人刚刚改成了只回答')
    if (!ask.isAllowed && how === 'no') throw new Refusal(403, 'forbidden', '主人不再让他往这个会话里发话，这条没有送进去')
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
  async function beginWith(ask, place, { ownerId, owner }, person, isApart) {
    const signed = person.user?.id === ownerId ? ask.brought : broughtAs(rules.authorFor(person, { session: null, ownerId }).name, ask.brought)
    records.changeAsk(ask.id, { brought: signed, afterSeq: 0 })
    const at = await ownersOrca.begin(ownerId, owner, { title: `${quotable(place.kind === 'group' ? place.name : person.name)} 问的`, text: signed }, () => requireAllowed(ask, person))
    const still = records.ask(ask.id)
    if (still?.how !== 'sending') return
    if (standing.whyNot(still)) throw new Refusal(409, 'let_go', '')
    // Like any other that its owner has not shared: the server knows which one it is, and no more.
    const answerer = answerers.keep({ id: ownerId }, at)
    const today = records.placeIn(place.id, ask.threadId)
    const isTied = !isApart && today.sessionId === NEW // somebody else can have been chosen meanwhile
    const its = { id: ownerId, name: owner }
    if (isTied && ask.threadId && records.tieRow(place.id, ask.threadId)) places.tieTopic(its, today, ask.threadId, answerer)
    else if (isTied) places.tie(its, today, answerer)
    const now = { sessionId: answerer.key, sessionTitle: answerer.title, tieId: isTied ? records.placeIn(place.id, ask.threadId).tieId : null }
    const others = isTied ? records.asksThat('line').filter((one) => one.placeId === place.id && one.sessionId === NEW && one.tieId === still.tieId) : []
    for (const { id } of others) records.changeAsk(id, now) // they waited for this session
    answers.begin(records.changeAsk(ask.id, { ...now, how: 'going' }), place)
  }

  // ----- when it did not get there -----

  /** @param {Error & { code?: string, detail?: string, isForOwner?: boolean }} error `detail`: what only the owner reads of it; `isForOwner`: see `failureOf` in copies.mjs */
  function wasNotBrought(ask, place, answerer, error) {
    if (!IN_HAND.includes(ask?.how)) return // it was let go meanwhile, and says so
    const { key } = answerer
    if (error.code === 'only_answers_now' || error.code === MOVED) return line.goOn(ask) // in the way that is right there by now
    if (error.code === 'let_go') return answers.letGo(ask, standing.whyNot(ask) || 'changed')
    if (error.code === 'offline') return isOff(ask, place, answerer)
    if (error.code === 'withdrawn' || error.code === 'taken_back') return noAnswer([ask], 'withdrawn')
    const isUnsure = UNSURE.includes(error.code)
    if (isUnsure && ask.way === 'session' && !isNew(key)) {
      records.changeAsk(ask.id, { how: 'unsure', why: '不确定送到没有' })
      lookLater(ask, place, answerer, now())
      return void answers.giveUp(ask, SAYS.unsure, sendAgain(ask, SAYS.onceMore))
    }
    if (!error.code) log(`没能把飞书里的一句话送给会话 ${answerer.key}：${error.stack}`)
    didNotGetIn(ask, place, answerer, error)
  }

  function didNotGetIn(ask, place, { owner, ownerId }, error) {
    // In their own chat its owner reads it, and nobody else.
    const whose = place.kind === 'own' && place.userId === ownerId ? null : owner
    const why = whyFor(whose, sentenceOf(error)) // an older program sends whatever it was
    records.changeAsk(ask.id, { how: 'failed', why, detail: error.detail ?? '' })
    if (error.code === LOST) return void answers.giveUp(ask, SAYS.notBrought(why), sendAgain(ask, '重试'))
    void answers.giveUp(ask, UNSURE.includes(error.code) || error.code === 'owner_decides' ? why : ask.way !== 'copy' ? SAYS.notBrought(why) : error.isForOwner ? SAYS.ownerSeesWhy(why, whose) : SAYS.notAnswered(why))
  }

  /** Until it is known what became of one, or for as long as that may still come out. */
  function lookLater({ id }, place, answerer, since) {
    const nowUnsure = () => [records.ask(id)].find((ask) => ask?.how === 'unsure')
    setTimeout(() => unwaited(log, async () => {
      const ask = nowUnsure()
      if (!ask) return
      const why = await whyLost(ask, answerer).catch(() => null)
      const still = nowUnsure()
      if (still && why) didNotGetIn(still, place, answerer, Object.assign(new Error(why), { code: LOST }))
      else if (still && now() - since < LOOKS_LAST) lookLater(ask, place, answerer, since)
    }), LOOK_AGAIN).unref()
  }

  /** @returns {Promise<string | null>} why it surely did not get in; null where that is not known */
  async function whyLost(ask, answerer) {
    const author = rules.authorFor({ openId: ask.openId, name: ask.name, user: people.holderOf(ask.botId, ask.openId) }, answerer)
    const { lost } = await (answerer.session ? hasArrived(author, answerer.session, { messageId: ask.id, text: ask.brought }) : intoHere.hasArrived(answerer, ask.id))
    return lost ?? null
  }

  function isOff(ask, place, { owner, ownerId, session }) {
    records.changeAsk(ask.id, { how: 'off', why: '' })
    const words = SAYS.off(owner, session?.lostAt ? clockWords(session.lostAt, now()) : '')
    if (place.kind === 'group' && !records.bot(ask.botId)?.tellsOff) return
    void answers.giveUp(ask, words, sendAgain(ask), ...(place.kind === 'own' && place.userId === ownerId ? [button('换会话', { do: 'swap', ask: ask.id })] : []))
  }

  /** Whoever was to answer did not. @param {object[]} asks @param {'cut' | 'failed' | 'elsewhere' | 'gone' | 'late' | 'withdrawn'} why @param {{ is: string | null, its: string } | null} [reason] why the agent could not, see `reasonIn`: its own words are for its owner, in the panel */
  function noAnswer(asks, why, reason) {
    for (const ask of asks) {
      const words = why === 'withdrawn' ? SAYS.withdrawn : why === 'elsewhere' ? SAYS.goesOnElsewhere(ask.toName) : why === 'gone' ? SAYS.endChanged : why === 'failed' ? SAYS.couldNot(ask.toName, reason.is) : SAYS.noAnswer(ask.toName)
      records.changeAsk(ask.id, { how: why === 'withdrawn' ? 'left' : 'failed', why: words, detail: reason && !isHere(ask.sessionId) ? `它说：${short(reason.its, MOST_OF_ITS)}` : '', queuedAs: null }) // of a session that is not shared they stay in it
      void answers.giveUp(ask, words)
    }
  }
}
