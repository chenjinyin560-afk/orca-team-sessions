/**
 * Stands in for Feishu, as far as the bots need it: the apps and how one is made, the long connection, chats and who is in
 * them, messages, cards and presses on them. Everybody and everything in here is made up. Set `FEISHU` to its `address`,
 * and the server talks to it as to the real one; each test has one of its own.
 *
 * It answers as Feishu's manual says (open.feishu.cn/document), and refuses what that refuses: a card of another kind or
 * larger than it takes, an app that may not do it or is not in the group, more than five messages a second in one chat.
 * What the server asks for is in `fake-feishu-api.mjs`, the long connection in `fake-feishu-line.mjs`.
 *
 * All of that was held against the manual once more on 2026-12-25. What it does not say is a guess. To be looked at when it is tried for real:
 *   1. what a message that is sent once more under the same `uuid` is answered with: here with the first one (`again: 'same'`), or
 *      with 230049 (`again: 'refused'`)
 *   2. whether what happened while an app had no connection comes over the next one: here it does. Of an event that it was told and
 *      did not answer, the manual says that it comes four times more
 *   3. how an app is made by a link (`/oauth/v1/app/registration`), which is in Feishu's own program and in no manual: the names
 *      of the fields, that `addons` takes scopes, events and callbacks, and that the answer says who pressed
 *   4. signing in to an app by a link (`/oauth/v1/device_authorization`, `/oauth/v3/token`) without asking for any scope
 *   5. the frames of the long connection, known from Feishu's own SDK, and the names of their headers
 *   6. which `parent_id` and `root_id` a message has that somebody writes into a topic without quoting anything
 *   7. whether a card that was sent by its name can be changed like any other message
 *   8. how soon after somebody came into a group `im.chat.member.user.added_v1` is there
 */
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { gunzipSync } from 'node:zlib'
import { createApi, Refused, SCOPES, walk } from './fake-feishu-api.mjs'
import { createLine } from './fake-feishu-line.mjs'

/** The company that all people are in for whom nothing else is said. */
const COMPANY = 'tenant-here'

/**
 * @typedef {{ key: string, name: string, email: string | null, company: string, hides: Set<object> }} Person `hides`: the apps that may not write to them
 * @typedef {{ id: string, secret: string, openId: string, name: string, needsAdmin: boolean, scopes: Set<string> | null }} App
 * @typedef {{ id: string, name: string, people: Set<Person>, apps: Set<App>, kind: 'group' | 'p2p', hasTopics: boolean, isOpen: boolean, messages: Message[] }} Chat
 * @typedef {{ id: string, chat: Chat, by: Person | App, type: string, content: string, parent: string | null, thread: string | null, reactions: string[], changes: number, words?: string, isDeleted: boolean, heard?: Promise<void> }} Message
 */

