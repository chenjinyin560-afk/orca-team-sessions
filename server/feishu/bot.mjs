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
import { createFeishuApi } from './api.mjs'
import { createAnswerers } from './bot/answerers.mjs'
import { createAnswers } from './bot/answers.mjs'
import { createApprovals } from './bot/approvals.mjs'
import { createBots, greeting } from './bot/bots.mjs'
import { createBringing } from './bot/bringing.mjs'
import { note } from './bot/cards.mjs'
import { createChoosing } from './bot/choosing.mjs'
import { askKey, createConsents } from './bot/consents.mjs'
import { createCopies } from './bot/copies.mjs'
import { createBotListing } from './bot/listing.mjs'
import { createOutbox } from './bot/outbox.mjs'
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
import { createTurns } from './bot/turns.mjs'
import { SAYS } from './bot/words.mjs'
import { createWrongs } from './bot/wrongs.mjs'
import { createTell } from './tell.mjs'
import { projectTables } from './project/tables.mjs'
import { createTickets } from './tickets.mjs'

/** How often it is looked for answers; for everything else that waits; and for what is old. */
const [LOOKS, MINDS, TIDIES] = [1_500, 10_000, 3_600_000]
/** Panels hear at most this often that there is something new. */
const TELLS = 1_500

/**
 * @param {import('../blocks.mjs').Needs & { tickets?: ReturnType<typeof createTickets>, api?: ReturnType<typeof createFeishuApi> }} needs `api`: a stand-in for Feishu
 * @returns {import('../blocks.mjs').Begun & Pick<ReturnType<typeof createTell>, 'tell' | 'groups'>}
 */
