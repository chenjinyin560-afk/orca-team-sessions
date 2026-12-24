/**
 * Where people speak with a bot, and who answers there: a group has one, and so has the private chat of each person. A
 * session answers in one group at most: of two groups neither would know what the other one spoke about, and the agent
 * would mix them up. An Orca Bot may answer in several, as it has a chat of its own for each topic.
 */
import { Refusal } from '../../http.mjs'
import { isNew } from './answerers.mjs'
import { COLORS } from './cards.mjs'
import { SAYS } from './words.mjs'

const LOOKS = { group: { reply: 'thread', style: 'plain' }, own: { reply: 'quote', style: 'steps' } }
const SAME = { head: '{会话名}', color: 'blue' }
const CHOICES = { reply: ['thread', 'quote'], style: ['plain', 'steps', 'stream'], color: COLORS }
/** How it answers, as opposed to who does. */
const LOOK = ['reply', 'style', 'head', 'color']
const MAX_HEAD = 40
/** Nobody answers there. */
const cut = { sessionId: null, sessionTitle: null, sessionOwner: null, tiedBy: null, hands: false }

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>,
 *   tell: Function, clientOf: (botId: string) => any, say: (place: object, words: string) => unknown, noteDeed: Function, log: (line: string) => void }} server
 *   `say`: the bot says this in a place, by itself
 */
