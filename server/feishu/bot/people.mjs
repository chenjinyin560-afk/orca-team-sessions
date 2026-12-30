/**
 * Who somebody in Feishu is. Feishu calls a person by a name of letters that is another one for each bot, and by nothing
 * else that could be trusted: anybody can call themselves like a colleague. A member of the team is known in one of three ways:
 *
 * - `agreed`: they agreed in Feishu behind a link from their own panel, and Feishu says who that was: as they signed in to the
 *   bot's app, or made the bot and are called the same in Feishu, which is one press for both;
 * - `made`: they made the bot, somebody of another name pressed for it, and they said in their panel that it was them;
 * - `email`: their own computer said with which address they are signed in to 飞书项目, and Feishu found somebody by it.
 *
 * Only `agreed` proves anything. The last one costs nobody anything, and a member could name the address of somebody else, or
 * say that they are whoever pressed. That person would then count as this member in Feishu, and what they write to the bot privately would be read by the member's agent. So
 * they are told in that same chat before it is so, and whom that does not reach is not connected; one press ends it, and the
 * address alone never connects those two again. It takes nobody from anyone, and gives way to whoever has really agreed.
 *
 * To ask Feishu takes a moment, in which a member can sign out, give another address, or agree themselves. What was begun
 * before that comes to nothing (`stampOf`).
 */
import { createHash } from 'node:crypto'
import { Refusal } from '../../http.mjs'
import { cleanName } from '../../names.mjs'
import { unwaited } from '../../unasked.mjs'
import { button, note } from './cards.mjs'
import { createSigningIn } from './signing-in.mjs'
import { createWho } from './who.mjs'
import { SAYS } from './words.mjs'

const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{2,40}$/
/** With these still to be done, a bot can neither look for anybody nor speak to them. */
const NOT_READY = ['confirm', 'refused', 'expired', 'check', 'admin']
export const isReady = ({ setup }) => !NOT_READY.includes(setup)
const isSameName = (one, other) => cleanName(one) !== '' && cleanName(one).toLowerCase() === cleanName(other).toLowerCase()
/** By which Feishu knows a message that is there once. */
const nameOf = (...parts) => createHash('sha256').update(parts.join(' ')).digest('hex').slice(0, 40)

/**
 * @typedef {'' | 'notFound' | 'notReached' | 'taken' | 'refused' | 'scope' | 'away'} WhyNot why a bot does not know a member: nothing is known by their
 *   address; the bot may not write to whoever that is; that one is another member already; they have said that they are not this member; the app may not
 *   look for people; Feishu could not be asked. Empty: it was not tried
 *
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, clientOf: (botId: string) => any,
 *   sayTo: (botId: string, openId: string, message: import('../api.mjs').Message, once: string) => Promise<import('../api.mjs').Sent>, sayInstead: (botId: string, sent: import('../api.mjs').Sent, message: import('../api.mjs').Message) => void, onKnown: (bot: object, openId: string, user: { id: string, name: string }, chatId: string | null) => void,
 *   onUnknown: (botId: string, userId: string, isSomebodyElse: boolean) => void, notes: { leave: (userId: string, note: { key: string, kind: string, text: string, isNews?: boolean }) => void }, changed: () => void, log: (line: string) => void }} server
 *   `sayInstead`: puts something else in the place of what `sayTo` said. `onUnknown`: a bot does not know a member any more; `isSomebodyElse`: whom it took for them was not
 */
