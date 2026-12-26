/** What a server can ask the made-up Feishu for, and what that refuses: see `fake-feishu.mjs`. */
import { randomUUID } from 'node:crypto'

const [MOST_IN_A_SECOND, MOST_BYTES, MOST_TABLES] = [5, 30 * 1024, 5]
const [HOUR, GROWS_FOR] = [3_600_000, 10 * 60_000]
/** What a card of the second kind can be made of, as far as the bots use it. */
const TAGS = new Set(['markdown', 'div', 'plain_text', 'button', 'column_set', 'column', 'hr', 'form', 'input', 'collapsible_panel', 'standard_icon'])
/** What an app may do here for which nothing else is said: what the server asks for, and no more. */
export const SCOPES = [
  'im:message.p2p_msg:readonly', 'im:message.group_at_msg:readonly', 'im:message:send_as_bot', 'im:message:readonly', 'im:message.reactions:write_only', 'im:chat:read', 'im:chat.members:read', 'im:chat.members:bot_access',
  'contact:user.id:readonly', 'cardkit:card:write'
]

/** Each of these is enough to ask about somebody. With the first alone the answer has no name: for that the app needs `contact:user.base:readonly` as well. As the manual has it, and as the real Feishu refused it on 2026-12-25. */
const ABOUT_PEOPLE = ['contact:contact.base:readonly', 'contact:contact:access_as_app', 'contact:contact:readonly', 'contact:contact:readonly_as_app']
const NAMES = ['contact:user.base:readonly', ...ABOUT_PEOPLE.slice(1)]

/** What Feishu says instead of doing it. `wait`: seconds after which it may be tried again. */
export class Refused extends Error {
  constructor(status, code, message, wait = 0) {
    super(message)
    Object.assign(this, { status, code, wait })
  }
}
/** An answer that is not of the kind `{ code, msg, data }`. */
class Plain {
  constructor(body, status = 200) {
    Object.assign(this, { body, status })
  }
}
const refuse = (code, message) => {
  throw new Refused(400, code, message)
}

/** Goes through a card, piece by piece, into each of which `look` says true. */
export function walk(value, look) {
  if (Array.isArray(value)) return value.forEach((one) => walk(one, look))
  if (value === null || typeof value !== 'object' || !look(value)) return
  for (const one of Object.values(value)) if (typeof one === 'object') walk(one, look)
}

