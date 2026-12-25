/**
 * Sends something to an address that a person gave. Two kinds: that of the bot that anybody can add to a group in Feishu
 * (自定义机器人), which wants Feishu's own form and signature; any other gets our JSON, signed as Standard Webhooks says
 * (github.com/standard-webhooks/standard-webhooks). The server has no packages from elsewhere, so that signature, one
 * line of HMAC, is made here.
 *
 * The team server stands inside the company's network, and whoever gives an address could reach with it what they
 * cannot reach themselves. So it goes to public addresses only, but for hosts that an administrator has allowed; the
 * address that a name leads to is looked at when the connection is made, and nobody is sent on to another place.
 */
import { createHmac, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'

const FEISHU = /^https:\/\/open\.(?:feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\/[\w-]+$/
const LIMIT = 10_000
/** Of what it answers, only that much is read. */
const LONGEST_ANSWER = 4_096

const INNER = new BlockList()
for (const [address, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) INNER.addSubnet(address, bits, 'ipv4')
/** Also those that lead to an address of the fourth version which stands in them. One that is written as `::ffff:7f00:1` the list knows for that by itself. */
for (const [address, bits] of [['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 9], ['ff00::', 8]]) INNER.addSubnet(address, bits, 'ipv6')

const isInner = (address) => INNER.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')

/**
 * Why something did not get there. `code`: `inner`, `sign`, `word`, `address` and `other` as in `HookTried` of
 * src/feishu/project/protocol.ts; `gone`: it says that nobody wants to hear of it any more; `unsure`: all of it was sent,
 * and nothing came back.
 */
export class NotSent extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export const isFeishu = (address) => FEISHU.test(address)

/** @returns {URL} @throws {NotSent} */
export function addressFrom(typed) {
  const url = URL.parse(String(typed).trim())
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new NotSent('address', '这不像一个网址')
  return url
}

/** What tells one address from another, without what lets anybody send to it. */
export function inShort(address) {
  const { host, pathname } = new URL(address)
  return isFeishu(address) ? `${host}/…${pathname.slice(-4)}` : host
}

/** A key for our own signature, in the form that programs for Standard Webhooks take. */
export const newKey = () => `whsec_${randomBytes(24).toString('base64')}`

/**
 * Something in Feishu's form. It is plain text: in the other forms a title could speak to everybody in the group.
 * @param {{ title: string, lines: { text: string, link?: string }[] }} said
 */
export function forFeishu({ title, lines }, signKey, now = Date.now()) {
  const timestamp = String(Math.floor(now / 1000))
  // Feishu wants it this way round: the time and the key are the key, and nothing is what is signed.
  const sign = signKey && createHmac('sha256', `${timestamp}\n${signKey}`).update('').digest('base64')
  return {
    ...(sign && { timestamp, sign }), msg_type: 'post',
    content: { post: { zh_cn: { title, content: lines.map(({ text, link }) => [{ tag: 'text', text }, ...(link ? [{ tag: 'a', text: ' 打开', href: link }] : [])]) } } }
  }
}

/** The headers by which whoever gets our JSON knows that it is from us, and the same when it comes twice. */
function signed(id, body, key, now = Date.now()) {
  const timestamp = String(Math.floor(now / 1000))
  const signature = createHmac('sha256', Buffer.from(key.replace(/^whsec_/, ''), 'base64')).update(`${id}.${timestamp}.${body}`).digest('base64')
  return { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': `v1,${signature}` }
}

/** What Feishu's bot says when it does not take something, and what is to be done about it. */
const FEISHU_SAYS = {
  19021: ['sign', '这个机器人开了签名，密钥没有给，或者不对'],
  19022: ['other', '这个机器人只收名单里的 IP。在飞书的群机器人设置里，把团队服务器的 IP 加进去'],
  19024: ['word', '这个机器人要求消息里有关键词。在飞书的群机器人设置里，把关键词改成“缺陷”，我们每条开头都有这两个字'],
  19001: ['address', '飞书说没有这个机器人，可能已经从群里删掉了']
}

/**
 * @param {{ address: string, signKey?: string | null, id: string, body: object, allowed: string[] }} what `allowed`: hosts inside that an administrator has let through
 * @throws {NotSent}
 */
export async function send({ address, signKey, id, body, allowed }) {
  const url = addressFrom(address)
  const text = JSON.stringify(body)
  const toFeishu = isFeishu(address)
  const { status, answer } = await post(url, text, toFeishu || !signKey ? {} : signed(id, text, signKey), toFeishu || allowed.includes(url.host))
  if (status === 410) throw new NotSent('gone', '对方说不用再发了（410）')
  if (status < 200 || status >= 300) throw new NotSent('other', `对方回了 ${status}`)
  if (!toFeishu) return
  const { code = 0, msg = '' } = parsed(answer)
  if (code === 0) return
  const [kind, words] = FEISHU_SAYS[code] ?? ['other', `飞书没有收：${String(msg).slice(0, 100)}（${code}）`]
  throw new NotSent(kind, words)
}

function parsed(text) {
  try {
    return Object(JSON.parse(text))
  } catch {
    return {}
  }
}

/** Nothing is followed that leads elsewhere: `http.request` does not do that by itself. */
function post(url, body, headers, mayBeInner) {
  const inner = () => new NotSent('inner', '这是内网地址，要管理员先加进名单')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  // For an address in numbers nobody is asked where it leads.
  if (!mayBeInner && isIP(host) && isInner(host)) return Promise.reject(inner())
  const guarded = (name, options, done) => lookup(name, { ...options, all: true }, (error, found = []) => {
    if (error) return done(error)
    // Node itself takes for granted that there is one, and would throw where nobody catches it.
    if (found.length === 0) return done(new NotSent('address', '找不到这个网址的服务器'))
    if (!mayBeInner && found.some(({ address }) => isInner(address))) return done(inner())
    if (options.all) done(null, found)
    else done(null, found[0].address, found[0].family)
  })
  return new Promise((resolve, reject) => {
    let isSent = false
    const failed = (error) => reject(error instanceof NotSent ? error : isSent ? new NotSent('unsure', '发出去了，对方没有回话，不知道收到没有') : new NotSent('other', error.name === 'TimeoutError' ? '对方没有及时回应' : `连不上（${error.code ?? error.message}）`))
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST', lookup: guarded, signal: AbortSignal.timeout(LIMIT), agent: false,
      headers: { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), 'user-agent': 'team-sessions', ...headers }
    }, (response) => {
      let answer = ''
      response.setEncoding('utf8')
      response.on('data', (chunk) => { if (answer.length < LONGEST_ANSWER) answer += chunk })
      response.on('end', () => resolve({ status: response.statusCode, answer }))
      response.on('error', failed)
    })
    request.on('error', failed)
    request.on('finish', () => { isSent = true })
    request.end(body)
  })
}
