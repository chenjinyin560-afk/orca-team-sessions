/**
 * Feishu, as far as the bots need it. Whatever goes to Feishu or comes from it goes through what this gives, and nothing
 * else on the server knows how Feishu is asked: so a stand-in can take its place. It knows nothing of sessions or of who may
 * do what.
 *
 * All words that leave are cleaned of secrets here once more, whoever wrote them: this is the one way out.
 */
import { randomUUID } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { cleanTextAgain } from '../../host/clean.mjs'
import { NOT_REACHED } from '../../host/link.mjs'
import { deepRewrite } from '../../host/vendor/claude-handoff/paths.js'
import { now } from '../clock.mjs'
import { longConnection } from './connection.mjs'

/** The one setting: where Feishu is. A stand-in has all of it at one address. */
export const FEISHU = 'https://open.feishu.cn'
const LIMIT = 15_000
/** A token is asked for anew this long before it ends. */
const TOKEN_AHEAD = 300_000
/** How often something is tried again that Feishu was too busy for, or that the network lost, and how long to wait before. */
const AGAIN = [1_000, 4_000, 15_000]
/** Feishu can ask for a longer pause than anybody waits for. */
const LONGEST_PAUSE = 30_000
/** So long nothing is sent for an app whose company has used up its calls of the month. */
const QUOTA_PAUSE = 3_600_000
/** The month is counted by the calendar, for all of its own apps together that a company has with the free version. */
const USED_UP = '这个月公司飞书应用的调用次数用完了，下个月 1 号恢复，或者请管理员升级飞书版本。'
const PAGES = 10
/** Where Feishu keeps the pictures of apps: its answer names the whole address, and nothing else is fetched for it. */
const PICTURES = /(?:^|\.)(?:feishucdn\.com|feishu\.cn|larksuitecdn\.com|pstatp\.com|byteimg\.com)$/
const MOST_PICTURE = 64 * 1024
/** What a picture begins with, and what it is then. */
const KINDS_OF_PICTURE = [['image/png', /^\x89PNG/], ['image/jpeg', /^\xff\xd8\xff/], ['image/gif', /^GIF8/], ['image/webp', /^RIFF[^]{4}WEBP/]]

/** What the numbers mean with which Feishu refuses, as far as something else is done about each. */
const KINDS = {
  token: [99991661, 99991663, 99991664, 99991668],
  secret: [10003, 10014, 20001, 99991660, 99991665, 99991543],
  /** The last one: the same message is being sent already, as its answer got lost. */
  busy: [99991400, 230020, 11232, 11233, 11247, 230049],
  quota: [99991403],
  scope: [99991672, 99991679, 230027, 10012],
  /** The bot is not in that group any more, or the group is gone. */
  notThere: [230002, 232009, 232011, 232025],
  /** Whom it is for cannot have messages from this bot, or nobody may write there now. */
  notAllowed: [230013, 230018, 230035, 230006, 11205],
  /** The message that this is about was taken back, or deleted. */
  taken: [230011, 231003, 230050, 230110],
  /** The group has no topics. Feishu's manual says the first, and people got the second as well. */
  noTopics: [230071, 230072],
  large: [230025, 230099, 200860]
}
const kindOf = (status, code) => Object.keys(KINDS).find((kind) => KINDS[kind].includes(code)) ?? (status === 429 ? 'busy' : status >= 500 || status === 0 ? 'network' : 'other')

/** The same message is being sent already. */
const SENDING = 230049
/**
 * What Feishu did not do. `kind` is one of those above, `network` for what never got there or got no answer, or `other`.
 * `isUnheard`: this time or one before, it got there and nobody heard what became of it, so it may have been done.
 */
export class FeishuError extends Error {
  constructor(message, { status = 0, code = null, kind = kindOf(status, code), wait = 0, isUnheard = (kind === 'network' && status > 0) || code === SENDING } = {}) {
    super(message)
    Object.assign(this, { status, code, kind, wait, isUnheard })
  }
}

