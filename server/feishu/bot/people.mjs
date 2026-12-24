/**
 * Who somebody in Feishu is. Feishu calls a person by a name of letters that is another one for each bot, and by nothing
 * else that could be trusted: anybody can call themselves like a colleague. A member of the team is known in one of three ways:
 *
 * - `made`: they made the bot, and whoever pressed for it in Feishu was them. Feishu says who that was, and that can be
 *   somebody else who was shown the square: so either their address leads to the same person, or they say so in their panel;
 * - `agreed`: they signed in to the bot's app in Feishu, from their own panel. Feishu says who that was;
 * - `email`: their own computer said with which address they are signed in to 飞书项目, and Feishu found somebody by it.
 *
 * The last one costs nobody anything, and proves nothing: a member could name the address of somebody else. That person
 * would then count as this member in Feishu, and what they write to the bot privately would be read by the member's agent. So
 * they are told in that same chat before it is so, and whom that does not reach is not connected; one press ends it, and the
 * address alone never connects those two again. It takes nobody from anyone, and gives way to whoever has really agreed.
 *
 * To ask Feishu takes a moment, in which a member can sign out, give another address, or agree themselves. What was begun
 * before that comes to nothing (`stampOf`).
 */
import { createHash } from 'node:crypto'
import { Refusal } from '../../http.mjs'
import { cleanName } from '../../names.mjs'
import { button, note } from './cards.mjs'
import { createSigningIn } from './signing-in.mjs'
import { createWho } from './who.mjs'
import { SAYS } from './words.mjs'

const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{2,40}$/
/** With these still to be done, a bot can neither look for anybody nor speak to them. */
const NOT_READY = ['confirm', 'refused', 'expired', 'check', 'admin']
const isReady = ({ setup }) => !NOT_READY.includes(setup)
/** By which Feishu knows a message that is there once. */
const nameOf = (...parts) => createHash('sha256').update(parts.join(' ')).digest('hex').slice(0, 40)

/**
 * @typedef {'' | 'notFound' | 'notReached' | 'taken' | 'refused' | 'scope' | 'away'} WhyNot why a bot does not know a member: nothing is known by their
 *   address; the bot may not write to whoever that is; that one is another member already; they have said that they are not this member; the app may not
 *   look for people; Feishu could not be asked. Empty: it was not tried
 *
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, clientOf: (botId: string) => any,
 *   sayTo: (botId: string, openId: string, message: import('../api.mjs').Message, once: string) => Promise<import('../api.mjs').Sent>, sayInstead: (botId: string, sent: import('../api.mjs').Sent, message: import('../api.mjs').Message) => void, onMaker: (bot: object) => void, onKnown: (bot: object, openId: string, user: { id: string, name: string }, chatId: string | null) => void,
 *   onUnknown: (botId: string, userId: string, isSomebodyElse: boolean) => void, notes: { leave: (userId: string, note: { key: string, kind: string, text: string, isNews?: boolean }) => void }, changed: () => void, log: (line: string) => void }} server
 *   `sayInstead`: puts something else in the place of what `sayTo` said. `onMaker`: a bot knows now who made it. `onUnknown`: a bot does not know a member any more; `isSomebodyElse`: whom it took for them was not
 */