/** @param {any} world of fake-feishu.mjs: what there is, and `clock` */
export function createApi(world) {
  const { apps, people, chats, messages, cards, tokens, links, company, clock, next, add, privateChat, openIdOf, isExternal } = world
  const routes = routesOf()
  return { answer, checked }

  /** @returns {{ status: number, body: any }} @throws {Refused} */
  function answer(asked) {
    for (const [method, path, scope, does] of routes) {
      const found = method === asked.method && path.exec(asked.path)
      if (!found) continue
      if (scope !== null) requireMay(asked.app, scope)
      const said = does(asked, ...found.slice(1).map(decodeURIComponent))
      return said instanceof Plain ? said : { status: 200, body: { code: 0, msg: 'success', data: said } }
    }
    throw new Refused(404, 404, `There is no ${asked.method} ${asked.path} at Feishu`)
  }

  function requireMay(one, scope) {
    if (!one) refuse(99991663, 'Invalid access token for authorization. Please make a test with token attached.')
    if (scope && one.needsAdmin) refuse(230006, 'Bot ability is not activated.')
    if (scope && !may(one, scope)) refuse(99991672, `Access denied. One of the following scopes is required: [${[scope].flat().join(', ')}].应用尚未开通所需的应用身份权限`)
  }

  /** @param {string | string[]} wanted one of these is enough */
  function may({ scopes }, wanted) {
    return [wanted].flat().some((scope) => world.feishu.alsoAllowed.has(scope) || (scopes ? scopes.has(scope) : SCOPES.includes(scope)))
  }

  // ----- messages -----

  /** What Feishu refuses a message for. */
  function checked(type, content) {
    if (Buffer.byteLength(JSON.stringify(content)) > MOST_BYTES) refuse(230025, 'The length of the message content reaches its limit.')
    if (type !== 'interactive' || (content.type === 'card' && cards.has(content.data?.card_id))) return content
    if (content.schema !== '2.0' || !Array.isArray(content.body?.elements)) refuse(230099, 'Failed to create card content.')
    let tables = 0
    walk(content, (piece) => {
      if (piece.tag !== undefined && !TAGS.has(piece.tag)) refuse(230099, `Failed to create card content: unsupported tag ${piece.tag}`)
      if (piece.tag === 'markdown') tables += piece.content.replace(/```[^]*?```/g, '').match(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*\|.*$/gm)?.length ?? 0
      return true
    })
    if (tables > MOST_TABLES) refuse(230099, 'Failed to create card content: table number over limit')
    return content
  }

  function isIn(one, chat) {
    if (!chat?.apps.has(one)) refuse(230002, 'The bot can not be outside the group.')
    if (!chat.isOpen) refuse(232009, 'Your request specifies a chat which has already been dissolved.')
    if (chat.kind === 'p2p' && [...chat.people].some(({ hides }) => hides.has(one))) refuse(230013, 'Bot has NO availability to this user.')
    return chat
  }

  function messageFor(one, id) {
    const message = messages.get(id)
    if (!message) refuse(230001, 'Your request contains an invalid request parameter.')
    if (message.isDeleted) refuse(230011, 'The message is recalled.')
    isIn(one, message.chat)
    return message
  }

  /** The same under one name is there once within an hour; and nobody writes faster than Feishu lets them. */
  function sent(one, chat, uuid, make) {
    const name = `${chat.id} ${uuid}`
    const before = uuid && one.said.get(name)
    if (before && clock() - before.at < HOUR) return world.feishu.again === 'refused' ? refuse(230049, 'The message is being sent.') : shown(before)
    if (chat.messages.filter(({ by, at }) => 'secret' in by && clock() - at < 1_000).length >= MOST_IN_A_SECOND) refuse(230020, 'This operation triggers the frequency limit.')
    const message = make()
    if (uuid) one.said.set(name, message)
    return shown(message)
  }

  function shown({ id, chat, thread, root, parent, type, content, at, by, isDeleted, marks }) {
    const sender = 'secret' in by ? { id: by.id, id_type: 'app_id', sender_type: 'app', tenant_key: company } : { id: by.key, id_type: 'open_id', sender_type: 'user', tenant_key: by.company }
    return {
      message_id: id, chat_id: chat.id, ...(root && { root_id: root, parent_id: parent }), ...(thread && { thread_id: thread }), msg_type: type, create_time: String(at), update_time: String(at), deleted: isDeleted, updated: false, sender, body: { content },
      mentions: marks.map(({ key, one }) => ({ key, id: one.openId, id_type: 'open_id', name: one.name, tenant_key: company }))
    }
  }

  function cardFrom({ msg_type: type, content }) {
    return { type, content: JSON.stringify(checked(type, JSON.parse(content))) }
  }

  /** Each change of a card that grows has a larger number than the one before. */
  function growing(id, number) {
    const card = cards.get(id)
    if (!card) refuse(200740, 'The card entity does not exist')
    if (!(number > card.number)) refuse(300317, 'The sequence number for operating on the card did not increment consecutively')
    card.number = number
    return card
  }

  // ----- agreeing behind a link -----

  function tokenOf(one, who = null) {
    const token = `${who ? 'u' : 't'}-${randomUUID()}`
    tokens.set(token, { app: one, who })
    return token
  }

  function linkFor(kind, one = null) {
    const [code, device] = [`${next('CODE')}-FEISHU`, `d-${randomUUID()}`]
    links.set(code, { kind, device, app: one, state: 'waits', by: null })
    const page = `${world.feishu.address}/page/agree`
    return new Plain({ device_code: device, user_code: code, verification_uri: page, verification_uri_complete: `${page}?user_code=${code}`, interval: 1, expires_in: 600 })
  }

  /** @param {(asked: { app: any, by: any }) => object} give what there is once somebody has agreed; else it says what OAuth does */
  function agreedTo(device, give) {
    const asked = [...links.values()].find((one) => one.device === device)
    if (asked?.state === 'agreed') return new Plain(give(asked))
    return new Plain({ error: !asked ? 'expired_token' : asked.state === 'refused' ? 'access_denied' : 'authorization_pending' }, 400)
  }

  function personFrom(one, openId) {
    return [...people.values()].find((other) => openIdOf(one, other) === openId)
  }

  // ----- all of it -----

  /** Method, path, the scope that the app needs for it ('' for none, null where it is no app that asks), and what it does. */
  function routesOf() {
    return [...signing(), ...looking(), ...writing(), ...growingCards()]
  }

  function signing() {
    return [
      ['POST', /^\/oauth\/v1\/app\/registration$/, null, ({ body: { action, device_code: device } }) => {
        if (action === 'init') return new Plain({ supported_auth_methods: ['client_secret'] })
        if (action === 'begin') return linkFor('make')
        return agreedTo(device, ({ app, by }) => ({ client_id: app.id, client_secret: app.secret, user_info: { open_id: openIdOf(app, by), tenant_brand: 'feishu' } }))
      }],
      ['POST', /^\/oauth\/v1\/device_authorization$/, null, ({ body, basic }) => {
        const one = apps.get(body.client_id)
        return one && Buffer.from(basic ?? '', 'base64').toString() === `${one.id}:${one.secret}` ? linkFor('signIn', one) : new Plain({ error: 'invalid_client' }, 400)
      }],
      ['POST', /^\/oauth\/v3\/token$/, null, ({ body }) => {
        if (!apps.has(body.client_id) || apps.get(body.client_id).secret !== body.client_secret) return new Plain({ error: 'invalid_client' }, 400)
        return agreedTo(body.device_code, ({ app, by }) => ({ access_token: tokenOf(app, by), token_type: 'Bearer', expires_in: 7_200 }))
      }],
      ['GET', /^\/open-apis\/authen\/v1\/user_info$/, null, ({ token }) => {
        const { app, who } = tokens.get(token) ?? {}
        return who ? { open_id: openIdOf(app, who), union_id: `on_${who.key}`, name: who.name, tenant_key: who.company } : refuse(20005, 'The user access token passed is invalid.')
      }],
      ['POST', /^\/open-apis\/auth\/v3\/tenant_access_token\/internal$/, null, ({ body }) => {
        const one = apps.get(body.app_id)
        if (!one) refuse(10003, 'invalid param')
        if (one.secret !== body.app_secret) refuse(10014, 'app secret invalid')
        return new Plain({ code: 0, msg: 'ok', tenant_access_token: tokenOf(one), expire: 7_200 })
      }],
      ['POST', /^\/callback\/ws\/endpoint$/, null, ({ body: { AppID: id, AppSecret: secret } }) => {
        if (!apps.has(id) || apps.get(id).secret !== secret) return new Plain({ code: 1000040345, msg: 'app_id or app_secret is invalid' })
        return { URL: `${world.feishu.address.replace('http', 'ws')}/ws?device_id=${next('d')}&service_id=1&app=${id}`, ClientConfig: { PingInterval: 120, ReconnectCount: -1, ReconnectInterval: 120, ReconnectNonce: 30 } }
      }]
    ]
  }

  function looking() {
    return [
      ['GET', /^\/open-apis\/bot\/v3\/info$/, '', ({ app }) => new Plain({ code: 0, msg: 'ok', bot: { activate_status: app.needsAdmin ? 1 : 2, app_name: app.name, avatar_url: '', open_id: app.openId } })],
      ['GET', /^\/open-apis\/application\/v6\/scopes$/, '', ({ app }) => ({ scopes: [...app.scopes ?? SCOPES].map((name) => ({ scope_name: name, scope_type: 'tenant', grant_status: app.needsAdmin ? 2 : 1 })) })],
      ['POST', /^\/open-apis\/contact\/v3\/users\/batch_get_id$/, 'contact:user.id:readonly', ({ app, body: { emails = [] } }) => ({
        user_list: emails.map((email) => {
          const found = [...people.values()].find((other) => other.email === email && other.company === company)
          return { ...(found && { user_id: openIdOf(app, found) }), email }
        })
      })],
      ['GET', /^\/open-apis\/contact\/v3\/users\/([^/]+)$/, ABOUT_PEOPLE, ({ app }, openId) => {
        const found = personFrom(app, openId)
        return found ? { user: { open_id: openId, union_id: `on_${found.key}`, ...(may(app, NAMES) && { name: found.name }) } } : refuse(99992351, 'not a valid open_id')
      }],
      ['GET', /^\/open-apis\/im\/v1\/chats$/, 'im:chat:read', ({ app }) => {
        const its = [...chats.values()].filter((chat) => chat.kind === 'group' && chat.isOpen && chat.apps.has(app))
        return { items: its.map((chat) => ({ chat_id: chat.id, name: chat.name, external: isExternal(chat), tenant_key: company, chat_status: 'normal' })), page_token: '', has_more: false }
      }],
      ['GET', /^\/open-apis\/im\/v1\/chats\/([^/]+)$/, 'im:chat:read', ({ app }, id) => {
        const chat = chats.get(id)
        if (!chat?.apps.has(app)) refuse(232011, 'Operator can NOT be out of the chat.')
        return { name: chat.name, external: isExternal(chat), user_count: String(chat.people.size), bot_count: String(chat.apps.size), chat_status: chat.isOpen ? 'normal' : 'dissolved', group_message_type: 'chat', tenant_key: company }
      }],
      ['GET', /^\/open-apis\/im\/v1\/chats\/([^/]+)\/members$/, 'im:chat.members:read', ({ app }, id) => {
        const within = [...isIn(app, chats.get(id)).people]
        return { items: within.map((other) => ({ member_id_type: 'open_id', member_id: openIdOf(app, other), name: other.name, tenant_key: other.company })), page_token: '', has_more: false, member_total: within.length }
      }],
      ['GET', /^\/open-apis\/im\/v1\/messages\/([^/]+)$/, 'im:message:readonly', ({ app }, id) => {
        const message = messageFor(app, id)
        // Of a group, only to an app that may read all that is said in groups.
        if (message.chat.kind === 'group' && !may(app, 'im:message.group_msg')) refuse(230027, 'Lack of necessary permissions.')
        return { items: [shown(message)] }
      }]
    ]
  }

  function writing() {
    return [
      ['POST', /^\/open-apis\/im\/v1\/messages$/, 'im:message:send_as_bot', ({ app, query, body }) => {
        const whom = query.get('receive_id_type') === 'open_id' ? personFrom(app, body.receive_id) : null
        const chat = whom ? privateChat(app, whom) : chats.get(body.receive_id)
        return sent(app, isIn(app, chat), body.uuid, () => add(chat, { by: app, ...cardFrom(body) }))
      }],
      ['POST', /^\/open-apis\/im\/v1\/messages\/([^/]+)\/reply$/, 'im:message:send_as_bot', ({ app, body }, id) => {
        const to = messageFor(app, id)
        return sent(app, to.chat, body.uuid, () => {
          if (body.reply_in_thread && !to.thread && !to.chat.hasTopics) refuse(230071, 'The group to which the message belongs does not support reply in thread.')
          const said = cardFrom(body)
          if (body.reply_in_thread) to.thread ??= next('omt_')
          return add(to.chat, { by: app, ...said, parent: to.id, root: to.root ?? to.id, thread: to.thread })
        })
      }],
      ['PATCH', /^\/open-apis\/im\/v1\/messages\/([^/]+)$/, 'im:message:send_as_bot', ({ app, body }, id) => {
        const message = messageFor(app, id)
        if (message.by !== app || message.type !== 'interactive') refuse(230001, 'This message is NOT a card.')
        world.put(message, checked('interactive', JSON.parse(body.content)))
        return {}
      }],
      ['POST', /^\/open-apis\/im\/v1\/messages\/([^/]+)\/reactions$/, 'im:message.reactions:write_only', ({ app, body }, id) => {
        messageFor(app, id).reactions.push(body.reaction_type.emoji_type)
        return { reaction_id: next('r') }
      }]
    ]
  }

  function growingCards() {
    return [
      ['POST', /^\/open-apis\/cardkit\/v1\/cards$/, 'cardkit:card:write', ({ body }) => {
        const id = next('73')
        cards.set(id, { content: checked('interactive', JSON.parse(body.data)), number: 0, since: clock() })
        return { card_id: id }
      }],
      ['PUT', /^\/open-apis\/cardkit\/v1\/cards\/([^/]+)$/, 'cardkit:card:write', ({ body }, id) => {
        growing(id, body.sequence).content = checked('interactive', JSON.parse(body.card.data))
        return {}
      }],
      ['PUT', /^\/open-apis\/cardkit\/v1\/cards\/([^/]+)\/elements\/([^/]+)\/content$/, 'cardkit:card:write', ({ body }, id, element) => {
        const { content, since } = growing(id, body.sequence)
        if (!content.config?.streaming_mode) refuse(300309, 'Card streaming closed')
        if (clock() - since > GROWS_FOR) refuse(200850, 'Card streaming timeout')
        walk(content, (piece) => {
          if (piece.element_id === element) piece.content = body.content
          return true
        })
        return {}
      }],
      ['PATCH', /^\/open-apis\/cardkit\/v1\/cards\/([^/]+)\/settings$/, 'cardkit:card:write', ({ body }, id) => {
        const { content } = growing(id, body.sequence)
        content.config = { ...content.config, ...JSON.parse(body.settings).config }
        return {}
      }]
    ]
  }
}