/** What the app is to be able to do: each as Feishu calls it, and what does not work without it. */
export const SCOPES = [
  ['im:message.p2p_msg:readonly', '收不到私聊它的话'],
  ['im:message.group_at_msg:readonly', '收不到群里 @ 它的话'],
  ['im:message:send_as_bot', '不能回话'],
  ['im:message:readonly', '看不到被引用的那一句'],
  ['im:message.reactions:write_only', '不能贴“收到”'],
  ['im:chat:read', '不知道自己在哪些群里'],
  ['im:chat.members:read', '不知道群里说话的人叫什么'],
  ['im:chat.members:bot_access', '被拉进群、移出群时不知道'],
  ['contact:user.id:readonly', '不能按邮箱认出团队里的人'],
  ['contact:user.base:readonly', '不知道在飞书里点同意的人叫什么'],
  // What the owner asked for as 流式卡片 needs one more. Without it those answers come as 分步折叠.
  ['cardkit:card:write', '流式卡片用不了']
]
/** Those without which it cannot hear and speak at all. */
export const NEEDED = SCOPES.slice(0, 3).map(([scope]) => scope)
/** The last two say that other people may read a group now. What the app is allowed already is enough for them. */
const EVENTS = ['im.message.receive_v1', 'im.chat.member.bot.added_v1', 'im.chat.member.bot.deleted_v1', 'im.chat.member.user.added_v1', 'im.chat.updated_v1']
const CALLBACKS = ['card.action.trigger']

/**
 * @param {{ address?: string, log?: (line: string) => void, WebSocket?: typeof globalThis.WebSocket }} [options]
 */
export function createFeishuApi({ address = process.env.FEISHU || FEISHU, log = () => {}, WebSocket } = {}) {
  const open = address.replace(/\/+$/, '')
  const accounts = open.replace('://open.', '://accounts.')
  return {
    register, registered, app: (login) => createClient({ open, accounts, log, WebSocket, ...login }),
    /** Where an administrator of the company turns an app on, and where whoever made it looks after it. */
    adminPage: (appId) => `https://feishu.cn/admin/app/${appId}`,
    makersPage: (appId, part = 'baseinfo') => `${open}/app/${appId}/${part}`,
    /** Opens the private chat with a bot in Feishu's own program, and a group. */
    botChat: (appId) => `https://applink.feishu.cn/client/bot/open?appId=${inPath(appId)}`,
    groupChat: (chatId) => `https://applink.feishu.cn/client/chat/open?openChatId=${inPath(chatId)}`
  }

  /**
   * Asks for a link behind which somebody makes an app by one press, and with the same press allows it all that it is to be
   * able to do. It is good for a few minutes, and for one person. With `appId`, the page is about that app, and shows only
   * what it cannot do yet. All of it stands in the link, which a phone is to read from a square: so there is nothing in it that is not needed.
   * With `picks`, somebody chooses an app there that they have already: the page lists theirs, and nothing is asked of the one that they choose, as its manual does
   * not say what of its settings would be left. What it lacks is asked for later, with its `appId`, where the page shows just that.
   * @returns {Promise<{ link: string, code: string, every: number, lasts: number }>} `code`: what to ask `registered` with, `every` so many milliseconds
   */
  async function register({ name, appId = null, picks = false }) {
    await form({ action: 'init' }).catch(() => {}) // Feishu's own program says so first; what matters is said by the next one
    const said = await form({ action: 'begin', archetype: 'PersonalAgent', auth_method: 'client_secret', request_user_info: 'open_id' })
    const link = said.verification_uri_complete ?? said.verification_uri
    if (!said.device_code || !link) throw new FeishuError(`飞书没有给出创建的链接（${said.error ?? '没有说原因'}）`, { kind: 'other' })
    const page = new URL(link)
    if (!said.verification_uri_complete && said.user_code) page.searchParams.set('user_code', said.user_code)
    const wanted = { preset: false, scopes: { tenant: SCOPES.map(([scope]) => scope) }, events: { items: { tenant: EVENTS } }, callbacks: { items: CALLBACKS } }
    // With `createOnly`, the page hides the way to an app that is there: whoever wants a new one is not to change another by mistake.
    const about = picks ? {} : { name, ...(appId ? { clientID: appId } : { createOnly: 'true' }), addons: gzipSync(JSON.stringify(wanted)).toString('base64url') }
    const more = { from: 'sdk', source: 'node-sdk', tp: 'sdk', ...about }
    for (const [key, value] of Object.entries(more)) page.searchParams.set(key, value)
    return { link: String(page), code: said.device_code, every: (Number(said.interval) || 5) * 1_000, lasts: (Number(said.expires_in ?? said.expire_in) || 600) * 1_000 }
  }

  /** What became of such a link. @returns {Promise<{ state: 'waits' | 'slower' | 'refused' | 'expired' } | { state: 'made', appId: string, secret: string, openId: string | null }>} `openId`: who pressed it, as this app knows them */
  async function registered(code) {
    const said = await form({ action: 'poll', device_code: code })
    if (said.client_id && said.client_secret) return { state: 'made', appId: String(said.client_id), secret: String(said.client_secret), openId: said.user_info?.open_id ?? null }
    if (WAITING[said.error]) return { state: WAITING[said.error] }
    throw new FeishuError(`飞书没有说建好了没有（${said.error ?? '没有说原因'}）`, { kind: 'other' })
  }

  function form(fields) {
    return formTo(`${accounts}/oauth/v1/app/registration`, fields)
  }
}

