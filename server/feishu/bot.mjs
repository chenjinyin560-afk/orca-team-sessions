/**
 * The bots at the server: routes under `/api/feishu/bot/…`, and all that goes on with them by itself. Each part of it is in
 * a file of its own in `bot/`; here they are put together. What it is given and gives, `blocks.mjs` says.
 *
 * The way of a question: `connection.mjs` hears it, `questions.mjs` says where it goes, `bringing.mjs` brings it there,
 * `turns.mjs` finds the answer in a session, `answers.mjs` brings that back, `outbox.mjs` is the last before Feishu. Whether
 * it may still be answered there, `standing.mjs` says at each of these.
 */
import path from 'node:path'
import { every } from '../clock.mjs'
import { unasked, unwaited } from '../unasked.mjs'
import { createFeishuApi } from './api.mjs'
import { createAnswerers } from './bot/answerers.mjs'
import { createAnswers } from './bot/answers.mjs'
import { createBots } from './bot/bots.mjs'
import { createBringing } from './bot/bringing.mjs'
import { note } from './bot/cards.mjs'
import { createChoosing } from './bot/choosing.mjs'
import { createCopies } from './bot/copies.mjs'
import { createIntoHere } from './bot/into-here.mjs'
import { createBotListing } from './bot/listing.mjs'
import { createOutbox } from './bot/outbox.mjs'
import { createOverview } from './bot/overview.mjs'
import { createOwnersOrca } from './bot/owners-orca.mjs'
import { createPeople } from './bot/people.mjs'
import { createPlaces } from './bot/places.mjs'
import { createPresses } from './bot/presses.mjs'
import { createQuestions } from './bot/questions.mjs'
import { createRecords } from './bot/records.mjs'
import { botRoutes } from './bot/routes.mjs'
import { createRules } from './bot/rules.mjs'
import { createLock } from './bot/secrets.mjs'
import { createStanding, createSweep } from './bot/standing.mjs'
import { createStillActs } from './bot/still-acts.mjs'
import { createTurns } from './bot/turns.mjs'
import { SAYS } from './bot/words.mjs'
import { createTell } from './tell.mjs'
import { projectTables } from './project/tables.mjs'

/** How often it is looked for answers, as somebody waits for each; for what goes on beside that; for everything else that waits; and for what is old. */
const [ANSWERS, LOOKS, MINDS, TIDIES] = [400, 1_500, 10_000, 3_600_000]
/** Panels hear at most this often that there is something new. */
const TELLS = 1_500

/**
 * @param {import('../blocks.mjs').Needs & { api?: ReturnType<typeof createFeishuApi> }} needs `api`: a stand-in for Feishu
 * @returns {import('../blocks.mjs').Begun & Pick<ReturnType<typeof createTell>, 'tell' | 'groups' | 'forMember' | 'whyNot'> & { hasLeft: (userId: string, login: string) => void }}
 */
