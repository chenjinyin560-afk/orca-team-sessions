/** What a member's panel reads of the bots: only of their own, and never a secret, nor whether there is one. */
import { agentOf, sourceOf } from '../../../host/agents.mjs'
import { SCOPES } from '../api.mjs'
import { isBot, isHere, isNew } from './answerers.mjs'
import { isReady } from './people.mjs'
import { readOnlyWay, waitsForOk } from './rules.mjs'
import { headWords, HERE_WORDS, short } from './words.mjs'

/** In the place of what says which session it is, for whoever may not open it. */
const HIDDEN = { key: '', title: '', project: '', isHidden: true }
/** So many of the last questions are shown of one bot. */
const MOST_ASKS = 60
const [MOST_ANSWER, MOST_LAST, MOST_CHOICES] = [240, 120, 40]
/** And so many of one private chat, each with all of its answer. */
const MOST_IN_ONE = 50
/** Where somebody looks after an app that they have made by hand: each page, and what is to be there. */
const BY_HAND = [['bot', '“机器人”能力打开着'], ['event', '事件和回调都用“长连接”接收；事件有接收消息、机器人进群、机器人被移出群、用户进群、群配置修改，回调有卡片按钮'], ['version', '改过以后发布一个新版本']]

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>,
 *   people: ReturnType<typeof import('./people.mjs').createPeople>, choosing: ReturnType<typeof import('./choosing.mjs').createChoosing>, bots: ReturnType<typeof import('./bots.mjs').createBots>, api: ReturnType<typeof import('../api.mjs').createFeishuApi>,
 *   toldIn: () => { chat: string, iteration: string }[], isReachable: (answerer: object) => boolean }} server `toldIn`: the groups in which it is said what changes in an iteration, which is no question's answer
 */