/** @param {{ clock?: () => number }} [options] `clock`: what time it is there; tests of the server let time pass at once */
export async function startFeishu({ clock = Date.now } = {}) {
  let count = 0
  const next = (name) => `${name}${++count}`
  /** Every one by its name. */
  const kept = Object.fromEntries(['apps', 'people', 'chats', 'messages', 'cards', 'tokens', 'links'].map((name) => [name, new Map()]))
  const world = { ...kept, company: COMPANY, clock, next, add, put, privateChat, openIdOf, isExternal, feishu: null }
  const { apps, people, chats, messages, cards, links } = world
  const line = createLine(world)
  const api = createApi(world)
  const way = createWay()
  const feishu = world.feishu = {
    address: '', allScopes: SCOPES, again: 'same', asksAdmin: false, isAway: false,
    /** What every app may do besides, as if its company had allowed it: `contact:contact.base:readonly` with `contact:user.base:readonly` to read what somebody is called, `im:message.group_msg` what is said in groups. */
    alsoAllowed: new Set(),
    /** Every request, in the order in which they came: `{ method, path, body, app }`. */
    asked: [],
    person, app, group, enter, addBot, removeBot, rename, say, press, agree, decline, under, messagesIn, wordsOf, buttonsOf, privateChat, openIdOf, away, cut, end,
    refuseNext: way.refuseNext, loseNext: way.loseNext, hold: way.hold, forgetRules: way.forget
  }
  const listener = createServer((request, response) => void take(request, response).catch((error) => {
    if (!request.destroyed) console.error(error)
    response.destroy()
  }))
  listener.on('upgrade', (request, socket) => {
    const one = apps.get(new URL(request.url, feishu.address).searchParams.get('app'))
    return one && !feishu.isAway ? line.opened(one, request, socket) : void socket.destroy()
  })
  listener.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  feishu.address = `http://127.0.0.1:${listener.address().port}`
  return feishu

  async function take(request, response) {
    let text = ''
    for await (const piece of request) text += piece
    if (feishu.isAway) return request.socket.destroy()
    const { pathname: path, searchParams: query } = new URL(request.url, feishu.address)
    const isForm = request.headers['content-type']?.startsWith('application/x-www-form-urlencoded')
    const [, how, token] = /^(\w+) (.+)$/.exec(request.headers.authorization ?? '') ?? []
    const asked = { method: request.method, path, query, body: isForm ? Object.fromEntries(new URLSearchParams(text)) : text ? JSON.parse(text) : {}, token, basic: how === 'Basic' ? token : null, app: world.tokens.get(token)?.app ?? null }
    feishu.asked.push(asked)
    const rule = way.for(asked)
    try {
      await rule?.before?.(asked)
      const { status, body } = api.answer(asked)
      if (rule?.isLost) return request.socket.destroy()
      reply(response, status, body)
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      reply(response, error.status, { code: error.code, msg: error.message }, error.wait > 0 ? { 'x-ogw-ratelimit-reset': String(error.wait) } : {})
    }
  }

  function reply(response, status, body, headers = {}) {
    if (!response.destroyed) response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers }).end(JSON.stringify(body))
  }

  async function end() {
    way.forget()
    for (const one of apps.values()) one.isGone = true
    for (const one of apps.values()) for (const go of one.waiting.splice(0)) go()
    cut()
    listener.close()
    listener.closeAllConnections()
  }

  // ----- who and what there is -----

  /** @param {{ email?: string | null, company?: string }} [about] @returns {Person} */
  function person(name, { email = null, company = COMPANY } = {}) {
    const one = { key: next('p'), name, email, company, hides: new Set() }
    people.set(one.key, one)
    return one
  }

  /** An app with a bot. @param {{ needsAdmin?: boolean, scopes?: string[] | null }} [about] `scopes`: null for all that the server asks for; `needsAdmin`: nobody of the company has allowed it yet @returns {App} */
  function app(name, { needsAdmin = false, scopes = null } = {}) {
    const key = next('a')
    const one = {
      id: `cli_${createHash('sha256').update(key).digest('hex').slice(0, 16)}`, secret: randomUUID(), key, openId: `ou_bot_${key}`, name, needsAdmin, scopes: scopes && new Set(scopes),
      sockets: [], waiting: [], answers: new Map(), said: new Map(), isGone: false
    }
    apps.set(one.id, one)
    return one
  }

  /** What this app calls somebody: another app calls them otherwise. */
  function openIdOf(one, { key }) {
    return `ou_${one.key}_${key}`
  }

  /** @param {Person[]} within @param {{ hasTopics?: boolean }} [about] @returns {Chat} */
  function group(name, within, { hasTopics = true } = {}) {
    return chatWith({ kind: 'group', name, people: new Set(within), apps: new Set(), hasTopics })
  }

  function privateChat(one, whom) {
    const known = [...chats.values()].find((chat) => chat.kind === 'p2p' && chat.apps.has(one) && chat.people.has(whom))
    return known ?? chatWith({ kind: 'p2p', name: '', people: new Set([whom]), apps: new Set([one]), hasTopics: true })
  }

  function chatWith(about) {
    const chat = { id: next('oc_'), isOpen: true, messages: [], ...about }
    chats.set(chat.id, chat)
    return chat
  }

  function isExternal({ people: within }) {
    return [...within].some(({ company }) => company !== COMPANY)
  }

  // ----- what happens in a group; each is done once the bots in there have heard it -----

  /** @param {{ isTold?: boolean }} [how] not `isTold`: the bots do not hear of it */
  async function enter(chat, whom, { isTold = true } = {}) {
    chat.people.add(whom)
    if (isTold) await tellAll(chat, 'im.chat.member.user.added_v1', (one) => ({ users: [{ name: whom.name, tenant_key: whom.company, user_id: idsOf(one, whom) }] }))
  }

  async function rename(chat, name) {
    const before = chat.name
    chat.name = name
    await tellAll(chat, 'im.chat.updated_v1', () => ({ before_change: { name: before }, after_change: { name } }))
  }

  async function addBot(chat, one) {
    chat.apps.add(one)
    await line.tell(one, 'im.chat.member.bot.added_v1', aboutChat(chat))
  }

  async function removeBot(chat, one) {
    chat.apps.delete(one)
    await line.tell(one, 'im.chat.member.bot.deleted_v1', aboutChat(chat))
  }

  function aboutChat(chat) {
    return { chat_id: chat.id, external: isExternal(chat), name: chat.name }
  }

  async function tellAll(chat, type, about) {
    await Promise.all([...chat.apps].map((one) => line.tell(one, type, { ...aboutChat(chat), ...about(one) })))
  }

  // ----- what people do -----

  function idsOf(one, whom) {
    return { open_id: openIdOf(one, whom), union_id: `on_${whom.key}` }
  }

  /**
   * Somebody writes. In a group a bot only hears it when it is called: `calls`.
   * @param {Person} by @param {Chat | App} where a group, or an app for the private chat with it
   * @param {{ calls?: App[], quotes?: Message, thread?: string, times?: number, type?: string, content?: object, at?: number }} [how] `times`: how often Feishu tells of it, each time as another event
   * @returns {Message} `words`: as they were written, without whom they call; `heard`: once every bot that hears it has said so
   */
  function say(by, where, words, { calls = [], quotes, thread, times = 1, type = 'text', content, at = clock() } = {}) {
    const chat = 'secret' in where ? privateChat(where, by) : where
    const marks = calls.map((one, nth) => ({ key: `@_user_${nth + 1}`, one }))
    const to = quotes ?? (thread ? chat.messages.find((message) => message.thread === thread) : undefined)
    const message = add(chat, { by, type, content: JSON.stringify(content ?? { text: [...marks.map(({ key }) => key), words].join(' ') }), parent: to?.id ?? null, root: to?.root ?? to?.id ?? null, thread: thread ?? null, marks, at, words })
    const hear = chat.kind === 'p2p' ? [...chat.apps] : calls.filter((one) => chat.apps.has(one))
    message.heard = Promise.all(hear.flatMap((one) => Array.from({ length: times }, () => line.tell(one, 'im.message.receive_v1', eventOf(one, message))))).then(() => {})
    return message
  }

  function eventOf(one, { id, by, chat, root, parent, thread, type, content, marks, at }) {
    return {
      sender: { sender_id: idsOf(one, by), sender_type: 'user', tenant_key: by.company },
      message: {
        message_id: id, ...(root && { root_id: root, parent_id: parent }), ...(thread && { thread_id: thread }), create_time: String(at), update_time: String(at), chat_id: chat.id, chat_type: chat.kind, message_type: type, content,
        mentions: marks.map(({ key, one: called }) => ({ key, id: { open_id: called === one ? one.openId : `ou_${one.key}_${called.key}` }, name: called.name, tenant_key: COMPANY }))
      }
    }
  }

  /**
   * Presses a button of a card, as it stands there now.
   * @param {Person} by @param {Message} message @param {string} words on the button @param {Record<string, string>} [fields] what they wrote beside it
   * @returns {Promise<string>} what shows for a moment. Fails when no such button is there, and as Feishu does when nobody answers in time
   */
  async function press(by, message, words, fields) {
    const button = buttonsOf(message).find((one) => one.words === words)
    if (!button) throw new Error(`There is no button ${words}, but ${buttonsOf(message).map((one) => one.words)}, in: ${wordsOf(message)}`)
    const missing = button.fields.filter(({ name, required }) => required && !fields?.[name])
    if (missing.length > 0) throw new Error(`Feishu does not let anybody press ${words} without ${missing.map(({ name }) => name)}`)
    const answer = await line.tell(message.by, 'card.action.trigger', {
      operator: { ...idsOf(message.by, by), tenant_key: by.company }, token: `c-${randomUUID()}`, host: 'im_message',
      action: { tag: 'button', value: button.value, ...(fields && { form_value: fields, name: button.name }) }, context: { open_message_id: message.id, open_chat_id: message.chat.id }
    }, { isPress: true })
    if (answer?.card) put(message, api.checked(message.type, answer.card.data))
    return answer?.toast?.content ?? ''
  }

  /** Behind a link that the server gave: somebody makes the app, allows it more, chooses one that they have (`chosen`), or signs in to it. @returns {App} */
  function agree(link, by, chosen) {
    const page = new URL(link)
    const asked = links.get(page.searchParams.get('user_code'))
    if (!asked) throw new Error(`Nobody asked for ${link}`)
    if (asked.kind === 'make') {
      if (chosen && page.searchParams.get('createOnly') === 'true') throw new Error('This page shows no app that is there already')
      const addons = page.searchParams.get('addons')
      const wanted = addons ? JSON.parse(gunzipSync(Buffer.from(addons, 'base64url')).toString()).scopes.tenant : []
      asked.app = chosen ?? apps.get(page.searchParams.get('clientID')) ?? app(page.searchParams.get('name'), { scopes: [], needsAdmin: feishu.asksAdmin })
      for (const scope of wanted) asked.app.scopes?.add(scope)
    }
    Object.assign(asked, { state: 'agreed', by })
    return asked.app
  }

  function decline(link) {
    links.get(new URL(link).searchParams.get('user_code')).state = 'refused'
  }

  // ----- looking at what is there -----

  function add(chat, about) {
    const message = { id: next('om_'), chat, reactions: [], changes: 0, isDeleted: false, thread: null, parent: null, root: null, marks: [], at: clock(), ...about }
    messages.set(message.id, message)
    chat.messages.push(message)
    return message
  }

  function put(message, content) {
    message.content = JSON.stringify(content)
    message.changes++
  }

  /** What stands under a message, the oldest first: quoting it, or in its topic. @returns {Message[]} */
  function under({ id }) {
    return [...messages.values()].filter(({ parent, isDeleted }) => parent === id && !isDeleted)
  }

  /** All that can be read in a chat now, a piece for each message. */
  function messagesIn(chat) {
    return chat.messages.filter(({ isDeleted }) => !isDeleted).map(wordsOf)
  }

  function cardIn({ type, content }) {
    const said = JSON.parse(content)
    return type === 'interactive' && said.type === 'card' ? cards.get(said.data.card_id).content : said
  }

  /** All that can be read in a message, a line for each piece; without what stands on buttons. */
  function wordsOf(message) {
    const { header, body, text } = cardIn(message)
    const found = []
    walk({ header, body, text }, (piece) => {
      if (piece.tag === 'button' || piece.tag === 'input') return false
      for (const said of [piece.text, piece.content]) if (typeof said === 'string') found.push(said)
      return true
    })
    return found.join('\n')
  }

  /** @returns {{ words: string, value: object, name: string | undefined, fields: { name: string, required: boolean }[] }[]} */
  function buttonsOf(message) {
    const found = []
    const inside = (piece, fields) => walk(piece, (one) => {
      if (one.tag === 'form' && one !== piece) {
        const inputs = []
        walk(one, (other) => {
          if (other.tag === 'input') inputs.push({ name: other.name, required: Boolean(other.required) })
          return true
        })
        inside(one, inputs)
        return false
      }
      if (one.tag === 'button') found.push({ words: one.text.content, value: one.behaviors[0].value, name: one.name, fields })
      return true
    })
    inside(cardIn(message), [])
    return found
  }

  // ----- what goes wrong -----

  /** From now on nobody gets through, or everybody does again. */
  function away(isAway = true) {
    feishu.isAway = isAway
    if (isAway) cut()
  }

  /** The connection of one app breaks, or that of all; they can come back at once. @param {App} [only] */
  function cut(only) {
    for (const one of only ? [only] : apps.values()) line.cut(one)
  }
}

