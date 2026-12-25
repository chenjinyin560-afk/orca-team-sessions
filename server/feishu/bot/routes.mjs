/** What a member's panel can have done with the bots, `/api/feishu/bot/…`. Who may do it, `rules.mjs` says; a computer's login may do none of it. */
import { randomUUID } from 'node:crypto'
import { now } from '../../clock.mjs'
import { Refusal, text } from '../../http.mjs'
import { keyOfBot, NEW } from './answerers.mjs'
import { introduction } from './bots.mjs'
import { UNDO_LASTS } from './places.mjs'
import { notThere, readOnlyWay } from './rules.mjs'

const APP = { kind: 'app' }

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, places: ReturnType<typeof import('./places.mjs').createPlaces>,
 *   people: ReturnType<typeof import('./people.mjs').createPeople>, bots: ReturnType<typeof import('./bots.mjs').createBots>, bringing: ReturnType<typeof import('./bringing.mjs').createBringing>, copies: ReturnType<typeof import('./copies.mjs').createCopies>, intoHere: ReturnType<typeof import('./into-here.mjs').createIntoHere>, clientOf: (botId: string) => any,
 *   listing: ReturnType<typeof import('./listing.mjs').createBotListing>, telling: ReturnType<typeof import('../tell.mjs').createTell>, noteOwn: Function, introduce: (place: object, words: string) => Promise<object | null> }} server `introduce`: null when it does not stand in the group
 */