/** A form of OAuth's. What went wrong is in the answer, as `error`. */
async function formTo(address, fields, headers = {}) {
  const response = await fetch(address, { method: 'POST', headers, body: new URLSearchParams(fields), signal: AbortSignal.timeout(LIMIT) }).catch(notReached)
  return await response.json().catch(() => null) ?? {}
}
/** What becomes of a link that somebody is to agree behind, as long as nobody has. */
const WAITING = { authorization_pending: 'waits', slow_down: 'slower', access_denied: 'refused', expired_token: 'expired', invalid_grant: 'expired' }

const notReached = (error) => {
  throw new FeishuError(`连不上飞书（${error.cause?.code ?? error.name}）`, { kind: 'network', isUnheard: !NOT_REACHED.includes(error.cause?.code) })
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref())
/** Whatever is read of a card or a message by people. */
const cleaned = (content) => deepRewrite(content, cleanTextAgain)
const inPath = encodeURIComponent
/** What is asked of these does not count, and is answered also when all is used up. */
const CONTACTS = '/open-apis/contact/'

/**
 * One app of Feishu's, as which this server speaks there.
 * @typedef {{ type: 'interactive' | 'post' | 'text', content: object }} Message
 * @typedef {{ messageId: string, threadId: string | null, chatId: string | null }} Sent
 * @param {{ open: string, accounts: string, log: (line: string) => void, WebSocket?: typeof globalThis.WebSocket, appId: string, secret: string, changed?: () => void }} app `changed`: `usedUp` is another one
 */