export function createPeople({ store, records, clientOf, sayTo, sayInstead, onKnown, onUnknown, notes, changed, log }) {
  /** Member -> their address in Feishu, '' for none. Only here: their computer says it again after this server was started anew. */
  const emails = new Map()
  /** Member -> with which login their computer said it: see `hasLeft`. */
  const logins = new Map()
  /** Bot and member -> why it does not know them. @type {Map<string, { why: WhyNot, by: string }>} */
  const whyNot = new Map()
  const { whoIs, holderOf, linkOf, linkedOpenId } = createWho({ store, records, clientOf })
  const signIns = createSigningIn({ clientOf, isReady, onAgreed: hasAgreed, changed, log })
  /** Member, or bot and member -> how often what was under way for them came to nothing. */
  const ended = new Map()
  /** By bot, person and member: what is under way. */
  const connecting = new Map()
  /** By two members: whom a bot is just telling that the other one says to be them. */
  const tellingTaken = new Set()
  /** The bots of which it is being found out whether whoever pressed is their maker. */
  const makers = new Set()
  return { whoIs, holderOf, linkedOpenId, whyUnknown, hearAddress, findAll, signIns, signOut, hasLeft, partFrom, notMe, whoPressed, isMaker, nameInFeishu }

  /** As long as this stays the same, what was begun for a member with a bot still holds. To what they have agreed themselves it is nothing that they have another address now. */
  function stampOf(botId, userId, how = 'email') {
    return [userId, `${botId} ${userId}`, ...(how === 'email' ? [`address ${userId}`] : [])].map((whose) => ended.get(whose) ?? 0).join(' ')
  }

  /** @param {string} whose a member, for all bots; a bot and a member; or the address of a member */
  function endWhatIsUnderWay(whose) {
    ended.set(whose, (ended.get(whose) ?? 0) + 1)
  }

  /** @returns {{ why: WhyNot, by: string }} `by`: whom that person counts as, where they are taken */
  function whyUnknown(botId, userId) {
    const bot = records.bot(botId)
    if (bot?.madeBy === userId && whoPressed(bot) !== null) return { why: '', by: '' } // whatever their address led to: it settles itself, or they are asked, and need not agree once more
    return whyNot.get(`${botId} ${userId}`) ?? { why: '', by: '' }
  }

  function noteWhy(botId, userId, why, by = '') {
    if (why) whyNot.set(`${botId} ${userId}`, { why, by })
    else whyNot.delete(`${botId} ${userId}`)
    changed()
  }

  // ----- by their address -----

  /** @param {string} userId @param {unknown} said the address that their computer knows them by, '' where Feishu has none of them @param {string} [login] by which it knows that login itself */
  async function hearAddress(userId, said, login = '') {
    const email = String(said ?? '').trim()
    if (email && !EMAIL.test(email)) throw new Refusal(400, 'bad_input', '这不像一个邮箱')
    if (emails.get(userId) !== email) endWhatIsUnderWay(`address ${userId}`)
    emails.set(userId, email)
    logins.set(userId, login)
    await Promise.all(records.bots().map((bot) => findIn(bot, userId)))
  }

  /** A bot can be used from now on, or is connected again, or somebody there is free again: whoever is signed in already is looked for, and then it is seen who made it. */
  function findAll(bot) {
    const notFound = ({ message }) => log(`机器人没能认出一位同事：${message}`)
    void Promise.all([...emails.keys()].map((userId) => findIn(bot, userId).catch(notFound))).then(() => knowMaker(bot.id)).catch(notFound)
    const openId = linkedOpenId(bot.id, bot.madeBy)
    if (openId) void unwaited(log, () => readName(bot.id, openId))
  }

  async function findIn(bot, userId) {
    const { id: botId } = bot
    const [email, link, client, stamp] = [emails.get(userId), linkOf(botId, userId), clientOf(botId), stampOf(botId, userId)]
    if (email === undefined || !isReady(bot) || (link && link.how !== 'email')) return
    if (!client) return link ? undefined : noteWhy(botId, userId, 'away') // it is looked again once the bot is connected
    let openId = null
    try {
      openId = email ? await client.personByEmail(email) : null
    } catch ({ kind, message }) {
      log(`机器人没能按邮箱找人：${message}`)
      if (!link && stamp === stampOf(botId, userId)) noteWhy(botId, userId, kind === 'scope' ? 'scope' : 'away')
      return
    }
    if (stamp !== stampOf(botId, userId)) return
    // Found before: that nobody is there now, or that it is the same one, changes nothing.
    if (link && (!openId || link.openId === openId)) return
    if (!openId) return noteWhy(botId, userId, 'notFound')
    if (records.isNotThem(botId, openId, userId)) return noteWhy(botId, userId, 'refused')
    const other = holderOf(botId, openId)
    if (other && other.id !== userId) return isTaken(botId, openId, userId, other)
    await connect(botId, openId, userId, 'email')
  }

  /** One after the other for the same two: what they agreed to themselves does not get lost as they are being told what their address led to. @param {'agreed' | 'made' | 'email'} how */
  async function connect(botId, openId, userId, how) {
    const [key, stamp] = [`${botId} ${openId} ${userId}`, stampOf(botId, userId, how)]
    const mine = Promise.resolve(connecting.get(key)).then(() => connectNow(botId, openId, userId, how, stamp))
    const over = mine.catch(() => {}).then(() => {
      if (connecting.get(key) === over) connecting.delete(key)
    })
    connecting.set(key, over)
    await mine
  }

  async function connectNow(botId, openId, userId, how, stamp) {
    const [bot, user] = [records.bot(botId), store.findUser(userId)]
    if (!bot || !user || user.leftAt || stamp !== stampOf(botId, userId, how) || linkedOpenId(botId, userId) === openId) return
    const said = note(SAYS.connected(user.name), button('不是我', { do: 'notMe', user: userId }))
    const sent = await sayTo(botId, openId, said, nameOf(botId, openId, userId, how)).catch(({ message }) => log(`机器人没能告诉一位同事认出他了：${message}`))
    if (stamp !== stampOf(botId, userId, how)) return void (sent && sayInstead(botId, sent, note(SAYS.notConnected(user.name))))
    if (!sent && how !== 'agreed') return noteWhy(botId, userId, 'notReached') // nobody proved it: so nobody is taken for somebody without being told
    // They may have pressed 不是我 by now, or somebody else has agreed.
    const other = holderOf(botId, openId)
    if (records.isNotThem(botId, openId, userId) || (other && other.id !== userId)) return noteWhy(botId, userId, 'refused')
    records.link(botId, openId, userId, how)
    if (sent) records.noteCard(botId, openId, sent)
    if (userId === bot.madeBy) {
      forgetWhoPressed(botId)
      void unwaited(log, () => readName(botId, openId))
    }
    signIns.isSettled(userId, botId)
    noteWhy(botId, userId, '')
    onKnown(bot, openId, { id: user.id, name: user.name }, sent?.chatId ?? null)
  }

  // ----- whoever made the bot -----

  /**
   * Whoever pressed for the bot in Feishu did that behind a link from its maker's own panel, the same as when somebody signs in. But it is
   * easily done with the phone of somebody who helps: so it counts as much only where that person is called in Feishu what its
   * maker is called here. Of anybody else the maker is asked whether that was them (`whoPressed`), and until they say so that
   * person is nobody the bot knows. Nor is there anything to ask where it is known better: the maker's address has led to
   * somebody, or whoever pressed is a colleague who helped. Of a bot from before, this is looked at the next time that it is connected.
   */
  async function knowMaker(botId) {
    const bot = records.bot(botId)
    if (!bot?.pressedBy || !isReady(bot) || makers.has(botId)) return
    const { madeBy, pressedBy } = bot
    makers.add(botId)
    try {
      if (whoPressed(bot) === null || records.isNotThem(botId, pressedBy, madeBy)) return void forgetWhoPressed(botId)
      const name = bot.pressedName || cleanName(await clientOf(botId)?.nameOf(pressedBy).catch(({ message }) => void log(`没能问到在飞书里点同意的人叫什么：${message}`)) ?? '')
      if (records.bot(botId)?.pressedBy !== pressedBy) return // it was settled meanwhile
      if (!isSameName(name, store.findUser(madeBy)?.name ?? '')) return void records.changeBot(botId, { pressedName: name.slice(0, 30) })
      await hasAgreed(botId, pressedBy, madeBy)
      forgetWhoPressed(botId)
    } finally {
      makers.delete(botId)
    }
  }

  function forgetWhoPressed(botId) {
    if (records.bot(botId)) records.changeBot(botId, { pressedBy: null, pressedName: null })
  }

  /** @returns {{ name: string } | null | undefined} whom the maker is asked about; undefined as long as it can still settle itself, null where there is nothing to ask. `name`: '' where Feishu does not say it */
  function whoPressed({ id, madeBy, pressedBy, pressedName }) {
    if (!pressedBy || linkedOpenId(id, madeBy) || holderOf(id, pressedBy)) return null // of a colleague whom the bot knows, it is clear already
    return pressedName === null ? undefined : { name: pressedName }
  }

  /** The maker has said in their panel whether that was them. It counts once whoever that is was told, who can say that it is not so. */
  async function isMaker(user, bot, isMe) {
    if (bot.madeBy !== user.id) throw new Refusal(403, 'forbidden', '只有建它的人能说')
    if (!whoPressed(bot)) throw new Refusal(409, 'settled', '已经不用再问了')
    const { id, pressedBy } = bot
    if (!isMe) {
      records.noteNotThem(id, pressedBy, user.id)
      return forgetWhoPressed(id)
    }
    endWhatIsUnderWay(`${id} ${user.id}`)
    await connect(id, pressedBy, user.id, 'made')
    if (linkedOpenId(id, user.id) !== pressedBy) throw new Refusal(409, 'not_reached', '机器人在飞书里私聊不到这个人，先不能认。用你自己的飞书扫一次，它就认得你')
  }

  // ----- somebody else is that person -----

  /** Both hear of it, once: whoever counts as that person now, and that person in Feishu, who knows which of the two they are. */
  function isTaken(botId, openId, userId, other) {
    noteWhy(botId, userId, 'taken', other.name)
    const key = `${other.id} ${userId}`
    const name = store.findUser(userId)?.name
    if (tellingTaken.has(key) || !name || records.isToldTaken(other.id, userId)) return
    tellingTaken.add(key)
    void sayTo(botId, openId, note(SAYS.alsoClaimed(name, other.name), button(`我不是 ${other.name}`, { do: 'notMe', user: other.id })), nameOf('taken', key))
      .then(() => records.noteToldTaken(other.id, userId))
      .catch(({ message }) => log(`机器人没能告诉一位同事还有人说是他：${message}`))
      .finally(() => tellingTaken.delete(key))
    notes.leave(other.id, { key: `feishu taken ${key}`, kind: 'bot.taken', text: `${name} 也说你连着的飞书号是他的，机器人没有给他连。那不是你的号的话，到右上角的设置里退出飞书登录`, isNews: true })
  }

  /** Whoever is in that chat has said that they are not this member. @param {string | null} [pressed] the card on which they did: it says so by itself */
  function partFrom(bot, openId, userId, pressed = null) {
    part(bot.id, openId, userId, pressed)
    notes.leave(userId, { key: `feishu not them ${bot.id}`, kind: 'bot.notThem', text: `机器人「${bot.name}」连着的那个飞书号，那边的人说他不是你，已经断开`, isNews: true })
    findAll(bot)
  }

  /** This member has read whom the bot takes for them (`nameInFeishu`), and says that it is somebody else. */
  function notMe(user, bot) {
    const openId = linkedOpenId(bot.id, user.id)
    if (!openId) throw new Refusal(409, 'settled', '已经断开了')
    part(bot.id, openId, user.id)
  }

  /** These two are not the same, and the address does not connect them again. What stands in that chat for the member, such as the sessions that they can choose from, is taken back. */
  function part(botId, openId, userId, pressed = null) {
    records.noteNotThem(botId, openId, userId)
    if (records.person(botId, openId)?.userId === userId) {
      records.unlinkOne(botId, openId)
      onUnknown(botId, userId, true)
      takeBack(botId, openId, userId, pressed)
    }
    noteWhy(botId, userId, 'refused')
  }

  function takeBack(botId, openId, userId, pressed = null) {
    const said = note(SAYS.parted(store.findUser(userId)?.name ?? '那位同事'))
    for (const card of records.takeCards(botId, openId)) if (card.messageId !== pressed) sayInstead(botId, card, said)
  }

  /** What Feishu calls whom a bot takes for its maker, so that they see it when that is somebody else. Asked for again each time that the bot is connected, as people change it; it stays as it was where Feishu does not say it. */
  async function readName(botId, openId) {
    const name = cleanName(await clientOf(botId)?.nameOf(openId).catch(({ message }) => void log(`没能问到飞书里的名字：${message}`)) ?? '').slice(0, 30)
    if (!name || name === records.person(botId, openId)?.name) return
    records.nameOne(botId, openId, name)
    changed()
  }

  /** '' where it is not known, or the bot does not know this member. */
  function nameInFeishu(botId, userId) {
    return linkOf(botId, userId)?.name ?? ''
  }

  // ----- by agreeing in Feishu -----

  async function hasAgreed(botId, openId, userId) {
    endWhatIsUnderWay(`${botId} ${userId}`) // what their address leads to does not count any more
    const [known, other] = [records.person(botId, openId), holderOf(botId, openId)]
    if (other && other.id !== userId) {
      if (known.how === 'agreed') return isTaken(botId, openId, userId, other)
      records.unlinkOne(botId, openId)
      onUnknown(botId, other.id, true)
      takeBack(botId, openId, other.id)
      noteWhy(botId, other.id, 'taken', store.findUser(userId)?.name ?? '')
      notes.leave(other.id, { key: `feishu proven ${botId} ${openId}`, kind: 'bot.notThem', text: `${store.findUser(userId)?.name} 在飞书里证明了：连到你的那个飞书号是他的。你的已经断开`, isNews: true })
    }
    records.dropNotThem(botId, openId, userId)
    if (known?.userId === userId) {
      records.link(botId, openId, userId, 'agreed') // known by the address already, and now it is certain
      return noteWhy(botId, userId, '')
    }
    await connect(botId, openId, userId, 'agreed')
  }

  /**
   * Their computer says that a login of theirs is over, as often as it takes until this server has heard it: they signed out
   * while it could not be reached, or signed in as somebody else. Whom the bots knew by it is nobody any more; whoever is
   * signed in there by now is looked for anew.
   */
  function hasLeft(userId, login) {
    const [email, now] = [emails.get(userId), logins.get(userId)]
    signOut(userId)
    if (email !== undefined && now && now !== login) void hearAddress(userId, email, now).catch(({ message }) => log(`机器人没能认出一位同事：${message}`))
  }

  /** No bot knows this member from now on, and none looks for them until they sign in again. */
  function signOut(userId) {
    endWhatIsUnderWay(userId)
    emails.delete(userId)
    logins.delete(userId)
    signIns.stop(userId)
    for (const { id, madeBy, pressedBy } of records.bots()) if (madeBy === userId && pressedBy) forgetWhoPressed(id)
    const links = records.linksOf(userId)
    records.unlink(userId)
    for (const { botId } of links) onUnknown(botId, userId, false)
    for (const key of whyNot.keys()) if (key.endsWith(` ${userId}`)) whyNot.delete(key)
    changed()
  }
}