export function createBotListing({ store, records, rules, answerers, people, choosing, bots, api, toldIn, isReachable }) {
  return { all, one, askedIn, todo, choices, boundOf }

  function nameOf(userId) {
    return store.findUser(userId)?.name ?? '已经离开的同事'
  }

  // ----- all of them -----

  function theirs(user) {
    return records.bots().filter((bot) => rules.mayLookAfter(user, bot))
  }

  function all(user) {
    return {
      bots: theirs(user).map((bot) => {
        const groups = records.placesOf(bot.id).filter(({ kind }) => kind === 'group')
        const told = toldIn().filter(({ chat }) => groups.some(({ chatId }) => chatId === chat))
        return {
          ...about(user, bot), answers: groups.filter(({ sessionId }) => sessionId).length, says: new Set(told.map(({ iteration }) => iteration)).size,
          bare: groups.filter(({ sessionId, chatId }) => !sessionId && !told.some(({ chat }) => chat === chatId)).length
        }
      }),
      chats: theirs(user).flatMap((bot) => chatsOf(user, bot)), signIn: people.signIns.of(user.id), tellsAll: false, orcaBots: orcaBotsOf(user), ...todo(user)
    }
  }

  /** Every group and private chat with it, as a line of a list: who answers there, what was asked last, and how much of it its owner has not read. */
  function chatsOf(user, bot) {
    const [last, unseen] = [records.lastAsks(bot.id), records.unseen(bot.id, user.id)]
    return records.placesOf(bot.id).map((place) => {
      const { id, kind, name, people: count, isExternal, waitsForOk: waits, follows, canAct, link, isTold, answerer, who, mine } = placeFor(user, place, bot)
      const ask = last.get(id)
      return {
        id, bot: bot.id, kind, name, people: count, isExternal, waitsForOk: waits, follows, canAct, link, isTold, answerer, mine, ...(who && { who }),
        last: ask ? { at: ask.at, name: ask.name, words: short(ask.words, MOST_LAST), how: ask.how } : null, unseen: unseen.get(id) ?? 0
      }
    })
  }

  /** Which of this person's Orca Bots answer in Feishu already, and by which bot there. */
  function orcaBotsOf(user) {
    const bots = new Set(theirs(user).map(({ id }) => id))
    const answer = records.allPlaces().filter(({ botId, sessionId, tiedBy }) => bots.has(botId) && isBot(sessionId) && tiedBy === user.id)
    return [...Map.groupBy(answer, ({ sessionId }) => sessionId)].map(([key, [{ botId }]]) => ({ key, by: { id: botId, name: records.bot(botId).name } }))
  }

  function about(user, bot) {
    return {
      id: bot.id, name: bot.name, picture: records.pictureOf(bot.id)?.picture ?? null, by: { id: bot.madeBy, name: nameOf(bot.madeBy) }, state: bots.stateOf(bot), step: bot.setup, lacking: isReady(bot) ? JSON.parse(bot.lacks ?? '[]').length : 0, may: rules.mayLookAfter(user, bot),
      bound: boundFor(user, bot), chatLink: bot.appId ? api.botChat(bot.appId) : null, knowsMe: people.linkedOpenId(bot.id, user.id) !== undefined, nameInFeishu: people.nameInFeishu(bot.id, user.id), unknown: people.whyUnknown(bot.id, user.id), pressed: pressedFor(user, bot)
    }
  }

  /** Who answers for it, wherever nobody else was chosen. `others` of `one` is for a panel from before there was that. */
  function boundFor(user, bot) {
    const bound = records.boundTo(bot.id)
    const answerer = bound && answerers.find(bound.sessionId, { title: bound.sessionTitle, ownerId: bound.tiedBy })
    return answerer ? { ...briefOf(user, answerer), ...(!seenBy(user, answerer, true) && HIDDEN) } : null
  }

  /** The sessions of this person that answer for a bot, or in one place of it: each once for each bot, by what it is called on their computer. */
  function boundOf(user) {
    const bound = [...records.allBound(), ...records.allPlaces().filter(({ sessionId, follows }) => sessionId && !follows)]
    const theirs = bound.map(({ botId, sessionId, sessionTitle, tiedBy }) => ({ botId, answerer: answerers.find(sessionId, { title: sessionTitle, ownerId: tiedBy }) })).filter(({ answerer }) => answerer?.at && answerer.ownerId === user.id)
    return [...new Map(theirs.map(({ botId, answerer: { at } }) => [`${botId} ${at.hostId} ${at.sourceId}`, { ...at, bot: { id: botId, name: records.bot(botId).name } }])).values()]
  }

  /** Whom its maker is asked about: see `whoPressed`. */
  function pressedFor(user, bot) {
    return bot.madeBy === user.id ? people.whoPressed(bot) : null
  }

  // ----- one -----

  function one(user, bot) {
    const places = records.placesOf(bot.id).map((place) => placeFor(user, place, bot))
    const asks = records.asksOf(bot.id, MOST_ASKS).map((ask) => ({ ask, place: records.place(ask.placeId) })).filter(({ ask, place }) => rules.maySee(user, ask, place, bot))
    return {
      ...about(user, bot), isOwnApp: bot.isOwnApp, tellsOff: bot.tellsOff, others: 'ask', setup: setupFor(user, bot), makersLink: bot.appId && rules.mayLookAfter(user, bot) ? api.makersPage(bot.appId) : null,
      groups: places.filter(({ kind }) => kind === 'group'), people: places.filter(({ kind }) => kind === 'own'),
      waiting: [], // an older panel looks for those that wait for a yes: nobody is asked any more
      log: asks.filter(({ ask }) => !['no', 'held'].includes(ask.how)).map(({ ask, place }) => askFor(user, ask, place))
    }
  }

  /** What is still to be done until it can be used, and what it is not allowed to do. Only for whoever looks after it. */
  function setupFor(user, bot) {
    const missing = JSON.parse(bot.lacks ?? '[]')
    const link = bots.linkOf(bot.id)
    const pressed = pressedFor(user, bot)
    if (!bot.setup && missing.length === 0 && !link && !pressed) return null
    return {
      step: bot.setup, link: link ?? null, pressed, ...(bot.lacks !== null && { lacks: SCOPES.filter(([scope]) => missing.includes(scope)).map(([, without]) => without) }),
      ...(bot.appId && { adminLink: api.adminPage(bot.appId), scopesLink: api.makersPage(bot.appId, 'auth'), byHand: bot.isOwnApp && bot.setup ? BY_HAND.map(([part, what]) => ({ what, link: api.makersPage(bot.appId, part) })) : [] })
    }
  }

  function placeFor(user, place, bot) {
    const answerer = answerers.find(place.sessionId, { title: place.sessionTitle, ownerId: place.tiedBy })
    const isSeen = seenBy(user, answerer, place.kind === 'group') !== null
    const { id, kind, name, people: count, isExternal, reply, style, head, color, canAct, actAll, follows, chatId, userId } = place
    const unnamed = records.unnamedIn(id)
    return {
      id, kind, name, people: count, isExternal, waitsForOk: waitsForOk(place), reply, style, head, color, canAct: Boolean(canAct), actAll, mine: people.linkedOpenId(bot.id, user.id) ?? null, hands: Boolean(canAct), asksFirst: false, strangers: false, follows, link: kind === 'group' && chatId ? api.groupChat(chatId) : null, may: rules.mayLookAfter(user, bot), mayHands: rules.mayGiveHands(user, place),
      isTold: kind === 'group' && toldIn().some(({ chat }) => chat === chatId), by: place.tiedBy && nameOf(place.tiedBy), answerer: answerer && { ...briefOf(user, answerer), ...(!isSeen && HIDDEN) },
      headNow: headWords(head, isSeen ? answerer : { owner: user.name, title: '会话名', project: '项目', agent: 'AI' }),
      ...(unnamed.length > 0 && { unnamed: { removed: [...new Set(unnamed.map(({ removed }) => removed))], people: unnamed.map((one) => ({ openId: one.openId, name: one.name })) } }),
      ...(kind === 'own' && { who: userId ? { id: userId, name: nameOf(userId), isMe: userId === user.id } : { id: null, name: records.person(bot.id, place.openId)?.name || name || '飞书里的同事', isMe: false } })
    }
  }

  /** What its owner reads of one that is only on their computer, until that computer puts its title there. */
  function titleOf({ key, title }) {
    return isNew(key) ? '新开一个，问第一句时打开' : isHere(key) ? HERE_WORDS : title
  }

  /** Whom it answers without asking is only for its owner to know. */
  function briefOf(user, answerer) {
    const { key, kind, owner, ownerId, project, session, at } = answerer
    const isMine = ownerId === user.id
    return {
      key, kind, title: titleOf(answerer), owner, ownerId, project, isMine, agent: at ? sourceOf(at.sourceId).agent : agentOf('claude'), state: session ? session.state : null, isAway: session ? Boolean(session.lastState) : at !== null && !isReachable(answerer),
      onlyAnswers: readOnlyWay(answerer), ...(isMine && { isForTeam: session?.visibility === 'team', ...(at && !session && { here: at.sourceId }) })
    }
  }

  /** @returns {import('./answerers.mjs').Answerer | null} null also where this person is not to know which one it is */
  function seenBy(user, answerer, isInGroup) {
    return answerer && rules.maySeeAnswerer(user, answerer, isInGroup) ? answerer : null
  }

  /** What was asked and answered in one place, the newest first. What somebody outside the team asks gets into no session: here its owner reads it. */
  function askedIn(user, place) {
    const bot = records.bot(place.botId)
    return records.asksIn(place.id, MOST_IN_ONE).filter((ask) => rules.maySee(user, ask, place, bot)).map((ask) => ({ ...askFor(user, ask, place), answer: ask.answer }))
  }

  function askFor(user, ask, place) {
    const session = seenBy(user, ask.sessionId && answerers.find(ask.sessionId, { title: ask.sessionTitle, ownerId: ask.ownerId }), place?.kind === 'group')
    return {
      id: ask.id, at: ask.at, place: place?.id ?? null, where: place ? (place.kind === 'group' ? place.name : '私聊') : '已经不在的地方', isGroup: place?.kind === 'group', who: { id: ask.userId, name: ask.name }, words: ask.words, how: ask.how, why: ask.why, ...(ask.ownerId === user.id && ask.detail && { detail: ask.detail }),
      answer: ask.answer && short(ask.answer, MOST_ANSWER),
      answerer: session && { key: session.key, title: isHere(session.key) ? HERE_WORDS : session.title, owner: session.owner, isMine: session.ownerId === user.id, isSession: session.kind === 'session', ...(session.at && !session.session && { here: session.at.sourceId }) }, isMine: ask.ownerId === user.id, mayBegin: place?.kind !== 'group' || Boolean(place.canAct)
    }
  }

  /** With it, an older panel reads what waits for this person: nothing does any more. */
  function todo(user) {
    return { asking: [], wrong: [], groups: groupsFor(user) }
  }

  /** Every group of a bot of theirs in which something can be answered, for the page of a session: whether it answers there, or could. */
  function groupsFor(user) {
    return theirs(user).filter(({ setup }) => !setup || ['hello', 'group', 'answer'].includes(setup)).flatMap((bot) => records.placesOf(bot.id).filter(({ kind }) => kind === 'group').map((place) => {
      const answerer = answerers.find(place.sessionId, { title: place.sessionTitle, ownerId: place.tiedBy })
      const seen = seenBy(user, answerer, true)
      const [key, title] = seen ? [seen.key, isHere(seen.key) ? HERE_WORDS : seen.title] : ['', '']
      return {
        id: place.id, name: place.name, bot: { id: bot.id, name: bot.name }, may: true,
        by: answerer && { key, title, owner: answerer.owner, isMine: answerer.ownerId === user.id, ...(key && answerer.at && !answerer.session && { here: answerer.at.sourceId }) }
      }
    }))
  }

  /** The sessions that this person can have answer somewhere, and where each does already. Of those that are only on their computer, the ones that answer in a group: the others are for their panel to know. */
  function choices(user) {
    const shared = choosing.choicesFor(user.id).slice(0, MOST_CHOICES)
    const here = records.heresOf(user.id).map((key) => answerers.find(key)).filter(Boolean)
    return [...shared.map((session) => ({ ...choiceOf(user, answerers.find(session.id)), at: session.updatedAt })), ...here.map((answerer) => choiceOf(user, answerer))]
  }

  function choiceOf(user, answerer) {
    return { ...briefOf(user, answerer), answersIn: null } // it may answer in several; a panel from before would say that it leaves one
  }
}
