/**
 * Where people speak with a bot, and who answers there. Its maker says once who answers for the bot (`bind`), and that is so
 * in each group that it is in or comes into, and in everybody's private chat with it. Any of these can have another one,
 * and each topic, too.
 *
 * In a group everybody reads the answers. So who answers there is chosen, and anything is answered there, only while Feishu
 * says that there is nobody of another company in it; what it said a while ago is asked again (`lookAgain`).
 */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { unwaited } from '../../unasked.mjs'
import { isNew } from './answerers.mjs'
import { introduction } from './bots.mjs'
import { COLORS } from './cards.mjs'
import { answersEverybody, readOnlyWay, waitsForOk, whyNotThere } from './rules.mjs'
import { HERE_WORDS, SAYS, TITLE } from './words.mjs'

const LOOKS = { group: { reply: 'thread', style: 'plain' }, own: { reply: 'quote', style: 'steps' } }
/** Not everybody who reads the answers can open the session, or is to know what it is called: that stands there only once its owner has written it into the heading, and by itself in the owner's own chat alone. */
const SAME = { head: '', color: 'blue' }
const CHOICES = { reply: ['thread', 'quote'], style: ['plain', 'steps', 'stream'], color: COLORS }
/** For so long something can be taken back. */
export const UNDO_LASTS = 10 * 60_000
/** How it answers, as opposed to who does. */
const LOOK = ['reply', 'style', 'head', 'headAt', 'color']
const MAX_HEAD = 40
const MOST_ACTORS = 100
/**
 * For so long it holds who is in a group while somebody asks something there, and so long when its page is opened. Where nobody asks anything it is looked at
 * seldom, as Feishu says itself when a group changes, and each time counts for the whole company: see bots.mjs. Where Feishu did not say it, every minute for the first hour, and every hour after that.
 */
const HOUR = 60 * 60_000
const [FRESH, AT_ONCE, SELDOM] = [60_000, 5_000, 6 * HOUR]
/** In which groups a bot is, is not read more often than this, however often its connection breaks. */
const READ_AGAIN = 10 * 60_000

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>,
 *   tell: Function, clientOf: (botId: string) => any, say: (place: object, words: string) => unknown, noteOwn: Function, notes: { leave: (userId: string, note: { key: string, kind: string, text: string, isNews?: boolean }) => void }, log: (line: string) => void }} server
 *   `say`: the bot says this in a place, by itself
 */