function createClient({ open, accounts, log, WebSocket, appId, secret, changed = () => {} }) {
  let token = null
  let asking = null
  let pausedUntil = 0
  /** What there is to say of it since Feishu has said that its company may ask no more this month, until it does something again that counts. */
  let usedUp = ''
  return {
    appId, usedUp: () => usedUp, whoAmI, picture, scopes, personByEmail, nameOf, askToSignIn, signedIn, chats, chat, peopleIn, message, send, reply, change, react, ...growingCards(call),
    /** @param {Omit<Parameters<typeof longConnection>[0], 'address' | 'appId' | 'secret' | 'log' | 'WebSocket'>} how */
    listen: (how) => longConnection({ address: open, appId, secret, log, WebSocket, ...how })
  }

  // ----- what the app is -----

  /** Also says whether the secret is right: with a wrong one it fails with the kind `secret`. `isOn`: the company lets the app be used. */
  async function whoAmI() {
    const said = await call('GET', '/open-apis/bot/v3/info')
    const bot = said.bot ?? said.data?.bot ?? {}
    return { openId: String(bot.open_id ?? ''), name: String(bot.app_name ?? ''), isOn: bot.activate_status === undefined || bot.activate_status === 2, picture: String(bot.avatar_url ?? '') }
  }

  /** The picture behind an address that `whoAmI` gave, as a page in Orca can show it, which can open no address. @returns {Promise<string | null>} */
  async function picture(address) {
    const { protocol, hostname, origin } = new URL(address)
    if (origin !== new URL(open).origin && (protocol !== 'https:' || !PICTURES.test(hostname))) return null
    const response = await fetch(address, { redirect: 'error', signal: AbortSignal.timeout(LIMIT) }).catch(notReached)
    if (!response.ok || Number(response.headers.get('content-length')) > MOST_PICTURE) return null
    const bytes = Buffer.from(await response.arrayBuffer())
    const [kind] = KINDS_OF_PICTURE.find(([, begins]) => begins.test(bytes.toString('latin1', 0, 12))) ?? []
    return kind && bytes.length <= MOST_PICTURE ? `data:${kind};base64,${bytes.toString('base64')}` : null
  }

  /** @returns {Promise<string[] | null>} those that the company has agreed to; null where Feishu does not say */
  async function scopes() {
    const said = await call('GET', '/open-apis/application/v6/scopes').catch(() => null)
    const all = said?.data?.scopes
    return Array.isArray(all) ? all.filter(({ grant_status }) => grant_status === 1).map(({ scope_name }) => scope_name) : null
  }

  // ----- who somebody is -----

  /**
   * By the address that stands in the company's contacts. Feishu does not look among the addresses of its own mail, which
   * many companies use, and finds only people that the app may see.
   * @returns {Promise<string | null>} what this app calls them; null when nobody is found
   */
  async function personByEmail(email) {
    const said = await call('POST', '/open-apis/contact/v3/users/batch_get_id?user_id_type=open_id', { emails: [email] })
    const found = (said.data?.user_list ?? []).find((one) => one.user_id)
    return found ? String(found.user_id) : null
  }

  /** What somebody is called in the company; '' where the app may not see that. */
  async function nameOf(openId) {
    const { data = {} } = await call('GET', `/open-apis/contact/v3/users/${inPath(openId)}?user_id_type=open_id`)
    return String(data.user?.name ?? '')
  }

  /**
   * Somebody is to sign in to this app as themselves: gives the link behind which they agree. Asked of Feishu is nothing but
   * who they are. (The grant for devices, RFC 8628, as Feishu's own command line uses it.)
   * @returns {Promise<{ link: string, code: string, every: number, lasts: number }>} `code`: what to ask `signedIn` with, `every` so many milliseconds
   */
  async function askToSignIn() {
    const said = await formTo(`${accounts}/oauth/v1/device_authorization`, { client_id: appId }, { authorization: `Basic ${Buffer.from(`${appId}:${secret}`).toString('base64')}` })
    const link = said.verification_uri_complete ?? said.verification_uri
    if (!said.device_code || !link) throw new FeishuError(`飞书没有给出登录的链接（${said.error_description ?? said.error ?? '没有说原因'}）`, { kind: 'other' })
    return { link: String(link), code: String(said.device_code), every: (Number(said.interval) || 5) * 1_000, lasts: (Number(said.expires_in) || 240) * 1_000 }
  }

  /** What became of it. With what Feishu gives for their yes it is asked once who that is, and it is not kept. @returns {Promise<{ state: 'waits' | 'slower' | 'refused' | 'expired' } | { state: 'agreed', openId: string }>} */
  async function signedIn(code) {
    const said = await formTo(`${accounts}/oauth/v3/token`, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: code, client_id: appId, client_secret: secret })
    if (!said.access_token) {
      if (WAITING[said.error]) return { state: WAITING[said.error] }
      throw new FeishuError(`飞书没有说同意了没有（${said.error_description ?? said.error ?? '没有说原因'}）`, { kind: 'other' })
    }
    const { data } = await ask('GET', '/open-apis/authen/v1/user_info', undefined, said.access_token)
    if (!data?.open_id) throw new FeishuError('飞书没有说同意的是谁', { kind: 'other' })
    return { state: 'agreed', openId: String(data.open_id) }
  }

  // ----- groups, and who is in them -----

  /** All that the bot is in. @returns {Promise<{ id: string, name: string }[]>} */
  function chats() {
    return pages('/open-apis/im/v1/chats', { page_size: 100 }, ({ chat_id: id, name }) => ({ id, name: String(name ?? '') }))
  }

  /** `isExternal`: people of other companies are in it. `isOpen`: false once it was dissolved. */
  async function chat(chatId) {
    const { data = {} } = await call('GET', `/open-apis/im/v1/chats/${inPath(chatId)}`)
    return { id: chatId, name: String(data.name ?? ''), people: Number(data.user_count) || 0, isExternal: Boolean(data.external), isOpen: !String(data.chat_status).startsWith('dissolved') }
  }

  /** `company`: by Feishu's name for it. @returns {Promise<{ openId: string, name: string, company: string }[]>} */
  function peopleIn(chatId) {
    return pages(`/open-apis/im/v1/chats/${inPath(chatId)}/members`, { member_id_type: 'open_id', page_size: 100 }, ({ member_id: openId, name, tenant_key: company }) => ({ openId, name: String(name ?? ''), company: String(company ?? '') }))
  }

  /** @returns {Promise<{ type: string, content: string, mentions: object[], by: { id: string, isApp: boolean } } | null>} null for one that was taken back */
  async function message(messageId) {
    const said = await call('GET', `/open-apis/im/v1/messages/${inPath(messageId)}`)
    const one = said.data?.items?.[0]
    if (!one || one.deleted) return null
    return { type: String(one.msg_type), content: String(one.body?.content ?? ''), mentions: one.mentions ?? [], by: { id: String(one.sender?.id ?? ''), isApp: one.sender?.sender_type === 'app' } }
  }

  // ----- saying something -----
  // `once`: the same message is not there twice under one name, however often it is tried within an hour. None goes out without. `still`: see `call`.

  /** @param {{ chat: string } | { person: string }} to @param {Message} said @returns {Promise<Sent>} */
  function send(to, { type, content }, once, still) {
    const kind = 'person' in to ? 'open_id' : 'chat_id'
    return call('POST', `/open-apis/im/v1/messages?receive_id_type=${kind}`, { receive_id: to.person ?? to.chat, msg_type: type, content: JSON.stringify(cleaned(content)), uuid: once.slice(0, 50) }, still).then(sentAs)
  }

  /** Under a message: quoting it, or in a topic of its own. @returns {Promise<Sent>} */
  function reply(messageId, { type, content }, { inThread = false, once, still }) {
    return call('POST', `/open-apis/im/v1/messages/${inPath(messageId)}/reply`, { msg_type: type, content: JSON.stringify(cleaned(content)), reply_in_thread: inThread, uuid: once.slice(0, 50) }, still).then(sentAs)
  }

  /** Puts another card in the place of one of its own. Nobody hears a sound by that. */
  function change(messageId, { content }, still) {
    return call('PATCH', `/open-apis/im/v1/messages/${inPath(messageId)}`, { content: JSON.stringify(cleaned(content)) }, still)
  }

  function react(messageId, emoji) {
    return call('POST', `/open-apis/im/v1/messages/${inPath(messageId)}/reactions`, { reaction_type: { emoji_type: emoji } })
  }

  // ----- asking -----

  async function pages(path, query, take) {
    const found = []
    let next = ''
    for (let page = 0; page < PAGES; page++) {
      const { data = {} } = await call('GET', `${path}?${new URLSearchParams({ ...query, ...(next && { page_token: next }) })}`)
      found.push(...(data.items ?? []).map(take))
      next = data.has_more ? data.page_token : ''
      if (!next) break
    }
    return found
  }

  /**
   * What Feishu was too busy for and what the network lost is tried again; nothing else gets better by that.
   * @param {() => unknown} [still] asked right before each try, as what waited may not be so any more; it throws when nothing is to go out
   */
  async function call(method, path, body, still) {
    if (now() < pausedUntil) throw new FeishuError(USED_UP, { kind: 'quota' })
    let isTokenNew = false
    let isUnheard = false
    const unheard = (error) => {
      isUnheard ||= error.isUnheard
      throw error
    }
    for (let tries = 0; ; tries++) {
      try {
        const bearer = await tokenNow()
        await still?.()
        const said = await ask(method, path, body, bearer).catch(unheard)
        if (!path.startsWith(CONTACTS)) noteUsedUp('')
        return said
      } catch (error) {
        if (error.kind === 'quota') {
          pausedUntil = now() + QUOTA_PAUSE
          noteUsedUp(USED_UP)
          throw new FeishuError(USED_UP, { ...error, isUnheard })
        }
        if (error.kind === 'token' && !isTokenNew) {
          isTokenNew = true
          token = null
          continue
        }
        if (!['busy', 'network'].includes(error.kind) || tries >= AGAIN.length) throw error instanceof FeishuError ? new FeishuError(error.message, { ...error, isUnheard }) : error
        await pause(Math.min(LONGEST_PAUSE, Math.max(AGAIN[tries], error.wait)))
      }
    }
  }

  function noteUsedUp(words) {
    if (usedUp === words) return
    usedUp = words
    changed()
  }

  async function ask(method, path, body, bearer) {
    const response = await fetch(open + path, {
      method, headers: { ...(bearer && { authorization: `Bearer ${bearer}` }), ...(body && { 'content-type': 'application/json; charset=utf-8' }) },
      body: body && JSON.stringify(body), signal: AbortSignal.timeout(LIMIT)
    }).catch(notReached)
    const said = await response.json().catch(() => null)
    if (response.ok && said && (said.code ?? 0) === 0) return said
    // Where it was asked, without what stands after the question mark; what was sent is in no error.
    throw new FeishuError(`飞书没有照做（${method} ${path.split('?')[0]}，${said?.code ?? response.status}）：${said?.msg ?? '没有说原因'}`, {
      status: response.status, code: said?.code ?? null, wait: (Number(response.headers.get('x-ogw-ratelimit-reset')) || 0) * 1_000
    })
  }

  /** One at a time, however many want to say something. */
  async function tokenNow() {
    if (token && Date.now() < token.until) return token.text
    asking ??= ask('POST', '/open-apis/auth/v3/tenant_access_token/internal', { app_id: appId, app_secret: secret }).finally(() => {
      asking = null
    })
    const { tenant_access_token: text, expire } = await asking
    const lasts = (Number(expire) || 7_200) * 1_000
    token = { text, until: Date.now() + Math.max(lasts - TOKEN_AHEAD, lasts / 2) }
    return text
  }
}

