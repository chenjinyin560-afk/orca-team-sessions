/**
 * Who somebody in Feishu is. Feishu calls a person by a name of letters that is another one for each bot, and by nothing
 * else that could be trusted: anybody can call themselves like a colleague. A member of the team is known in one of three ways:
 *
 * - `made`: they made the bot, and Feishu said who pressed for it;
 * - `agreed`: they signed in to the bot's app in Feishu, from their own panel. Feishu says who that was;
 * - `email`: their own computer said with which address they are signed in to 飞书项目, and Feishu found somebody by it.
 *
 * The last one costs nobody anything, and proves nothing: a member could name the address of somebody else. That person
 * would then count as this member in Feishu, and what they write to the bot privately would be read by the member's agent. So
 * they are told in that same chat before it is so, and whom that does not reach is not connected; one press ends it, and the
 * address alone never connects those two again. It takes nobody from anyone, and gives way to whoever has really agreed.
 */
import { createHash } from 'node:crypto'
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { cleanName } from '../../names.mjs'
import { button, note } from './cards.mjs'
import { createSigningIn } from './signing-in.mjs'
import { SAYS } from './words.mjs'

/** Who is in a group is asked for again after so long. */
const MEMBERS_KEPT = 10 * 60_000
const NOBODY = '飞书里的同事'
const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{2,40}$/
/** With these still to be done, a bot can neither look for anybody nor speak to them. */
const NOT_READY = ['confirm', 'refused', 'expired', 'check', 'admin']
const isReady = ({ setup }) => !NOT_READY.includes(setup)

/**
 * @typedef {'' | 'notFound' | 'notReached' | 'taken' | 'refused' | 'scope' | 'away'} WhyNot why a bot does not know a member: nothing is known by their
 *   address; the bot may not write to whoever that is; that one is another member already; they have said that they are not this member; the app may not
 *   look for people; Feishu could not be asked. Empty: it was not tried
 *
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, clientOf: (botId: string) => any,
 *   sayTo: (botId: string, openId: string, message: import('../api.mjs').Message, once: string) => Promise<import('../api.mjs').Sent>, onKnown: (bot: object, openId: string, user: { id: string, name: string }, chatId: string | null) => void,
 *   onUnknown: (botId: string, userId: string, isSomebodyElse: boolean) => void, notes: { leave: (userId: string, note: { key: string, kind: string, text: string, isNews?: boolean }) => void }, changed: () => void, log: (line: string) => void }} server
 *   `onUnknown`: a bot does not know a member any more; `isSomebodyElse`: whom it took for them was not
 */