export function createPlaces({ store, records, rules, answerers, tell, clientOf, say, noteDeed, log }) {
  return { group, own, claim, refresh, removed, tie, untie, change, likeThis, answererAt, watch }

  // ----- where -----

  /** A group that the bot is in, also one that it has just been told of. */
  function group(bot, chatId, name = '') {
    const known = records.group(bot.id, chatId)
    if (known) return known
    // The next one looks like the first, as somebody has set that up already.
    const like = records.placesOf(bot.id).find(({ kind }) => kind === 'group')
    const look = like ? Object.fromEntries(LOOK.map((one) => [one, like[one]])) : { ...LOOKS.group, ...SAME }
    const place = records.addPlace({ botId: bot.id, kind: 'group', chatId, name, ...look })
    void lookAt(place)
    return place
  }

  /** What it is called now, how many read it, and whether there are people from elsewhere. */
  async function lookAt({ id, botId, chatId }) {
    const chat = await clientOf(botId)?.chat(chatId).catch((error) => log(`没能读到群的名字：${error.message}`))
    if (chat && !chat.isOpen) return removed(botId, chatId)
    if (chat) records.changePlace(id, { name: chat.name, people: chat.people, isExternal: chat.isExternal })
  }

  /** Each time that a bot is connected: it may have been put into groups and out of others meanwhile. */
  async function refresh(bot) {
    const chats = await clientOf(bot.id)?.chats().catch((error) => log(`没能读到机器人在哪些群里：${error.message}`))
    if (!chats) return
    const there = new Set(chats.map(({ id }) => id))
    for (const { chatId, kind } of records.placesOf(bot.id)) if (kind === 'group' && !there.has(chatId)) removed(bot.id, chatId)
    for (const { id, name } of chats) group(bot, id, name)
    for (const place of records.placesOf(bot.id)) if (place.kind === 'group') await lookAt(place)
  }

  /** The bot was put out of a group. Should it come back, somebody has to say again who answers there: other people may be in it by then. */
  function removed(botId, chatId) {
    const place = records.group(botId, chatId)
    if (!place) return
    records.dropPlace(place.id)
    const answerer = whoIsAt(place)
    if (answerer) tell([answerer.ownerId], 'notice', { text: `机器人被移出了飞书群「${place.name}」，你的「${answerer.title || '新会话'}」不再在那里答` })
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
    if (member) records.dropPlace(stranger.id)
    else records.changePlace(stranger.id, { userId, openId: null, sessionId: null, sessionTitle: null, sessionOwner: null, tiedBy: null })
  }

  // ----- who answers -----

  function whoIsAt({ sessionId, sessionTitle, tiedBy }) {
    return answerers.find(sessionId, { title: sessionTitle, ownerId: tiedBy })
  }

  /**
   * Who answers there, if they still may: a session that is shared with the whole team where a group reads it; one that
   * whoever chats privately may still write into; for somebody who is not in the team, as long as its owner shares it at all.
   */
  function answererAt(place) {
    const answerer = whoIsAt(place)
    return answerer && isFor(answerer, place) ? answerer : null
  }

  function isFor({ key, session, ownerId }, { kind, botId, userId, openId }) {
    if (kind === 'group') return !session || session.visibility === 'team'
    if (!userId) return (!session || session.visibility !== 'private') && (records.isLetIn(key, botId, openId) || isNew(key))
    return session ? ['owner', 'edit'].includes(store.roleOf(userId, session)) : ownerId === userId
  }

  /**
   * From now on, this one answers there. In a group everybody who is in it reads the answers, so all of the team may see
   * the session as well; whoever may write into it stays as it is.
   * @param {import('./answerers.mjs').Answerer} answerer @param {{ hands?: boolean }} [how] `hands`: only of a group
   * @returns {() => void} takes it back, as long as nothing else was changed there
   */
  function tie(user, place, answerer, { hands = false } = {}) {
    if (!rules.mayTie(user, answerer, place)) throw new Refusal(403, 'forbidden', place.kind === 'group' ? '只有会话的主人能把它接到群里' : '你不能往这个会话里发话，所以接不了')
    if (place.isExternal) throw new Refusal(409, 'external', '这个群里有公司外面的人，先不能接：回答会给他们看到')
    const { key, title, owner, ownerId, session } = answerer
    const elsewhere = place.kind === 'group' && session ? records.placesWith(key).filter((one) => one.kind === 'group' && one.id !== place.id) : []
    const before = [place, ...elsewhere].map(({ id, sessionId, sessionTitle, sessionOwner, tiedBy, hands: did }) => [id, { sessionId, sessionTitle, sessionOwner, tiedBy, hands: did }])
    const access = session && { visibility: session.visibility, role: session.role, grants: store.grantsOf(key) }
    const opens = Boolean(session) && (place.kind === 'group' ? session.visibility !== 'team' : !place.userId && session.visibility === 'private')
    records.together(() => {
      for (const { id } of elsewhere) records.changePlace(id, cut)
      // Of a session, `tiedBy` is who did it; of anything else, whose it is, which only its owner can do.
      records.changePlace(place.id, { sessionId: key, sessionTitle: title, sessionOwner: owner, tiedBy: session ? user.id : ownerId, ...(place.kind === 'group' && { hands: Boolean(hands) }) })
      // Those who may write there keep that: the store takes them beside a session that is for the whole team, too.
      if (opens) store.setAccess(key, place.kind === 'group' ? { visibility: 'team', role: 'view', grants: access.grants } : { visibility: 'people', role: 'view', grants: [] })
    })
    if (place.kind === 'group') noteDeed(user, `把「${title || '新会话'}」接到了飞书群「${place.name}」，群里 ${place.people} 人看得到回答${hands ? '，也能叫它动手' : ''}`, [], session ?? undefined)
    if (opens) tellOf(key)
    return () => {
      if (records.place(place.id)?.sessionId !== key) return
      records.together(() => {
        for (const [id, was] of before) if (records.place(id)) records.changePlace(id, was)
        if (opens && store.getSession(key)) store.setAccess(key, access)
      })
      if (opens) tellOf(key)
    }
  }

  function untie(place) {
    const { sessionId, sessionTitle, sessionOwner, tiedBy, hands } = place
    records.changePlace(place.id, cut)
    return () => {
      if (records.place(place.id)?.sessionId === null) records.changePlace(place.id, { sessionId, sessionTitle, sessionOwner, tiedBy, hands })
    }
  }

  function tellOf(sessionId) {
    const session = store.getSession(sessionId)
    if (session) tell(store.listUsers().map(({ id }) => id), 'sessions', { ownerId: session.ownerId })
  }

  // ----- how it answers -----

  /** @param {object} asked what somebody changed in their panel; what is not among these is not looked at */
  function change(place, asked) {
    const part = {}
    for (const [name, allowed] of Object.entries(CHOICES)) {
      if (asked[name] === undefined) continue
      if (!allowed.includes(asked[name])) throw new Refusal(400, 'bad_input', `${name} 不对`)
      part[name] = asked[name]
    }
    if (asked.head !== undefined) part.head = headFrom(asked.head)
    if (place.kind === 'group') for (const name of ['hands', 'strangers']) if (asked[name] !== undefined) part[name] = Boolean(asked[name])
    return records.changePlace(place.id, part)
  }

  /** On one line, and nothing in it that calls somebody or leads somewhere. */
  function headFrom(typed) {
    const head = String(typed).replace(/[\x00-\x1f\x7f]/g, ' ').trim()
    if ([...head].length > MAX_HEAD) throw new Refusal(400, 'bad_input', `消息头太长了，最多 ${MAX_HEAD} 个字`)
    if (/@|https?:|<|\]\(/i.test(head)) throw new Refusal(400, 'bad_input', '消息头里不能放 @、链接和尖括号')
    return head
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
    for (const place of records.allPlaces()) {
      if (!place.sessionId || answererAt(place)) continue
      records.changePlace(place.id, cut)
      if (place.kind === 'group') {
        void say(place, SAYS.ownerCutOff(place.sessionOwner, place.sessionTitle))
        if (place.tiedBy) tell([place.tiedBy], 'notice', { text: `「${place.sessionTitle}」不再在飞书群「${place.name}」里答：它停止共享了，或者已经删掉` })
      } else void say(place, SAYS.goneFor(place.sessionTitle))
    }
  }
}