/** Such a card is made first and sent by its name. Each change has a number that is larger than the one before. @param {(method: string, path: string, body?: object, still?: () => unknown) => Promise<any>} call */
function growingCards(call) {
  return { makeCard, putText, putCard, endStream }

  async function makeCard(card, still) {
    const said = await call('POST', '/open-apis/cardkit/v1/cards', { type: 'card_json', data: JSON.stringify(cleaned(card)) }, still)
    return String(said.data?.card_id ?? '')
  }
  /** All of the text each time; Feishu shows what is new of it as if it were typed. */
  function putText(cardId, element, text, number, still) {
    return call('PUT', `/open-apis/cardkit/v1/cards/${inPath(cardId)}/elements/${inPath(element)}/content`, { content: cleanTextAgain(text), sequence: number, uuid: randomUUID() }, still)
  }
  function putCard(cardId, card, number, still) {
    return call('PUT', `/open-apis/cardkit/v1/cards/${inPath(cardId)}`, { card: { type: 'card_json', data: JSON.stringify(cleaned(card)) }, sequence: number, uuid: randomUUID() }, still)
  }
  function endStream(cardId, number) {
    return call('PATCH', `/open-apis/cardkit/v1/cards/${inPath(cardId)}/settings`, { settings: JSON.stringify({ config: { streaming_mode: false } }), sequence: number, uuid: randomUUID() })
  }
}

const sentAs = ({ data = {} }) => ({ messageId: String(data.message_id ?? ''), threadId: data.thread_id ?? null, chatId: data.chat_id ?? null })