export function bot(needs) {
  const { store, live, tell, send, fateOf, followQueue, noteDeed, log, isOn, inbox, tickets = createTickets(needs), api = createFeishuApi({ log }) } = needs
  const changed = soon(() => tell(store.listUsers().map(({ id }) => id), 'feishu.bot.changed'))
  const records = createRecords(store, changed)
  /** What waits for a member is kept until they are there; the rows for it in the panel come from the questions themselves (`listing.todo`). */
  const notes = { leave: (userId, note) => inbox.put(userId, { block: 'feishu', ...note }), done: (key) => inbox.done(key) }

  const bots = createBots({
    api, records, log, notes, changed, lock: createLock(keyFile(store)),
    hear: (one, type, event) => (isOn() ? hear(one, type, event) : undefined),
    onOnline(one) {
      bringing.sayUnsaid(one.id)
      questions.takeLeft(one)
      wrongs.bringLeft(one)
      askMaker(one)
      people.findAll(one)
      void places.refresh(one).catch(({ message }) => log(`没能读到机器人在哪些群里：${message}`))
    },
    onMade(one) {
      askMaker(one)
      people.findAll(one)
    }
  })
  const { clientOf } = bots
  const answerers = createAnswerers(store)
  const rules = createRules({ store, records })
  const people = createPeople({
    store, records, clientOf, onKnown, onMaker: greet, notes, changed, log, sayTo: (botId, openId, message, once) => outbox.say({ botId, openId }, message, { once }),
    sayInstead: (botId, { chatId, messageId }, message) => void outbox.quietly(() => outbox.change(botId, chatId, messageId, message)),
    /** What was chosen for their private chat is kept for when they are back; not where the chat was somebody else's. */
    onUnknown(botId, userId, isSomebodyElse) {
      const place = records.ownOfUser(botId, userId)
      if (place) isSomebodyElse ? records.dropPlace(place.id) : records.changePlace(place.id, { chatId: null })
    }
  })
  const outbox = createOutbox({ records, clientOf, log, onGone: (botId, chatId) => places.removed(botId, chatId) })
  const sayIn = (place, words) => outbox.quietly(() => outbox.say({ botId: place.botId, chatId: place.chatId, openId: place.openId ?? (place.userId && people.linkedOpenId(place.botId, place.userId)) }, note(words), { text: words }))
  const places = createPlaces({ store, records, rules, answerers, tell, clientOf, say: sayIn, noteDeed, log })
  const standing = createStanding({ store, records, answerers, places })
  const answers = createAnswers({ records, answerers, outbox, standing, clientOf, log })
  const sweep = createSweep({ records, standing, answers, onEnded: (ask) => notes.done(askKey(ask)) })
  const bringing = createBringing({ live, send, records, standing, rules, answerers, places, people, answers, copies: createCopies({ live, records }), ownersOrca: createOwnersOrca({ live, records }), log })
  const wrongs = createWrongs({ records, answers, people, outbox, standing, log, notes })
  const choosing = createChoosing({ store, records, rules, answerers, places, people, bringing, tickets, outbox })
  const consents = createConsents({ store, records, rules, answerers, places, standing, people, answers, bringing, outbox, notes })
  const questions = createQuestions({ store, records, rules, answerers, places, people, choosing, consents, answers, bringing, wrongs, tickets, outbox, clientOf, onHeard: bots.heardOne, log })
  const approvals = createApprovals({ store, live, records, outbox, clientOf, log })
  const presses = createPresses({ store, records, people, answers, outbox, consents, choosing, bringing, wrongs, approvals, log })
  const turns = createTurns({ store, records, onProgress: answers.progress, onAnswer: answers.finish, onNone: bringing.noAnswer, fateOf, followQueue })
  const telling = createTell({ records, places, outbox, clientOf })
  const known = projectTables((schema) => store.tables(schema))
  const toldIn = () => known.subsOn().filter(({ kind }) => kind === 'group').map(({ chat, iteration }) => ({ chat, iteration }))
  const listing = createBotListing({ store, records, rules, answerers, people, choosing, bots, api, toldIn })

  bringing.afterRestart()
  const stops = [
    every(LOOKS, resting('看有没有答案', () => {
      bots.keep(isOn())
      people.signIns.keep()
      sweep()
      bringing.lookForLine()
      turns.look()
    })),
    every(MINDS, resting('看有没有等着的', () => {
      for (const look of [places.watch, bringing.lookForLater, consents.lookFor, answers.bringUnsent, approvals.look, telling.bringWaiting]) look()
    })),
    every(TIDIES, resting('清理旧的', records.forgetOld))
  ]

  return {
    routes: botRoutes({ records, rules, answerers, places, people, bots, consents, bringing, wrongs, listing, telling, noteDeed, introduce: (place, words) => void sayIn(place, words) }),
    left: records.forgetMember,
    stop() {
      for (const stop of stops) stop()
      bots.stop()
    },
    tell: telling.tell, groups: telling.groups
  }

  /** What Feishu says that happened. What is answered at once is only a press on a card; the rest goes on by itself. */
  function hear(one, type, event) {
    if (type === 'card.action.trigger') return presses.press(one, event)
    if (type === 'im.message.receive_v1') questions.take(one, event)
    if (type === 'im.chat.member.bot.added_v1' && event.chat_id) places.group(one, String(event.chat_id), String(event.name ?? ''))
    if (type === 'im.chat.member.bot.deleted_v1' && event.chat_id) places.removed(one.id, String(event.chat_id))
    return undefined
  }

  /** A bot knows somebody as this member from now on, and has told them so. */
  function onKnown(one, openId, user, chatId) {
    places.claim(one.id, openId, user.id)
    const place = places.own({ botId: one.id, openId, user }, chatId)
    if (!places.answererAt(place)) choosing.askToChoose(place, SAYS.notYet)
  }

  function askMaker(one) {
    void people.askMaker(one).catch(({ message }) => log(`没能弄清在飞书里点同意的是谁：${message}`))
  }

  /** To whoever has made a bot: whom it takes them for, and that they can choose who answers them there. */
  function greet(one) {
    const maker = store.findUser(one.madeBy)
    const openId = maker && people.linkedOpenId(one.id, maker.id)
    if (!openId) return
    void outbox.quietly(() => outbox.say({ botId: one.id, openId }, greeting(one, maker.name))).then((sent) => {
      if (sent) onKnown(one, openId, { id: maker.id, name: maker.name }, sent.chatId)
    })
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

/** Once for whatever comes within a moment. */
function soon(work) {
  let isComing = false
  return () => {
    if (isComing) return
    isComing = true
    setTimeout(() => {
      isComing = false
      work()
    }, TELLS).unref()
  }
}