export function createPlaces({ store, records, rules, answerers, tell, clientOf, say, noteOwn, notes, log }) {
  /** Group -> when Feishu was asked about it last, and the asking. */
  const looks = new Map()
  /** Group -> since when Feishu does not say who is in it. */
  const unsaidSince = new Map()
  /** Bot -> when it was read in which groups it is, and whether it was connected anew too soon after that. */
  const refreshed = new Map()
  return { group, lookAgain, isOpened, own, claim, refresh, removed, tie, tieTopic, untie, bind, unbind, partFromOthers, nameThoseOfBefore, change, likeThis, answererAt, watch }

  // ----- where -----

  /** A group that the bot is in, also one that it has just been told of. */
  function group(bot, chatId, name = '') {
    const known = records.group(bot.id, chatId)
    if (known) return known
    // The next one looks like the first, as somebody has set that up already.
    const like = records.placesOf(bot.id).find(({ kind }) => kind === 'group')
    const look = like ? Object.fromEntries(LOOK.map((one) => [one, like[one]])) : { ...LOOKS.group, ...SAME }
    const place = records.addPlace({ botId: bot.id, kind: 'group', chatId, name, ...look })
    void unwaited(log, async () => greet(bot, await lookAgain(place)))
    return place
  }

  /** Somebody answers there already, as for the whole bot: the people in it hear whom they can ask. */
  function greet(bot, place) {
    const answerer = place?.kind === 'group' && place.follows && !waitsForOk(place) ? answererAt(place) : null
    if (answerer) void say(place, introduction(bot, answerer, place))
  }

  /**
   * What a group is called now, how many read it, and whether there are people of other companies. Feishu tells when somebody
   * comes, and it is asked at once then; an app that was set up by hand may not hear that. @param {object} place @param {number} [fresh] what was heard within this time holds
   * @returns {Promise<object | undefined>} the place as it is now; undefined when the bot is not in it any more
   */
  async function lookAgain(place, fresh = FRESH) {
    if (place.kind !== 'group') return records.place(place.id)
    while (looks.get(place.id)?.going) await looks.get(place.id).going
    const { at = 0 } = looks.get(place.id) ?? {}
    if (now() - at >= fresh) {
      const asking = lookAt(place)
      looks.set(place.id, { at: now(), going: asking })
      await asking.finally(() => looks.set(place.id, { at: now(), going: null }))
    }
    return records.place(place.id)
  }

  function whenDue({ id, isExternal }) {
    if (isExternal !== null) return SELDOM
    if (!unsaidSince.has(id)) unsaidSince.set(id, now())
    return now() - unsaidSince.get(id) < HOUR ? FRESH : HOUR
  }

  async function lookAt({ id, botId, chatId }) {
    const chat = await Promise.resolve(clientOf(botId)?.chat(chatId)).catch((error) => log(`没能读到群里有谁：${error.message}`))
    if (chat) unsaidSince.delete(id)
    if (chat && !chat.isOpen) return removed(botId, chatId)
    if (chat) return void records.changePlace(id, { name: chat.name, people: chat.people, isExternal: chat.isExternal, ...(!chat.isExternal && { outsideOk: true }) }) // it goes on when somebody from outside comes later
    // What was so before may not be so any more: until Feishu says it again, nobody knows.
    if (records.place(id)?.isExternal === false) records.changePlace(id, { isExternal: null })
  }

  /** Its owner has opened the page of this place. */
  function isOpened(bot, id) {
    const place = records.place(id)
    if (place?.botId === bot.id) void unwaited(log, () => lookAgain(place, AT_ONCE))
  }

  /** Each time that a bot is connected: it may have been put into groups and out of others meanwhile. */
  async function refresh(bot) {
    const { at = 0 } = refreshed.get(bot.id) ?? {}
    const isSoon = now() - at < READ_AGAIN
    refreshed.set(bot.id, { at: isSoon ? at : now(), isDue: isSoon })
    if (isSoon) return // `watch` does it then
    const chats = await clientOf(bot.id)?.chats().catch((error) => log(`没能读到机器人在哪些群里：${error.message}`))
    if (!chats) return
    const there = new Set(chats.map(({ id }) => id))
    for (const { chatId, kind } of records.placesOf(bot.id)) if (kind === 'group' && !there.has(chatId)) removed(bot.id, chatId)
    for (const { id, name } of chats) group(bot, id, name)
    for (const place of records.placesOf(bot.id)) if (place.kind === 'group') await lookAgain(place, 0)
  }

  /** The bot was put out of a group. Should it come back, somebody has to say again who answers there: other people may be in it by then. */
  function removed(botId, chatId) {
    const place = records.group(botId, chatId)
    if (!place) return
    records.dropPlace(place.id)
    looks.delete(place.id)
    const answerer = place.follows ? null : whoIsAt(place)
    if (answerer) tell([answerer.ownerId], 'notice', { text: `机器人被移出了飞书群「${place.name}」，${answerer.title || answerer.kind === 'new' ? `你的「${answerer.title || '新会话'}」` : HERE_WORDS}不再在那里答` })
  }

  /** The private chat of a person; made when they first say something, or choose in their panel who answers there. @param {{ botId: string, openId?: string, user: { id: string, name: string } | null, name?: string }} person */
  function own({ botId, openId = null, user, name = '' }, chatId = null) {
    const known = user ? records.ownOfUser(botId, user.id) : records.ownOfPerson(botId, openId)
    if (!known) return records.addPlace({ botId, kind: 'own', chatId, name, ...(user ? { userId: user.id } : { openId }), ...LOOKS.own, ...SAME, ...headFor(botId, user?.id) })
    return chatId && known.chatId !== chatId ? records.changePlace(known.id, { chatId }) : known
  }

  /** Whoever wrote as a stranger has shown who they are: their private chat is a member's from now on, and what their panel has set up for it holds. */
  function claim(botId, openId, userId) {
    const [stranger, member] = [records.ownOfPerson(botId, openId), records.ownOfUser(botId, userId)]
    if (!stranger) return
    if (member) return records.dropPlace(stranger.id)
    records.untieAll(stranger.id)
    records.changePlace(stranger.id, { userId, openId: null, ...(stranger.headAt === null && headFor(botId, userId)) })
  }

  function headFor(botId, userId = null) {
    return userId !== null && userId === records.bot(botId).madeBy && { head: TITLE }
  }

  // ----- who answers -----

  function whoIsAt({ sessionId, sessionTitle, tiedBy }) {
    return answerers.find(sessionId, { title: sessionTitle, ownerId: tiedBy })
  }

  /**
   * Who answers there, if they still can. With whom the session is shared has nothing to do with it: its owner has connected it there.
   */
  function answererAt(place) {
    const answerer = whoIsAt(place)
    return answerer && isFor(answerer, place) ? answerer : null
  }

  function isFor(answerer, place) {
    return whyNotThere(place, answerer) === ''
  }

  /**
   * From now on, this one answers there. Nobody else gets to see the session by that.
   * @param {import('./answerers.mjs').Answerer} answerer @param {{ hands?: boolean }} [how] only of a group: its owner may have it do something there, and names who else
   * @returns {() => void} takes it back, as long as nothing else was changed there
   */
  function tie(user, place, answerer, { hands = false } = {}) {
    const { key, title, owner, ownerId, session } = answerer
    const isGroup = place.kind === 'group'
    if (!rules.mayTie(user, answerer, records.bot(place.botId))) throw new Refusal(403, 'forbidden', '只有机器人的主人，能让自己的会话来答')
    const unfit = whyNotThere({ ...place, canAct: hands || place.canAct }, answerer)
    if (unfit) throw new Refusal(409, 'only_answers', unfit)
    const [before, { canAct, actAll, actBy }] = [records.tieRow(place.id), place]
    records.together(() => {
      // Of a session, `tiedBy` is who did it; of anything else, whose it is, which only its owner can do.
      records.tie(place.id, null, { sessionId: key, sessionTitle: title, sessionOwner: owner, tiedBy: session ? user.id : ownerId })
      if (isGroup) records.changePlace(place.id, { outsideOk: true }) // who is in it was said before
      if (isGroup && hands && !canAct) records.changePlace(place.id, { canAct: true, actAll: false, actBy: ownerId })
    })
    // The name of one that is not shared is only its owner's to know.
    if (isGroup) noteOwn(user, `把${answerer.kind === 'session' && !session ? '自己电脑上的一个会话' : `「${title || '新会话'}」`}接到了飞书群「${place.name}」，群里 ${place.people} 人看得到回答${hands ? '，也能叫它动手' : answersEverybody(answerer, place) ? '，每个人都能问' : '，只答他和他点名的人'}`, session ?? undefined)
    return () => {
      if (records.tieRow(place.id)?.session_id !== key) return
      records.together(() => {
        records.putBack(place.id, before)
        records.changePlace(place.id, { canAct, actAll, actBy })
      })
    }
  }

  /** The same for one topic of it: elsewhere in that place whoever answered before goes on. */
  function tieTopic(user, place, threadId, answerer) {
    const { key, title, owner, ownerId, session } = answerer
    if (!rules.mayTie(user, answerer, records.bot(place.botId))) throw new Refusal(403, 'forbidden', '只有机器人的主人，能让自己的会话来答')
    const unfit = whyNotThere(place, answerer)
    if (unfit) throw new Refusal(409, 'only_answers', unfit)
    records.tie(place.id, threadId, { sessionId: key, sessionTitle: title, sessionOwner: owner, tiedBy: session ? user.id : ownerId })
  }

  function untie(place) {
    const was = records.tieRow(place.id)
    records.untie(place.id)
    noteLeft([records.place(place.id)])
    return () => {
      if (records.place(place.id) && !records.tieRow(place.id)) records.putBack(place.id, was)
    }
  }

  // ----- who answers for a bot -----

  /**
   * From now on, this one answers wherever nobody else was chosen: in the groups that the bot is in and comes into, and in
   * every private chat with it. Nobody else gets to see the session by that: what others ask is answered by a copy.
   * @returns {() => void} takes it back
   */
  function bind(user, bot, answerer) {
    if (!rules.mayTie(user, answerer, bot)) throw new Refusal(403, 'forbidden', '只有机器人的主人，能让它由自己的一个会话来答')
    if (answerer.kind === 'new') throw new Refusal(409, 'only_answers', '先开好一个会话，再来绑')
    const before = records.boundRow(bot.id)
    records.bind(bot.id, { sessionId: answerer.key, sessionTitle: answerer.title, sessionOwner: answerer.owner, tiedBy: user.id })
    if (!before) for (const place of records.placesOf(bot.id)) greet(bot, place)
    return backTo(bot.id, answerer.key, before)
  }

  function unbind(bot) {
    const before = records.boundRow(bot.id)
    records.unbind(bot.id)
    noteLeft(records.placesOf(bot.id))
    return backTo(bot.id, undefined, before)
  }

  /** As long as nothing else was said since. */
  function backTo(botId, key, before) {
    return () => {
      if (records.bot(botId) && records.boundRow(botId)?.session_id === key) records.putBoundBack(botId, before)
    }
  }

  /**
   * Before a bot was its maker's alone, a colleague could have a session of theirs answer in a group of it, and in their private chat. They
   * can neither see nor end that any more: so it ends, and their panel tells them. In Feishu nothing is said about it.
   */
  function partFromOthers() {
    for (const place of records.allPlaces()) {
      const [answerer, { madeBy }] = [whoIsAt(place), records.bot(place.botId)]
      if (!answerer || answerer.ownerId === madeBy) continue
      records.untieAll(place.id)
      const which = answerer.session ? `你的会话「${answerer.title}」` : HERE_WORDS
      notes.leave(answerer.ownerId, { key: `feishu parted ${place.id}`, kind: 'bot.parted', text: `${which}原来接在 ${store.findUser(madeBy)?.name ?? '同事'} 的机器人上，现在断开了：机器人改成各人用各人的。还要在飞书里答，就接到你自己的机器人上`, isNews: true })
    }
  }

  // ----- how it answers -----

  /** @param {{ id: string }} user @param {object} asked what somebody changed in their panel; what is not among these is not looked at */
  function change(user, place, asked) {
    const part = {}
    for (const [name, allowed] of Object.entries(CHOICES)) {
      if (asked[name] === undefined) continue
      if (!allowed.includes(asked[name])) throw new Refusal(400, 'bad_input', `${name} 不对`)
      part[name] = asked[name]
    }
    if (asked.head !== undefined) Object.assign(part, { head: headFrom(asked.head), headAt: now() })
    // `hands`: as an older panel says it.
    const canAct = asked.canAct ?? asked.hands
    if (canAct !== undefined) letAct(user, place, { ...asked, canAct })
    if (asked.actor) nameOne(user, records.place(place.id), asked.actor)
    // In a private chat there is one whom it can be about, and its owner has just decided that.
    if (asked.isUnnamedRead || (place.kind === 'own' && canAct !== undefined)) records.forgetUnnamed(place.id)
    if (place.kind === 'group' && asked.outsideOk !== undefined) part.outsideOk = Boolean(asked.outsideOk)
    const is = records.changePlace(place.id, part)
    if (waitsForOk(place) && !waitsForOk(is)) greet(records.bot(is.botId), is)
    return is
  }

  /**
   * What it may do there, and for whom. Whoever's session answers says so, whose computer it is on; anyone who may change the
   * place can take it back.
   * @param {{ canAct: boolean, actAll?: boolean }} asked
   */
  function letAct(user, place, { canAct, actAll }) {
    if (!place.sessionId) throw new Refusal(409, 'no_answerer', '先选一个会话来答，再说能不能动手')
    if (canAct && !rules.mayGiveHands(user, place)) throw new Refusal(403, 'forbidden', '只有答题的会话的主人，能让它动手')
    if (!canAct && isNew(place.sessionId)) throw new Refusal(409, 'only_answers', SAYS.newCanAct)
    telling(user, place, () => records.changePlace(place.id, { canAct: Boolean(canAct), ...(canAct && { actBy: user.id }), ...(actAll !== undefined && { actAll: Boolean(actAll) }) }))
  }

  /**
   * Its owner names one more of a group, or takes one of them back. One at a time: another computer of theirs can still show whom they have
   * taken back meanwhile, and with all of them it would bring those back. @param {{ openId: string, name: string, isNamed: boolean }} actor
   */
  function nameOne(user, place, { openId, name, isNamed }) {
    if (!rules.mayGiveHands(user, place)) throw new Refusal(403, 'forbidden', '只有答题的会话的主人，能点名谁叫得动它')
    if (isNamed && !place.canAct && !isOnlyForNamed(place)) throw new Refusal(409, 'only_answers_now', '这里刚刚改成了只回答，没有点名')
    if (isNamed && records.actorsOf(place.id).length >= MOST_ACTORS) throw new Refusal(409, 'too_many', `最多点名 ${MOST_ACTORS} 个人`)
    telling(user, place, () => {
      if (isNamed && !place.canAct) records.changePlace(place.id, { canAct: true, actAll: false, actBy: user.id })
      if (isNamed) records.addActor(place.id, { openId: String(openId), name: String(name ?? '').slice(0, 60) })
      else records.dropActor(place.id, String(openId))
    })
  }

  /** Nothing keeps some agents from doing more than answering: there, whom it answers at all is said by who may have it do something. */
  function isOnlyForNamed(place) {
    const answerer = whoIsAt(place)
    return answerer !== null && readOnlyWay(answerer) === 'asked'
  }

  /** The people there hear who can have it do something, once that is another one. */
  function telling(user, place, work) {
    const was = whoActs(place)
    records.together(work)
    const is = whoActs(records.place(place.id))
    if (is === was) return
    noteOwn(user, `${is ? `让飞书里的「${place.name || '私聊'}」能叫它动手：${is}` : `收回了飞书里的「${place.name || '私聊'}」叫它动手`}`)
    const words = isOnlyForNamed(place) ? !is ? SAYS.onlyLetIn : place.kind === 'own' ? SAYS.answersYou : SAYS.answersThese(is)
      : is ? SAYS.canAct(is) : SAYS.answersOnly
    void say(records.place(place.id), words)
  }

  /**
   * Before people could be named in a group, those had it do something who may write into the session, and whom its owner had
   * let into it from there. They stand there by name now, where each can be taken back.
   */
  function nameThoseOfBefore() {
    for (const place of records.allPlaces()) {
      const answerer = place.kind === 'group' && place.canAct === null && records.tieRow(place.id)?.hands ? whoIsAt(place) : null
      if (!answerer) continue
      const mayWrite = answerer.session ? records.knownTo(place.botId).filter(({ userId }) => store.roleOf(userId, answerer.session) === 'edit') : []
      records.changePlace(place.id, { canAct: true, actAll: false, actBy: answerer.ownerId })
      records.setActors(place.id, [...mayWrite.map(({ openId, name }) => ({ openId, name })), ...records.letInto(answerer.key, place.botId)])
    }
  }

  /** In words; '' where it only answers. */
  function whoActs({ id, kind, canAct, actAll, tiedBy, sessionOwner }) {
    if (!canAct) return ''
    if (kind === 'own') return '你'
    if (actAll) return '群里所有人'
    return [sessionOwner ?? store.findUser(tiedBy)?.name, ...records.actorsOf(id).map(({ name }) => name)].filter(Boolean).join('、')
  }

  /** All groups of the bot answer like this one from now on. @returns {() => void} takes it back */
  function likeThis(place) {
    const groups = records.placesOf(place.botId).filter(({ kind }) => kind === 'group')
    records.together(() => groups.forEach(({ id }) => records.changePlace(id, Object.fromEntries(LOOK.map((one) => [one, place[one]])))))
    return () => records.together(() => groups.forEach((was) => records.place(was.id) && records.changePlace(was.id, Object.fromEntries(LOOK.map((one) => [one, was[one]])))))
  }

  // ----- what goes away -----

  function noteLeft(places) {
    for (const { id, sessionId, leftAt } of places) if (!sessionId && leftAt === null) records.changePlace(id, { leftAt: now() })
  }

  /** What was asked in a place goes with whoever answered there, as soon as that cannot be taken back any more. */
  function forgetLeft() {
    for (const { id, sessionId, leftAt } of records.allPlaces()) {
      if (leftAt === null || (!sessionId && now() - leftAt < UNDO_LASTS)) continue
      if (!sessionId) records.forgetAsked(id)
      records.changePlace(id, { leftAt: null })
    }
  }

  /** Sessions that may not answer any more where they did: whoever is there hears it once, and nobody answers there then. */
  function watch() {
    for (const [botId, { at, isDue }] of refreshed) {
      const bot = isDue && now() - at >= READ_AGAIN && records.bot(botId)
      if (bot) void unwaited(log, () => refresh(bot))
    }
    answerers.followSharing()
    forgetLeft()
    for (const place of records.allPlaces()) {
      if (place.kind === 'group' && (place.sessionId || place.isExternal === null)) void unwaited(log, () => lookAgain(place, whenDue(place)))
      if (place.follows || !place.sessionId || answererAt(place)) continue
      records.untie(place.id)
      void say(place, place.kind === 'group' ? SAYS.ownerCutOff(place.sessionOwner) : SAYS.goneFor(place.sessionTitle))
      if (place.kind === 'group' && place.tiedBy) tell([place.tiedBy], 'notice', { text: `${place.sessionTitle ? `「${place.sessionTitle}」` : HERE_WORDS}不再在飞书群「${place.name}」里答：它已经不在了` })
    }
    for (const bound of records.allBound()) {
      if (answerers.find(bound.sessionId, { title: bound.sessionTitle, ownerId: bound.tiedBy })) continue
      records.unbind(bound.botId)
      tell([bound.tiedBy], 'notice', { text: `机器人「${records.bot(bound.botId)?.name}」没有会话来答了：${bound.sessionTitle ? `「${bound.sessionTitle}」` : HERE_WORDS}已经不在了。给它另选一个` })
    }
  }
}

/** On one line, and nothing in it that calls somebody or leads somewhere. */
function headFrom(typed) {
  const head = String(typed).replace(/[\x00-\x1f\x7f]/g, ' ').trim()
  if ([...head].length > MAX_HEAD) throw new Refusal(400, 'bad_input', `消息头太长了，最多 ${MAX_HEAD} 个字`)
  if (/@|https?:|<|\]\(/i.test(head)) throw new Refusal(400, 'bad_input', '消息头里不能放 @、链接和尖括号')
  return head
}
