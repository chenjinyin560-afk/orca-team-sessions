/** What a member's panel can have done with the bots, `/api/feishu/bot/…`. Who may do it, `rules.mjs` says; a computer's login may do none of it. */
import { randomUUID } from 'node:crypto'
import { now } from '../../clock.mjs'
import { oneOf, Refusal, text } from '../../http.mjs'
import { keyOfBot, NEW } from './answerers.mjs'
import { introduction } from './bots.mjs'
import { mustBeShared, notThere, readOnlyWay, whyNotThere } from './rules.mjs'

/** For so long something can be taken back. */
const UNDO_LASTS = 10 * 60_000
const APP = { kind: 'app' }

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, places: ReturnType<typeof import('./places.mjs').createPlaces>,
 *   people: ReturnType<typeof import('./people.mjs').createPeople>, bots: ReturnType<typeof import('./bots.mjs').createBots>, consents: ReturnType<typeof import('./consents.mjs').createConsents>, bringing: ReturnType<typeof import('./bringing.mjs').createBringing>, copies: ReturnType<typeof import('./copies.mjs').createCopies>,
 *   wrongs: ReturnType<typeof import('./wrongs.mjs').createWrongs>, listing: ReturnType<typeof import('./listing.mjs').createBotListing>, telling: ReturnType<typeof import('../tell.mjs').createTell>, noteOwn: Function, introduce: (place: object, words: string) => void }} server
 */