export function createPeople({ store, records, clientOf, sayTo, sayInstead, onMaker, onKnown, onUnknown, notes, changed, log }) {
  /** Member -> their address in Feishu, '' for none. Only here: their computer says it again after this server was started anew. */
  const emails = new Map()
  /** Bot and member -> why it does not know them. @type {Map<string, { why: WhyNot, by: string }>} */
  const whyNot = new Map()
  const { whoIs, holderOf, linkOf, linkedOpenId } = createWho({ store, records, clientOf })
  const signIns = createSigningIn({ clientOf, isReady, onAgreed: hasAgreed, changed, log })
  /** Member, or bot and member -> how often what was under way for them came to nothing. */
  const ended = new Map()
  /** By bot, person and member: what is under way, and what was told once. */
  const [connecting, toldTaken] = [new Map(), new Set()]
  return { whoIs, linkedOpenId, whyUnknown, hearAddress, findAll, signIns, signOut, partFrom, askMaker, whoPressed, isMaker }

  /** As long as this stays the same, what was begun for a member with a bot still holds. */
  function stampOf(botId, userId) {
    return `${ended.get(userId) ?? 0} ${ended.get(`${botId} ${userId}`) ?? 0}`
  }

  /** @param {string} whose a member, for all bots; or a bot and a member */
  function endWhatIsUnderWay(whose) {
    ended.set(whose, (ended.get(whose) ?? 0) + 1)
  }

  /** @returns {{ why: WhyNot, by: string }} `by`: whom that person counts as, where they are taken */
  function whyUnknown(botId, userId) {
    return whyNot.get(`${botId} ${userId}`) ?? { why: '', by: '' }
  }

  function noteWhy(botId, userId, why, by = '') {
    if (why) whyNot.set(`${botId} ${userId}`, { why, by })
    else whyNot.delete(`${botId} ${userId}`)
    changed()
  }

  // ----- by their address -----

  /** @param {string} userId @param {unknown} said the address that their computer knows them by, '' where Feishu has none of them */
  async function hearAddress(userId, said) {
    const email = String(said ?? '').trim()
    if (email && !EMAIL.test(email)) throw new Refusal(400, 'bad_input', '这不像一个邮箱')
    if (emails.get(userId) !== email) endWhatIsUnderWay(userId)
    emails.set(userId, email)
    await Promise.all(records.bots().map((bot) => findIn(bot, userId)))
  }

  /** A bot can be used from now on, or somebody there is free again: whoever is signed in already is looked for. */
  function findAll(bot) {
    for (const userId of emails.keys()) void findIn(bot, userId).catch(({ message }) => log(`机器人没能认出一位同事：${message}`))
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
    if (userId === bot.madeBy && openId === records.bot(botId)?.pressedBy) return linkMaker(bot, openId)
    await connect(botId, openId, userId, 'email')
  }

  /** One after the other for the same two: what they agreed to themselves does not get lost as they are being told what their address led to. @param {'agreed' | 'email'} how */
  async function connect(botId, openId, userId, how) {
    const [key, stamp] = [`${botId} ${openId} ${userId}`, stampOf(botId, userId)]
    const mine = Promise.resolve(connecting.get(key)).then(() => connectNow(botId, openId, userId, how, stamp))
    const over = mine.catch(() => {}).then(() => {
      if (connecting.get(key) === over) connecting.delete(key)
    })
    connecting.set(key, over)
    await mine
  }

  async function connectNow(botId, openId, userId, how, stamp) {
    const [bot, user] = [records.bot(botId), store.findUser(userId)]
    if (!bot || !user || user.leftAt || stamp !== stampOf(botId, userId) || linkedOpenId(botId, userId) === openId) return
    const said = note(SAYS.connected(user.name), button('不是我', { do: 'notMe', user: userId }))
    const sent = await sayTo(botId, openId, said, nameOf(botId, openId, userId, how)).catch(({ message }) => log(`机器人没能告诉一位同事认出他了：${message}`))
    if (stamp !== stampOf(botId, userId)) return void (sent && sayInstead(botId, sent, note(SAYS.notConnected(user.name))))
    if (!sent && how === 'email') return noteWhy(botId, userId, 'notReached')
    // They may have pressed 不是我 by now, or somebody else has agreed.
    const other = holderOf(botId, openId)
    if (records.isNotThem(botId, openId, userId) || (other && other.id !== userId)) return noteWhy(botId, userId, 'refused')
    records.link(botId, openId, userId, how)
    if (userId === bot.madeBy) records.changeBot(botId, { pressedBy: null, pressedName: null })
    signIns.isSettled(userId, botId)
    noteWhy(botId, userId, '')
    onKnown(bot, openId, { id: user.id, name: user.name }, sent?.chatId ?? null)
  }

  // ----- whoever made the bot -----

  /** A bot can be used, or is connected again: whether whoever pressed for it in Feishu is its maker, by their address, or else what that person is called, for the question whether that was them. */
  async function askMaker(bot) {
    const { id, madeBy, pressedBy, pressedName } = bot
    if (!pressedBy || pressedName !== null || !isReady(bot)) return
    await findIn(bot, madeBy)
    if (records.bot(id)?.pressedBy !== pressedBy) return // it was them
    const name = await clientOf(id)?.nameOf(pressedBy).catch(({ message }) => log(`没能问到在飞书里点同意的人叫什么：${message}`))
    if (records.bot(id)?.pressedBy === pressedBy) records.changeBot(id, { pressedName: cleanName(name ?? '').slice(0, 30) })
  }

  /** @returns {{ name: string } | null | undefined} whom the maker is asked about; undefined as long as their address can still settle it, null where there is nothing to ask. `name`: '' where Feishu does not say it */
  function whoPressed({ id, madeBy, pressedBy, pressedName }) {
    if (!pressedBy || linkedOpenId(id, madeBy) || holderOf(id, pressedBy)) return null // of a colleague whom the bot knows, it is clear already
    return pressedName === null ? undefined : { name: pressedName }
  }

  /** The maker has said in their panel whether that was them. */
  function isMaker(user, bot, isMe) {
    if (bot.madeBy !== user.id) throw new Refusal(403, 'forbidden', '只有建它的人能说')
    if (!whoPressed(bot)) throw new Refusal(409, 'settled', '已经不用再问了')
    if (isMe) return linkMaker(bot, bot.pressedBy)
    records.noteNotThem(bot.id, bot.pressedBy, user.id)
    records.changeBot(bot.id, { pressedBy: null, pressedName: null })
  }

  function linkMaker(bot, openId) {
    const other = holderOf(bot.id, openId)
    if (other && other.id !== bot.madeBy) return isTaken(bot.id, openId, bot.madeBy, other)
    endWhatIsUnderWay(`${bot.id} ${bot.madeBy}`)
    records.link(bot.id, openId, bot.madeBy, 'made')
    signIns.isSettled(bot.madeBy, bot.id)
    noteWhy(bot.id, bot.madeBy, '')
    onMaker(records.changeBot(bot.id, { pressedBy: null, pressedName: null }))
  }

  // ----- somebody else is that person -----

  /** Both hear of it, once: whoever counts as that person now, and that person in Feishu, who knows which of the two they are. */
  function isTaken(botId, openId, userId, other) {
    noteWhy(botId, userId, 'taken', other.name)
    const key = `${botId} ${openId} ${userId}`
    const name = store.findUser(userId)?.name
    if (toldTaken.has(key) || !name) return
    toldTaken.add(key)
    void sayTo(botId, openId, note(SAYS.alsoClaimed(name, other.name), button(`我不是 ${other.name}`, { do: 'notMe', user: other.id })), nameOf('taken', key))
      .catch(({ message }) => log(`机器人没能告诉一位同事还有人说是他：${message}`))
    notes.leave(other.id, { key: `feishu taken ${key}`, kind: 'bot.taken', text: `${name} 也说你连着的飞书号是他的，机器人没有给他连。那不是你的号的话，到“飞书 → 账号”退出登录`, isNews: true })
  }

  /** Whoever is in that chat has said that they are not this member. The address does not connect them again. */
  function partFrom(bot, openId, userId) {
    records.noteNotThem(bot.id, openId, userId)
    if (records.person(bot.id, openId)?.userId === userId) {
      records.unlinkOne(bot.id, openId)
      onUnknown(bot.id, userId, true)
    }
    noteWhy(bot.id, userId, 'refused')
    notes.leave(userId, { key: `feishu not them ${bot.id}`, kind: 'bot.notThem', text: `机器人「${bot.name}」连着的那个飞书号，那边的人说他不是你，已经断开`, isNews: true })
    findAll(bot)
  }

  // ----- by agreeing in Feishu -----

  async function hasAgreed(botId, openId, userId) {
    endWhatIsUnderWay(`${botId} ${userId}`) // what their address leads to does not count any more
    const [known, other] = [records.person(botId, openId), holderOf(botId, openId)]
    if (other && other.id !== userId) {
      if (known.how === 'agreed') return isTaken(botId, openId, userId, other)
      records.unlinkOne(botId, openId)
      onUnknown(botId, other.id, true)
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

  /** No bot knows this member from now on, and none looks for them until they sign in again. */
  function signOut(userId) {
    endWhatIsUnderWay(userId)
    emails.delete(userId)
    signIns.stop(userId)
    const links = records.linksOf(userId)
    records.unlink(userId)
    for (const { botId } of links) onUnknown(botId, userId, false)
    for (const key of whyNot.keys()) if (key.endsWith(` ${userId}`)) whyNot.delete(key)
    changed()
  }
}