export function bot(needs) {
  const { store, live, tell, send, hasArrived, fateOf, followQueue, log, isOn, inbox, api = createFeishuApi({ log }) } = needs
  /** What somebody does with their bot is written down for them alone: nobody else is to know of it, nor which groups it is in. */
  const noteOwn = (user, deed, session) => store.noteOwn(user.id, deed, session)
  const changed = soon(() => tell(store.listUsers().map(({ id }) => id), 'feishu.bot.changed'))
  const records = createRecords(store, changed)
  /** What waits for a member is kept until they are there; the rows for it in the panel come from the questions themselves (`listing.todo`). */
  const notes = { leave: (userId, note) => inbox.put(userId, { block: 'feishu', ...note }), done: (key) => inbox.done(key) }

  const bots = createBots({
    api, records, log, notes, changed, lock: createLock(keyFile(store)), nameOf: (userId) => store.findUser(userId)?.name, requireStillIn: needs.access.requireStillIn,
    hear: (one, type, event) => (isOn() ? hear(one, type, event) : undefined),
    onOnline(one) {
      unasked(log, () => {
        bringing.sayUnsaid(one.id)
        questions.takeLeft(one)
      })
      people.findAll(one)
      void places.refresh(one).catch(({ message }) => log(`没能读到机器人在哪些群里：${message}`))
    },
    onMade: (one) => people.findAll(one)
  })
  const { clientOf } = bots
  const answerers = createAnswerers({ store, records })
  const rules = createRules({ store, records })
  const people = createPeople({
    store, records, clientOf, onKnown, notes, changed, log, sayTo: (botId, openId, message, once) => outbox.say({ botId, openId }, message, { once }),
    sayInstead: (botId, { chatId, messageId }, message) => void outbox.quietly(() => outbox.change(botId, chatId, messageId, message)),
    /** What was chosen for their private chat is kept for when they are back; not where the chat was somebody else's. */
    onUnknown(botId, userId, isSomebodyElse) {
      const place = records.ownOfUser(botId, userId)
      if (place) isSomebodyElse ? records.dropPlace(place.id) : records.changePlace(place.id, { chatId: null })
    }
  })
  const outbox = createOutbox({ records, clientOf, log, onGone: (botId, chatId) => places.removed(botId, chatId) })
  const sayIn = (place, words) => outbox.quietly(() => outbox.say({ botId: place.botId, chatId: place.chatId, openId: place.openId ?? (place.userId && people.linkedOpenId(place.botId, place.userId)) }, note(words), { text: words }))
  const places = createPlaces({ store, records, rules, answerers, tell, clientOf, say: sayIn, noteOwn, notes, log })
  const standing = createStanding({ records, answerers, places })
  const answers = createAnswers({ records, answerers, outbox, standing, clientOf, log })
  const sweep = createSweep({ records, standing, answers })
  const copies = createCopies({ live, records })
  const intoHere = createIntoHere({ live, log })
  const ownersOrca = createOwnersOrca({ live, records })
  const bringing = createBringing({ live, send, hasArrived, records, standing, rules, answerers, places, people, answers, copies, intoHere, ownersOrca, log })
  const choosing = createChoosing({ store, records, answerers, places, people, bringing, ownersOrca, outbox, log })
  const questions = createQuestions({ store, records, rules, places, people, choosing, answers, bringing, outbox, clientOf, onHeard: bots.heardOne, notes, log })
  const presses = createPresses({ store, records, people, answers, choosing, bringing, log })
  const turns = createTurns({ store, records, answerers, intoHere, onProgress: answers.progress, onAnswer: answers.finish, onNone: bringing.noAnswer, fateOf, followQueue })
  const telling = createTell({ records, places, outbox, people, clientOf })
  const known = projectTables((schema) => store.tables(schema))
  const toldIn = () => known.subsOn().filter(({ kind, chat }) => kind === 'group' && chat).map(({ chat, iteration }) => ({ chat, iteration }))
  const listing = createBotListing({ store, records, rules, answerers, people, choosing, bots, api, toldIn, isReachable: bringing.isReachable })
  const overview = createOverview({ store, records, rules, bots })

  bringing.afterRestart()
  places.partFromOthers()
  places.nameThoseOfBefore()
  const stops = [
    every(ANSWERS, resting('看有没有答案', () => turns.look())),
    every(LOOKS, resting('看问到哪一步了', () => {
      bots.keep(isOn())
      people.signIns.keep()
      sweep()
      bringing.lookForLine()
      answers.lookForSlow(bringing.whatTakesLong)
    })),
    every(MINDS, resting('看有没有等着的', () => {
      for (const look of [places.watch, questions.answerWhoWaited, answers.bringUnsent, telling.bringWaiting]) look()
    })),
    every(TIDIES, resting('清理旧的', records.forgetOld))
  ]

  return {
    routes: [
      ...botRoutes({ records, rules, answerers, places, people, bots, bringing, copies, intoHere, clientOf, listing, telling, noteOwn }),
      ['GET', '/api/feishu/bot/overview', { kind: 'app', admin: true, onPage: true }, ({ user }) => overview(user)]
    ],
    goesWith: (userId) => ({ bots: madeBy(userId).length }),
    stillActs: createStillActs({ records, people, clientOf }),
    left,
    leaves: answerers.leavesServer,
    stop() {
      for (const stop of stops) stop()
      changed.stop()
      bots.stop()
    },
    tell: telling.tell, groups: telling.groups, forMember: telling.forMember, whyNot: telling.whyNot, hasLeft: people.hasLeft
  }

  function madeBy(userId) {
    return records.bots().filter((bot) => bot.madeBy === userId)
  }

  /**
   * Somebody was removed from the team. Their bots are nobody else's, so nobody takes them over: they are deleted, with the groups that they
   * were in and all that was asked there. Whoever removed them hears how many, and not which. All that is written here is a part of removing them, or
   * nothing of it is; what cannot be taken back is done once it is surely so.
   */
  function left(userId, adminId) {
    const theirs = madeBy(userId)
    const name = store.findUser(userId)?.name ?? '他'
    for (const { id } of theirs) records.dropBot(id)
    records.forgetMember(userId)
    for (const { id } of theirs) store.afterwards(() => bots.isGone(id))
    store.afterwards(() => {
      if (theirs.length > 0) tell([adminId], 'notice', { text: `${name} 的 ${theirs.length} 个机器人一起删掉了。飞书里的应用还在，要停得去飞书后台` })
    })
  }

  /** What Feishu says that happened. What is answered at once is only a press on a card; the rest goes on by itself. */
  function hear(one, type, event) {
    if (type === 'card.action.trigger') return presses.press(one, event)
    if (type === 'im.message.receive_v1') questions.take(one, event)
    if (type === 'im.chat.member.bot.added_v1' && event.chat_id) places.group(one, String(event.chat_id), String(event.name ?? ''))
    if (type === 'im.chat.member.bot.deleted_v1' && event.chat_id) places.removed(one.id, String(event.chat_id))
    if (type === 'im.chat.member.user.added_v1' || type === 'im.chat.updated_v1') {
      const place = records.group(one.id, String(event.chat_id))
      if (place) void unwaited(log, () => places.lookAgain(place, 0)) // whatever goes out there meanwhile waits for the answer
    }
    return undefined
  }

  /** A bot knows somebody as this member from now on, and has told them so. */
  function onKnown(one, openId, user, chatId) {
    places.claim(one.id, openId, user.id)
    const place = places.own({ botId: one.id, openId, user }, chatId)
    if (user.id === one.madeBy && !places.answererAt(place)) choosing.askToChoose(place, SAYS.notYet)
  }

  /** Whatever fails in it is written down, and the rest of the server goes on. While the bots are turned off here, nothing is done but to end their connections. */
  function resting(what, work) {
    return () => {
      try {
        if (isOn()) work()
        else bots.keep(false)
      } catch (error) {
        log(`机器人${what}的时候出错：${error.stack}`)
      }
    }
  }
}

/** The key that locks the secrets lies beside the database, wherever that is; there is none for one that is only in memory. */
function keyFile(store) {
  const { file } = store.tables('').get('SELECT file FROM pragma_database_list WHERE name = ?', 'main') ?? {}
  return file ? path.join(path.dirname(file), 'feishu.key') : null
}

/** Once for whatever comes within a moment; never after `stop`. */
function soon(work) {
  let [timer, isOver] = [null, false]
  const comes = () => {
    if (isOver || timer) return
    timer = setTimeout(() => {
      timer = null
      work()
    }, TELLS).unref()
  }
  return Object.assign(comes, {
    stop() {
      isOver = true
      clearTimeout(timer)
    }
  })
}
