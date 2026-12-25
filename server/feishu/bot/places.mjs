/**
 * Where people speak with a bot, and who answers there: a group has one, and so has the private chat of each person, and
 * each topic can have another one. A session answers in one group at most: of two groups neither would know what the other
 * one spoke about, and the agent would mix them up. An Orca Bot may answer in several, as it has a chat of its own for each
 * topic.
 *
 * In a group everybody reads the answers. So who answers there is chosen, and anything is answered there, only while Feishu
 * says that there is nobody of another company in it; what it said a while ago is asked again (`lookAgain`).
 */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { unwaited } from '../../unasked.mjs'
import { isNew } from './answerers.mjs'
import { COLORS } from './cards.mjs'
import { answersAll, readOnlyWay, whyNotThere } from './rules.mjs'
import { HERE_WORDS, SAYS } from './words.mjs'

const LOOKS = { group: { reply: 'thread', style: 'plain' }, own: { reply: 'quote', style: 'steps' } }
const SAME = { head: '{会话名}', color: 'blue' }
const CHOICES = { reply: ['thread', 'quote'], style: ['plain', 'steps', 'stream'], color: COLORS }
/** How it answers, as opposed to who does. */
const LOOK = ['reply', 'style', 'head', 'color']
const MAX_HEAD = 40
/** For so long it holds who is in a group; where nobody asks anything, it is looked at more seldom; and Feishu is not asked faster than this. */
const [FRESH, SELDOM, AT_ONCE] = [60_000, 10 * 60_000, 5_000]

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>,
 *   tell: Function, clientOf: (botId: string) => any, say: (place: object, words: string) => unknown, noteOwn: Function, notes: { leave: (userId: string, note: { key: string, kind: string, text: string, isNews?: boolean }) => void }, log: (line: string) => void }} server
 *   `say`: the bot says this in a place, by itself
 */