export function botRoutes({ records, rules, answerers, places, people, bots, bringing, copies, intoHere, clientOf, listing, telling, noteOwn, introduce }) {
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
  /** Whom somebody chose: a session, one of their own Orca Bots, a new session, or one that is only on their computer. Of the last, this server is told which it is, and that is all. */
  const chosen = (user, { session, orcaBot, local }) => {
    if (local) return answerers.keep(user, onTheirs(local))
    const answerer = orcaBot ? answerers.find(keyOfBot(text(orcaBot.id, 'id', 200)), { title: text(orcaBot.name, 'name', 100), ownerId: user.id }) : answerers.choose(user, session === 'new' ? NEW : text(session, 'session'))
    if (!answerer) throw new Refusal(404, 'not_found', '这个会话不在团队服务器上，先共享它')
    return answerer
  }
  const tie = async (user, { id }, body) => {
    // Whoever reads there is known as it is now, and not as it was when the panel was opened.
    const place = await places.lookAgain(find('place', id), 0)
    if (!place) throw new Refusal(409, 'gone', '机器人已经不在那里了')
    answerers.followSharing() // what is known of one before it was shared, as where it answers, is known of it now
    const answerer = chosen(user, body)
    const back = places.tie(user, place, answerer, { hands: Boolean(body.hands) })
    const isSaid = place.kind !== 'group' || Boolean(await introduce(place, introduction(find('bot', place.botId), answerer, place)))
    return { ...canUndo(user, back), isSaid }
  }
  const login = ({ appId, secret }) => ({ appId: text(appId, 'App ID', 60), secret: text(secret, 'App Secret', 200) })

  const reading = [
    ['GET', '/api/feishu/bot/all', APP, ({ user }) => listing.all(user)],
    ['GET', '/api/feishu/bot/todo', APP, ({ user }) => listing.todo(user)],
    ['GET', '/api/feishu/bot/choices', APP, ({ user }) => listing.choices(user)],
    ['GET', '/api/feishu/bot/bound', APP, ({ user }) => listing.boundOf(user)],
    ['GET', '/api/feishu/bot/here', APP, ({ user }) => records.namesHere(user.id)],
    ['GET', '/api/feishu/bot/groups', APP, ({ user, query }) => telling.groups(query.chat ?? '', user.id)],
    // `opens`: the page that its owner has just opened, of this bot or of a place of it: Feishu is asked at once how that is now. What it says is told like any other change.
    ['GET', '/api/feishu/bot/one/:id', APP, ({ user, params, query }) => {
      const bot = ownBot(user, params.id)
      if (query.opens === bot.id) bots.look(bot)
      else if (query.opens) places.isOpened(bot, query.opens)
      return listing.one(user, bot)
    }]
  ]

  const making = [
    ['POST', '/api/feishu/bot/here/goes-on', APP, ({ user, body }) => {
      const key = answerers.goesOnIn(user, { host: text(body?.host, 'host', 100), before: text(body?.before, 'before', 200), now: text(body?.now, 'now', 200) })
      if (key) intoHere.forgetOne(key) // what was seen in it was seen in the other file
      return null
    }],
    ['POST', '/api/feishu/bot/new', APP, async ({ user, body }) => ({ id: (await (body?.picks ? bots.pick(user) : bots.begin(user, String(body?.name ?? '')))).id })],
    ['POST', '/api/feishu/bot/existing', APP, async ({ user, body }) => ({ id: (await bots.existing(user, login(body))).id })],
    ['POST', '/api/feishu/bot/one/:id/maker', APP, ({ user, params, body }) => people.isMaker(user, ownBot(user, params.id), body.isMe === true)],
    ['POST', '/api/feishu/bot/one/:id/not-me', APP, ({ user, params }) => people.notMe(user, ownBot(user, params.id))],
    ['POST', '/api/feishu/bot/one/:id/link', APP, ({ user, params }) => bots.linkAgain(ownBot(user, params.id))],
    ['PUT', '/api/feishu/bot/one/:id/secret', APP, ({ user, params, body }) => bots.changeSecret(ownBot(user, params.id), login(body))],
    ['PATCH', '/api/feishu/bot/one/:id', APP, ({ user, params, body }) => {
      const bot = ownBot(user, params.id)
      if (body.isOn !== undefined) bots.turn(bot, Boolean(body.isOn))
      if (body.tellsOff !== undefined) records.changeBot(bot.id, { tellsOff: Boolean(body.tellsOff) })
    }],
    ['DELETE', '/api/feishu/bot/one/:id', APP, ({ user, params }) => bots.remove(ownBot(user, params.id))],
    // Who answers for it, wherever nobody else was chosen.
    ['PUT', '/api/feishu/bot/one/:id/bound', APP, ({ user, params, body }) => {
      answerers.followSharing()
      return canUndo(user, places.bind(user, ownBot(user, params.id), chosen(user, body)))
    }],
    ['DELETE', '/api/feishu/bot/one/:id/bound', APP, ({ user, params }) => canUndo(user, places.unbind(ownBot(user, params.id)))]
  ]

  const placing = [
    ['POST', '/api/feishu/bot/reach', APP, ({ user, body }) => {
      // Nothing of it is written down for that: they have not connected it yet. A newer plugin asks its own computer.
      const answerer = body.local ? answerers.lookAt(user, onTheirs(body.local)) : chosen(user, body)
      if (answerer.ownerId !== user.id) throw new Refusal(403, 'forbidden', '只能看你自己的会话')
      return readOnlyWay(answerer) === 'asked' ? { reads: null } : copies.reach(answerer)
    }],
    ['GET', '/api/feishu/bot/places/:id/asks', APP, ({ user, params }) => listing.askedIn(user, placeToChange(user, params.id))],
    // Its owner has read what was asked there until then.
    ['PUT', '/api/feishu/bot/places/:id/seen', APP, ({ user, params, body }) => {
      const place = placeToChange(user, params.id)
      const until = Math.min(Number(body.until) || 0, now())
      if (until > place.seenAt) records.changePlace(place.id, { seenAt: until })
    }],
    // Who is in a group, for its owner to name some of them.
    ['GET', '/api/feishu/bot/places/:id/people', APP, async ({ user, params }) => {
      const place = placeToChange(user, params.id)
      const people = place.kind === 'group' ? await clientOf(place.botId)?.peopleIn(place.chatId).catch(({ message }) => { throw new Refusal(502, 'feishu_away', `没有读到群里有谁：${message}`) }) : []
      if (!people) throw new Refusal(502, 'feishu_away', '机器人现在没有连上飞书，读不到群里有谁')
      const { company: ours } = records.bot(place.botId)
      return people.map(({ openId, name, company }) => ({ openId, name, isNamed: records.isActor(place.id, openId), isOutside: Boolean(ours && company && company !== ours) }))
    }],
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
    // Nobody answered there when it was asked: then it is for whoever the bot belongs to.
    if (ask.ownerId === null) ownBot(user, ask.botId)
    else if (ask.ownerId !== user.id) throw new Refusal(403, 'forbidden', '只有会话的主人能处理')
    return ask
  }
  const asking = [
    ['POST', '/api/feishu/bot/asks/:id/again', APP, ({ user, params, body }) => {
      const ask = asked(user, params.id)
      const other = body.isTied ? places.answererAt(placeOf(ask)) : isChosen(body) ? chosen(user, body) : null
      if (body.isTied && !other) throw new Refusal(409, 'gone', '那里还没有接会话')
      if (other && other.ownerId !== user.id) throw new Refusal(403, 'forbidden', '只能换成你自己的会话')
      return bringing.bringAgain(ask, other)
    }]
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
    ['PUT', '/api/feishu/bot/me/email', APP, ({ user, body }) => people.hearAddress(user.id, body.email, String(body.login ?? '').slice(0, 100))],
    // Only an older panel still has a switch for that.
    ['PUT', '/api/feishu/bot/me/tells-all', APP, () => { throw new Refusal(410, 'gone', '这一项去掉了：会话等你批准时，Orca 自己会提醒你') }],
    ['POST', '/api/feishu/bot/me/sign-in', APP, ({ user, body }) => people.signIns.begin(user.id, ownBot(user, text(body.bot, 'bot')))],
    ['DELETE', '/api/feishu/bot/me/sign-in', APP, ({ user }) => people.signIns.stop(user.id)],
    ['DELETE', '/api/feishu/bot/me', APP, ({ user }) => people.signOut(user.id)]
  ]
  return [...reading, ...making, ...placing, ...asking, ...saying, ...oneself]
}