export function botRoutes({ records, rules, answerers, places, people, bots, consents, bringing, copies, wrongs, listing, telling, noteOwn, introduce }) {
  /** What somebody did just now -> how to take it back. */
  const undoing = new Map()

  const find = (kind, id) => {
    const found = records[kind](id)
    if (!found) throw notThere()
    return found
  }
  const ownBot = (user, id) => {
    const bot = find('bot', id)
    rules.requireLooksAfter(user, bot)
    return bot
  }
  const placeToChange = (user, id) => {
    const place = find('place', id)
    ownBot(user, place.botId)
    return place
  }
  const canUndo = (user, back) => {
    for (const [id, { until }] of undoing) if (until < now()) undoing.delete(id)
    const id = randomUUID()
    undoing.set(id, { userId: user.id, back, until: now() + UNDO_LASTS })
    return { undo: id }
  }
  /** Which session of their computer. An older plugin says its title as well, which is not looked at. */
  const onTheirs = ({ host, session }) => ({ host: text(host, 'host', 100), session: text(session, 'session', 200) })
  /**
   * Whom somebody chose: a session, one of their own Orca Bots, a new session, or one that is only on their computer. Of the
   * last, this server is told which it is, and says `share_first` where it has to have it: then it comes once more, shared.
   * @param {object} place where it is to answer
   */
  const chosen = (user, { session, orcaBot, local }, place) => {
    if (local) {
      const here = answerers.lookAt(user, onTheirs(local))
      if (mustBeShared(place, here)) throw new Refusal(409, 'share_first', whyNotThere(place, here))
      return answerers.keep(user, onTheirs(local))
    }
    const answerer = orcaBot ? answerers.find(keyOfBot(text(orcaBot.id, 'id', 200)), { title: text(orcaBot.name, 'name', 100), ownerId: user.id }) : answerers.find(session === 'new' ? NEW : text(session, 'session'), { ownerId: user.id })
    if (!answerer) throw new Refusal(404, 'not_found', '这个会话不在团队服务器上，先共享它')
    return answerer
  }
  const tie = async (user, { id }, body) => {
    // Whoever reads there is known as it is now, and not as it was when the panel was opened.
    const place = await places.lookAgain(find('place', id), 0)
    if (!place) throw new Refusal(409, 'gone', '机器人已经不在那里了')
    records.joinShared() // what is known of one before it was shared, as where it answers, is known of it now
    const answerer = chosen(user, body, { ...place, hands: Boolean(body.hands) })
    const back = places.tie(user, place, answerer, { hands: Boolean(body.hands), asksFirst: Boolean(body.asksFirst) })
    if (place.kind === 'group') introduce(place, introduction(find('bot', place.botId), answerer))
    return canUndo(user, back)
  }
  const login = ({ appId, secret }) => ({ appId: text(appId, 'App ID', 60), secret: text(secret, 'App Secret', 200) })

  const reading = [
    ['GET', '/api/feishu/bot/all', APP, ({ user }) => listing.all(user)],
    ['GET', '/api/feishu/bot/todo', APP, ({ user }) => listing.todo(user)],
    ['GET', '/api/feishu/bot/choices', APP, ({ user }) => listing.choices(user)],
    ['GET', '/api/feishu/bot/here', APP, ({ user }) => records.namesHere(user.id)],
    ['GET', '/api/feishu/bot/groups', APP, ({ user, query }) => telling.groups(query.chat ?? '', user.id)],
    ['GET', '/api/feishu/bot/one/:id', APP, ({ user, params }) => listing.one(user, ownBot(user, params.id))]
  ]

  const making = [
    ['POST', '/api/feishu/bot/new', APP, async ({ user, body }) => ({ id: (await (body?.picks ? bots.pick(user) : bots.begin(user, String(body?.name ?? '')))).id })],
    ['POST', '/api/feishu/bot/existing', APP, async ({ user, body }) => ({ id: (await bots.existing(user, login(body))).id })],
    ['POST', '/api/feishu/bot/one/:id/maker', APP, ({ user, params, body }) => people.isMaker(user, ownBot(user, params.id), body.isMe === true)],
    ['POST', '/api/feishu/bot/one/:id/link', APP, ({ user, params }) => bots.linkAgain(ownBot(user, params.id))],
    ['PUT', '/api/feishu/bot/one/:id/secret', APP, ({ user, params, body }) => bots.changeSecret(ownBot(user, params.id), login(body))],
    ['PATCH', '/api/feishu/bot/one/:id', APP, ({ user, params, body }) => {
      const bot = ownBot(user, params.id)
      if (body.isOn !== undefined) bots.turn(bot, Boolean(body.isOn))
      if (body.tellsOff !== undefined) records.changeBot(bot.id, { tellsOff: Boolean(body.tellsOff) })
      if (body.others !== undefined) records.changeBot(bot.id, { others: othersFrom(user, body.others), othersBy: user.id })
    }],
    ['DELETE', '/api/feishu/bot/one/:id', APP, ({ user, params }) => bots.remove(ownBot(user, params.id))]
  ]

  /** What becomes of whoever is not in the team: they are asked about, or not answered, or a session of this person's own answers them. */
  function othersFrom(user, wanted) {
    if (['ask', 'no'].includes(wanted)) return wanted
    const answerer = answerers.find(text(wanted, 'others'))
    if (answerer?.ownerId !== user.id) throw new Refusal(403, 'forbidden', '只能让你自己的会话来答')
    const unfit = whyNotThere({ kind: 'own' }, answerer)
    if (unfit) throw new Refusal(409, 'only_answers', unfit)
    if (answerer.session?.visibility === 'private') throw new Refusal(409, 'private', '这个会话没有共享，先共享它')
    return answerer.key
  }

  const placing = [
    ['POST', '/api/feishu/bot/reach', APP, ({ user, body }) => {
      // Nothing of it is written down for that: they have not connected it yet. A newer plugin asks its own computer.
      const answerer = body.local ? answerers.lookAt(user, onTheirs(body.local)) : chosen(user, body, { kind: 'group', hands: false })
      if (answerer.ownerId !== user.id) throw new Refusal(403, 'forbidden', '只能看你自己的会话')
      return readOnlyWay(answerer) === 'asked' ? { reads: null } : copies.reach(answerer)
    }],
    ['GET', '/api/feishu/bot/places/:id/asks', APP, ({ user, params }) => listing.askedIn(user, placeToChange(user, params.id))],
    ['PATCH', '/api/feishu/bot/places/:id', APP, ({ user, params, body }) => {
      places.change(user, placeToChange(user, params.id), body)
    }],
    ['POST', '/api/feishu/bot/places/:id/like-this', APP, ({ user, params }) => {
      return canUndo(user, places.likeThis(placeToChange(user, params.id)))
    }],
    ['POST', '/api/feishu/bot/places/:id/tie', APP, ({ user, params, body }) => tie(user, placeToChange(user, params.id), body)],
    ['DELETE', '/api/feishu/bot/places/:id/tie', APP, ({ user, params }) => canUndo(user, places.untie(placeToChange(user, params.id)))],
    // One's own private chat is there before one has said a word in it.
    ['POST', '/api/feishu/bot/one/:id/own/tie', APP, ({ user, params, body }) => tie(user, places.own({ botId: ownBot(user, params.id).id, user }), body)],
    ['POST', '/api/feishu/bot/undo/:id', APP, ({ user, params }) => {
      const one = undoing.get(params.id)
      if (one?.userId !== user.id || one.until < now()) throw new Refusal(409, 'too_late', '太久了，撤不回来了')
      undoing.delete(params.id)
      one.back()
    }]
  ]

  const isChosen = ({ session, orcaBot, local }) => Boolean(session || orcaBot || local)
  const placeOf = ({ placeId, threadId }) => records.placeIn(placeId, threadId) ?? {}
  const asked = (user, id) => {
    const ask = find('ask', id)
    if (ask.ownerId !== user.id) throw new Refusal(403, 'forbidden', '只有会话的主人能处理')
    return ask
  }
  const asking = [
    ['POST', '/api/feishu/bot/asks/:id/decide', APP, ({ user, params, body }) => consents.decide(user, find('ask', params.id), {
      how: oneOf(body.how, ['always', 'once', 'no'], 'how'), key: isChosen(body) ? chosen(user, body, placeOf(find('ask', params.id))).key : null
    })],
    ['POST', '/api/feishu/bot/asks/:id/later', APP, ({ user, params }) => bringing.bringLater(asked(user, params.id))],
    ['POST', '/api/feishu/bot/asks/:id/again', APP, ({ user, params, body }) => {
      const ask = asked(user, params.id)
      const other = body.isTied ? places.answererAt(placeOf(ask)) : isChosen(body) ? chosen(user, body, placeOf(ask)) : null
      if (body.isTied && !other) throw new Refusal(409, 'gone', '那里还没有接会话')
      if (other && other.ownerId !== user.id) throw new Refusal(403, 'forbidden', '只能换成你自己的会话')
      return bringing.bringAgain(ask, other)
    }],
    ['POST', '/api/feishu/bot/asks/:id/leave', APP, ({ user, params }) => {
      const ask = asked(user, params.id)
      if (['sending', 'going', 'unsent', 'ok', 'ticket'].includes(ask.how)) throw new Refusal(409, 'settled', '这一句已经处理过了')
      records.changeAsk(ask.id, { how: 'left', why: '没理' })
    }],
    ['POST', '/api/feishu/bot/asks/:id/answer-back', APP, ({ user, params, body }) => {
      const ask = find('ask', params.id)
      wrongs.keepBack(user, ask, body.text)
      return wrongs.bringBack(ask)
    }],
    ['POST', '/api/feishu/bot/asks/:id/wrong-done', APP, ({ user, params }) => wrongs.done(user, find('ask', params.id))]
  ]

  /** Only ever for what somebody has pressed for, having seen it: nothing here asks whether they mean it. */
  const saying = [
    ['POST', '/api/feishu/bot/tell', APP, async ({ user, body }) => {
      const { name, isNew } = await telling.sayFor(user, { chat: text(body.chat, 'chat', 100), about: String(body.about ?? '').slice(0, 200), text: String(body.text ?? ''), ...(body.link && { link: text(body.link, 'link', 1_000) }) })
      if (isNew) noteOwn(user, `让机器人在飞书群「${name}」里说了一句`)
      return { isNew }
    }]
  ]

  const oneself = [
    // What the caller's own computer says of them, which nobody can check: see people.mjs for what comes of a wrong one.
    ['PUT', '/api/feishu/bot/me/email', APP, ({ user, body }) => people.hearAddress(user.id, body.email)],
    ['PUT', '/api/feishu/bot/me/tells-all', APP, ({ user, body }) => records.setTellsAll(user.id, body.isOn === true)],
    ['POST', '/api/feishu/bot/me/sign-in', APP, ({ user, body }) => people.signIns.begin(user.id, ownBot(user, text(body.bot, 'bot')))],
    ['DELETE', '/api/feishu/bot/me/sign-in', APP, ({ user }) => people.signIns.stop(user.id)],
    ['DELETE', '/api/feishu/bot/me', APP, ({ user }) => people.signOut(user.id)]
  ]
  return [...reading, ...making, ...placing, ...asking, ...saying, ...oneself]
}