export function createPeople({ store, records, clientOf, sayTo, onKnown, onUnknown, notes, changed, log }) {
  /** Group of a bot -> when its people were read, and the reading. */
  const members = new Map()
  /** Member -> their address in Feishu, '' for none. Only here: their computer says it again after this server was started anew. */
  const emails = new Map()
  /** Bot and member -> why it does not know them. @type {Map<string, { why: WhyNot, by: string }>} */
  const whyNot = new Map()
  const signIns = createSigningIn({ clientOf, isReady, onAgreed: hasAgreed, changed, log })
  /** What is under way, and what was told once: by bot, person and member. */
  const [connecting, toldTaken] = [new Set(), new Set()]
  return { whoIs, linkedOpenId, whyUnknown, hearAddress, findAll, signIns, signOut, partFrom }

  /**
   * @param {string | null} chatId a group that they are in, where their name can be read
   * @returns {Promise<{ botId: string, openId: string, name: string, user: { id: string, name: string } | null }>} `user`: who
   *   they are in the team, if they are
   */
  async function whoIs(botId, openId, chatId) {
    const user = holderOf(botId, openId)
    if (user) return { botId, openId, name: user.name, user }
    const name = records.person(botId, openId)?.name || await nameIn(botId, openId, chatId) || NOBODY
    return { botId, openId, name, user: null }
  }

  /** The member that a person in Feishu counts as. */
  function holderOf(botId, openId) {
    const userId = records.person(botId, openId)?.userId
    const user = userId ? store.findUser(userId) : null
    return user && !user.leftAt ? { id: user.id, name: user.name } : null
  }

  async function nameIn(botId, openId, chatId) {
    const groups = [chatId, ...records.placesOf(botId).filter(({ kind }) => kind === 'group').map((place) => place.chatId)]
    for (const group of new Set(groups.filter(Boolean))) {
      const found = (await peopleIn(botId, group)).find((one) => one.openId === openId)
      if (!found?.name) continue
      const name = cleanName(found.name).slice(0, 30)
      if (name) records.nameOne(botId, openId, name)
      return name
    }
    return ''
  }

  function peopleIn(botId, chatId) {
    const key = `${botId} ${chatId}`
    const known = members.get(key)
    if (known && now() - known.at < MEMBERS_KEPT) return known.people
    const people = (clientOf(botId)?.peopleIn(chatId) ?? Promise.resolve([])).catch(() => [])
    members.set(key, { at: now(), people })
    return people
  }

  function linkOf(botId, userId) {
    return records.linksOf(userId).find((link) => link.botId === botId)
  }

  /** What Feishu calls a member for this bot; undefined while it does not know them. */
  function linkedOpenId(botId, userId) {
    return linkOf(botId, userId)?.openId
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
    emails.set(userId, email)
    await Promise.all(records.bots().map((bot) => findIn(bot, userId)))
  }

  /** A bot can be used from now on, or somebody there is free again: whoever is signed in already is looked for. */
  function findAll(bot) {
    for (const userId of emails.keys()) void findIn(bot, userId).catch(({ message }) => log(`机器人没能认出一位同事：${message}`))
  }

  async function findIn(bot, userId) {
    const { id: botId } = bot
    const [email, link, client] = [emails.get(userId), linkOf(botId, userId), clientOf(botId)]
    if (email === undefined || !client || !isReady(bot) || (link && link.how !== 'email')) return
    let openId = null
    try {
      openId = email ? await client.personByEmail(email) : null
    } catch ({ kind, message }) {
      log(`机器人没能按邮箱找人：${message}`)
      if (!link) noteWhy(botId, userId, kind === 'scope' ? 'scope' : 'away')
      return
    }
    // Found before: that nobody is there now, or that it is the same one, changes nothing.
    if (link && (!openId || link.openId === openId)) return
    if (!openId) return noteWhy(botId, userId, 'notFound')
    if (records.isNotThem(botId, openId, userId)) return noteWhy(botId, userId, 'refused')
    const other = holderOf(botId, openId)
    if (other && other.id !== userId) return isTaken(botId, openId, userId, other)
    await connect(botId, openId, userId, 'email')
  }

  /** @param {'agreed' | 'email'} how */
  async function connect(botId, openId, userId, how) {
    const [bot, user, key] = [records.bot(botId), store.findUser(userId), `${botId} ${openId} ${userId}`]
    if (!bot || !user || user.leftAt || connecting.has(key)) return
    connecting.add(key)
    try {
      const said = note(SAYS.connected(user.name), button('不是我', { do: 'notMe', user: userId }))
      const sent = await sayTo(botId, openId, said, createHash('sha256').update(`${key} ${how}`).digest('hex').slice(0, 40)).catch(({ message }) => log(`机器人没能告诉一位同事认出他了：${message}`))
      if (!sent && how === 'email') return noteWhy(botId, userId, 'notReached')
      // They may have pressed 不是我 by now, or somebody else has agreed.
      const other = holderOf(botId, openId)
      if (records.isNotThem(botId, openId, userId) || (other && other.id !== userId)) return noteWhy(botId, userId, 'refused')
      records.link(botId, openId, userId, how)
      signIns.isSettled(userId, botId)
      noteWhy(botId, userId, '')
      onKnown(bot, openId, { id: user.id, name: user.name }, sent?.chatId ?? null)
    } finally {
      connecting.delete(key)
    }
  }

  /** Both hear of it, once: whoever counts as that person now, and that person in Feishu, who knows which of the two they are. */
  function isTaken(botId, openId, userId, other) {
    noteWhy(botId, userId, 'taken', other.name)
    const key = `${botId} ${openId} ${userId}`
    const name = store.findUser(userId)?.name
    if (toldTaken.has(key) || !name) return
    toldTaken.add(key)
    void sayTo(botId, openId, note(SAYS.alsoClaimed(name, other.name), button(`我不是 ${other.name}`, { do: 'notMe', user: other.id })), createHash('sha256').update(`taken ${key}`).digest('hex').slice(0, 40))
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
    const [known, other] = [records.person(botId, openId), holderOf(botId, openId)]
    if (other && other.id !== userId) {
      if (known.how !== 'email') return isTaken(botId, openId, userId, other)
      records.unlinkOne(botId, openId)
      onUnknown(botId, other.id, true)
      noteWhy(botId, other.id, 'taken', store.findUser(userId)?.name ?? '')
      notes.leave(other.id, { key: `feishu proven ${botId} ${openId}`, kind: 'bot.notThem', text: `${store.findUser(userId)?.name} 在飞书里证明了：按邮箱连到你的那个飞书号是他的。你的已经断开`, isNews: true })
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
    emails.delete(userId)
    signIns.stop(userId)
    const links = records.linksOf(userId)
    records.unlink(userId)
    for (const { botId } of links) onUnknown(botId, userId, false)
    for (const key of whyNot.keys()) if (key.endsWith(` ${userId}`)) whyNot.delete(key)
    changed()
  }
}