export function createPlaces({ store, records, rules, answerers, tell, clientOf, say, noteOwn, notes, log }) {
  /** Group -> when Feishu was asked about it last, and the asking. */
  const looks = new Map()
  return { group, lookAgain, own, claim, refresh, removed, tie, untie, partFromOthers, change, likeThis, answererAt, watch }

  // ----- where -----

  /** A group that the bot is in, also one that it has just been told of. */
  function group(bot, chatId, name = '') {
    const known = records.group(bot.id, chatId)
    if (known) return known
    // The next one looks like the first, as somebody has set that up already.
    const like = records.placesOf(bot.id).find(({ kind }) => kind === 'group')
    const look = like ? Object.fromEntries(LOOK.map((one) => [one, like[one]])) : { ...LOOKS.group, ...SAME }
    const place = records.addPlace({ botId: bot.id, kind: 'group', chatId, name, ...look })
    void unwaited(log, () => lookAgain(place))
    return place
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
    if (now() - at >= (place.isExternal === null ? Math.min(AT_ONCE, fresh) : fresh)) {
      const asking = lookAt(place)
      looks.set(place.id, { at: now(), going: asking })
      await asking.finally(() => looks.set(place.id, { at: now(), going: null }))
    }
    return records.place(place.id)
  }

  async function lookAt({ id, botId, chatId }) {
    const chat = await Promise.resolve(clientOf(botId)?.chat(chatId)).catch((error) => log(`没能读到群里有谁：${error.message}`))
    if (chat && !chat.isOpen) return removed(botId, chatId)
    if (chat) return void records.changePlace(id, { name: chat.name, people: chat.people, isExternal: chat.isExternal })
    // What was so before may not be so any more: until Feishu says it again, nobody knows.
    if (records.place(id)?.isExternal === false) records.changePlace(id, { isExternal: null })
  }

  /** Each time that a bot is connected: it may have been put into groups and out of others meanwhile. */
  async function refresh(bot) {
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
    const answerer = whoIsAt(place)
    if (answerer) tell([answerer.ownerId], 'notice', { text: `机器人被移出了飞书群「${place.name}」，${answerer.title || answerer.kind === 'new' ? `你的「${answerer.title || '新会话'}」` : HERE_WORDS}不再在那里答` })
  }

  /** The private chat of a person; made when they first say something, or choose in their panel who answers there. @param {{ botId: string, openId?: string, user: { id: string, name: string } | null, name?: string }} person */
  function own({ botId, openId = null, user, name = '' }, chatId = null) {
    const known = user ? records.ownOfUser(botId, user.id) : records.ownOfPerson(botId, openId)
    if (!known) return records.addPlace({ botId, kind: 'own', chatId, name, ...(user ? { userId: user.id } : { openId }), ...LOOKS.own, ...SAME })
    return chatId && known.chatId !== chatId ? records.changePlace(known.id, { chatId }) : known
  }

  /** Whoever wrote as a stranger has shown who they are: their private chat is a member's from now on, and what their panel has set up for it holds. */
  function claim(botId, openId, userId) {
    const [stranger, member] = [records.ownOfPerson(botId, openId), records.ownOfUser(botId, userId)]
    if (!stranger) return
    if (member) return records.dropPlace(stranger.id)
    records.untieAll(stranger.id)
    records.changePlace(stranger.id, { userId, openId: null })
  }

  // ----- who answers -----

  function whoIsAt({ sessionId, sessionTitle, tiedBy }) {
    return answerers.find(sessionId, { title: sessionTitle, ownerId: tiedBy })
  }

  /**
   * Who answers there, if they still may: in a group what `whyNotThere` allows; one that whoever chats privately may still
   * write into; for somebody who is not in the team, one that can only look. Not one that its owner has stopped sharing since.
   */
  function answererAt(place) {
    const answerer = whoIsAt(place)
    return answerer && isFor(answerer, place) ? answerer : null
  }

  function isFor(answerer, place) {
    const [{ key, session, ownerId }, { kind, botId, userId, openId, openTo }] = [answerer, place]
    if ((kind === 'group' || !userId) && (whyNotThere(place, answerer) || (session?.visibility === 'private' && openTo !== 'private'))) return false
    if (kind === 'group') return true
    if (!userId) return records.isLetIn(key, botId, openId)
    return session ? ['owner', 'edit'].includes(store.roleOf(userId, session)) : ownerId === userId
  }

  /**
   * From now on, this one answers there. A copy of it needs nobody else to see the session, and it stays as it is. Where
   * people of the group write into the session itself, all of the team can see it from then on; whoever may write into it stays as it is.
   * @param {import('./answerers.mjs').Answerer} answerer @param {{ hands?: boolean, asksFirst?: boolean }} [how] only of a group, see `Place` in records.mjs
   * @returns {() => void} takes it back, as long as nothing else was changed there
   */
  function tie(user, place, answerer, { hands = false, asksFirst = false } = {}) {
    const { key, title, owner, ownerId, session } = answerer
    const isGroup = place.kind === 'group'
    if (!rules.mayTie(user, answerer, place)) throw new Refusal(403, 'forbidden', isGroup ? '只有会话的主人能把它接到群里' : '你不能往这个会话里发话，所以接不了')
    if (isGroup) requireInside(place)
    // Whoever made the bot chooses for a colleague too: one whom that colleague may not write to would be connected, and answer nothing.
    if (!isGroup && place.userId && !isFor(answerer, place)) throw new Refusal(403, 'forbidden', `${store.findUser(place.userId)?.name ?? '他'} 不能往这个会话里发话，接上也答不了。先在它的共享里让他能发话`)
    const unfit = whyNotThere({ ...place, hands }, answerer, { opens: true })
    if (unfit) throw new Refusal(409, 'only_answers', unfit)
    const elsewhere = isGroup && answerer.kind === 'session' ? records.placesWith(key).filter((one) => one.kind === 'group' && one.id !== place.id) : []
    const before = [place, ...elsewhere].map(({ id }) => [id, records.tieRow(id)])
    const access = session && { visibility: session.visibility, role: session.role, grants: store.grantsOf(key) }
    const opens = isGroup && session !== null && session.visibility !== 'team' && (hands || readOnlyWay(answerer) === 'asked')
    records.together(() => {
      for (const { id } of elsewhere) records.untie(id)
      // Of a session, `tiedBy` is who did it; of anything else, whose it is, which only its owner can do.
      records.tie(place.id, null, { sessionId: key, sessionTitle: title, sessionOwner: owner, tiedBy: session ? user.id : ownerId, openTo: opens ? 'team' : session?.visibility ?? null, hands: isGroup && hands, asksFirst: isGroup && asksFirst })
      // Those who may write there keep that: the store takes them beside a session that is for the whole team, too.
      if (opens) store.setAccess(key, { visibility: 'team', role: 'view', grants: access.grants })
    })
    // The name of one that is not shared is only its owner's to know.
    if (isGroup) noteOwn(user, `把${answerer.kind === 'session' && !session ? '自己电脑上的一个会话' : `「${title || '新会话'}」`}接到了飞书群「${place.name}」，群里 ${place.people} 人看得到回答${hands ? '，也能叫它动手' : answersAll({ kind: 'group', hands, asksFirst }, answerer) ? '，每个人都能问' : ''}`, session ?? undefined)
    if (opens) tellOf(key)
    return () => {
      if (records.place(place.id)?.sessionId !== key) return
      records.together(() => {
        for (const [id, was] of before) if (records.place(id)) records.putBack(id, was)
        if (opens && store.getSession(key)) store.setAccess(key, access)
      })
      if (opens) tellOf(key)
    }
  }

  function requireInside({ isExternal }) {
    if (isExternal) throw new Refusal(409, 'external', '这个群里有公司外面的人，先不能接：回答会给他们看到')
    if (isExternal === null) throw new Refusal(502, 'unclear', '现在问不到飞书这个群里有没有公司外面的人，先不能接。过一会儿再试')
  }

  function untie(place) {
    const was = records.tieRow(place.id)
    records.untie(place.id)
    return () => {
      if (records.place(place.id)?.tieId === null) records.putBack(place.id, was)
    }
  }

  /**
   * Before a bot was its maker's alone, a colleague could have a session of theirs answer in a group of it. They can neither
   * see nor end that any more: so it ends, and their panel tells them. In Feishu nothing is said about it.
   */
  function partFromOthers() {
    for (const place of records.allPlaces()) {
      const [answerer, { madeBy }] = [place.kind === 'group' ? whoIsAt(place) : null, records.bot(place.botId)]
      if (!answerer || answerer.ownerId === madeBy) continue
      records.untieAll(place.id)
      const which = answerer.session ? `你的会话「${answerer.title}」` : '你电脑上的一个会话'
      notes.leave(answerer.ownerId, { key: `feishu parted ${place.id}`, kind: 'bot.parted', text: `${which}原来接在 ${store.findUser(madeBy)?.name ?? '同事'} 的机器人上，现在断开了：机器人改成各人用各人的。还要在飞书里答，就接到你自己的机器人上`, isNews: true })
    }
  }

  function tellOf(sessionId) {
    const session = store.getSession(sessionId)
    if (session) tell(store.listUsers().map(({ id }) => id), 'sessions', { ownerId: session.ownerId })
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
    if (asked.head !== undefined) part.head = headFrom(asked.head)
    if (place.kind === 'group' && asked.strangers !== undefined) part.strangers = Boolean(asked.strangers)
    if (place.kind === 'group' && asked.hands !== undefined) {
      if (!asked.hands && isNew(place.sessionId ?? '')) throw new Refusal(409, 'only_answers', SAYS.newCanAct)
      if (asked.hands && !rules.mayGiveHands(user, place)) throw new Refusal(403, 'forbidden', '只有答题的会话的主人，能让群里叫它动手')
      const answerer = asked.hands && whoIsAt(place)
      const unfit = answerer && whyNotThere({ ...place, hands: true }, answerer)
      if (unfit) throw new Refusal(409, 'share_first', unfit)
      // Whoever else turns this off has not said that the owner answers everybody from now on.
      records.changeTie(place.id, { hands: Boolean(asked.hands), ...(!asked.hands && !rules.mayGiveHands(user, place) && { asksFirst: true }) })
    }
    if (place.kind === 'group' && asked.asksFirst !== undefined) {
      if (!asked.asksFirst && !rules.mayGiveHands(user, place)) throw new Refusal(403, 'forbidden', '只有答题的会话的主人，能让群里每个人都直接问')
      records.changeTie(place.id, { asksFirst: Boolean(asked.asksFirst) })
    }
    return records.changePlace(place.id, part)
  }

  /** All groups of the bot answer like this one from now on. @returns {() => void} takes it back */
  function likeThis(place) {
    const groups = records.placesOf(place.botId).filter(({ kind }) => kind === 'group')
    records.together(() => groups.forEach(({ id }) => records.changePlace(id, Object.fromEntries(LOOK.map((one) => [one, place[one]])))))
    return () => records.together(() => groups.forEach((was) => records.place(was.id) && records.changePlace(was.id, Object.fromEntries(LOOK.map((one) => [one, was[one]])))))
  }

  // ----- what goes away -----

  /** Sessions that may not answer any more where they did: whoever is there hears it once, and nobody answers there then. */
  function watch() {
    records.joinShared()
    for (const place of records.allPlaces()) {
      if (place.kind === 'group' && (place.sessionId || place.isExternal === null)) void unwaited(log, () => lookAgain(place, SELDOM))
      if (!place.sessionId || answererAt(place)) continue
      records.untie(place.id)
      void say(place, place.kind === 'group' ? SAYS.ownerCutOff(place.sessionOwner) : SAYS.goneFor(place.sessionTitle))
      if (place.kind === 'group' && place.tiedBy) tell([place.tiedBy], 'notice', { text: `${place.sessionTitle ? `「${place.sessionTitle}」` : HERE_WORDS}不再在飞书群「${place.name}」里答：它停止共享了，或者已经删掉` })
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