/** What stands between a server and Feishu: each rule is for the next requests that it fits. */
function createWay() {
  const rules = []
  return { for: ruleFor, refuseNext, loseNext, hold, forget }

  function ruleFor(asked) {
    const rule = rules.find(({ fits, times }) => times > 0 && fits(asked))
    if (rule) rule.times--
    return rule
  }

  /** @param {(asked: { method: string, path: string, body: any }) => boolean} fits @param {{ status?: number, code: number, message?: string, wait?: number, times?: number }} how `wait`: seconds, as Feishu says it when it is too busy */
  function refuseNext(fits, { status = 400, code, message = 'refused', wait = 0, times = 1 }) {
    rules.push({ fits, times, before() { throw new Refused(status, code, message, wait) } })
  }

  /** It is done, and the connection breaks before anybody hears so. */
  function loseNext(fits, times = 1) {
    rules.push({ fits, times, isLost: true })
  }

  /** It waits before anything is done. @returns {{ reached: Promise<object>, release: () => void }} `reached`: once the first one stands there */
  function hold(fits, times = 1) {
    let [release, reach] = [() => {}, () => {}]
    const open = new Promise((resolve) => { release = resolve })
    const reached = new Promise((resolve) => { reach = resolve })
    rules.push({ fits, times, release, before(asked) { reach(asked); return open } })
    return { reached, release }
  }

  /** Nothing stands between any more, and what waits goes on. */
  function forget() {
    for (const { release } of rules.splice(0)) release?.()
  }
}
