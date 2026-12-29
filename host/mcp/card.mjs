/**
 * What is shared of an MCP server: a card that says which program it starts or which address it goes to, and what
 * everybody has to fill in themselves. A key is on it by its name alone, wherever it stood: in the environment, in a
 * header, between the arguments or in the address. There is no place on a card for the value of one.
 *
 * Nothing is guessed there that can be known: of the environment and the headers no value is taken at all. Only the
 * arguments and the address, which are to be seen, are looked through. The team server uses this file as well: it takes a
 * card only if it is one, and nothing that stands beside it.
 */
import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { cleanTextAgain } from '../clean.mjs'
import { inOneLine, packageOf, programOf, withoutCmd, withVersion } from './package-of.mjs'

/**
 * `where`: what is filled in goes there; in an argument or the address it stands as `{NAME}`. `shape`: what stands around
 * it in a header, as `Bearer {}`. `how`: where to get one, in the words of whoever shares it.
 * @typedef {{ name: string, where: 'env' | 'arg' | 'url' | 'header', how: string, shape?: string }} Key
 * `given`: what is in the environment and no secret, as whoever shares it has said. `login`: everybody signs in with their
 * own account. `inside`: it is only reached from the company's network. `tools`, `tokens`: as they were when it was
 * shared, null where that was not tried or did not work.
 * @typedef {{ type: 'command' | 'address', command: string, args: string[], url: string, keys: Key[], given: Record<string, string>, login: boolean, inside: boolean,
 *   tools: number | null, tokens: number | null, toolNames: string[] }} Card
 * As the agents have it in their files: a program to start or an address to go to.
 * @typedef {{ command: string, args: string[], env: Record<string, string> } | { url: string, headers: Record<string, string> }} McpServer
 */

const SECRET_NAME = /(?:^|[_.-])(?:pass(?:word|wd|phrase|code)?|pwd|secrets?|tokens?|api[_-]?key|key|credentials?|auth(?:orization)?|cookie|sig(?:nature)?|bearer|pat|dsn)(?:$|[_.-])/i
const ENV_NAME = /^[A-Za-z_]\w{0,127}$/
const HEADER_NAME = /^[!#$%&'*+.^_`|~\w-]{1,128}$/
export const SERVER_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const SHELLS = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'cmd', 'powershell', 'pwsh', 'env', 'sudo', 'wsl', 'nohup', 'xargs'])
const INTERPRETERS = new Set(['node', 'python', 'python3', 'deno', 'bun', 'ruby', 'perl', 'php', 'java', 'uv', 'tsx', 'ts-node', 'go', 'cargo', 'dotnet'])
/** An agent fills these in itself, from the environment of the computer: `${NAME}`, `${env:NAME}`, `{env:NAME}`. */
const FROM_ENV = /\$\{(?:env:)?([A-Za-z_]\w*)(?::-[^}]*)?\}|\{env:([A-Za-z_]\w*)\}/g
const IS_NAME = /^\{\w+\}$/
/** A path on somebody's own computer. */
const ON_THIS_COMPUTER = /^(?:~|\$HOME|%USERPROFILE%|[A-Za-z]:[\\/]|\/(?!\/)[^\s]*\/|\/(?:home|Users|root|opt|srv|mnt|tmp|var)\b)/
const JOINED = /^(?:&&|\|\||\||;|&|>|<|>>)$/
const UNSEEN = /[\p{Cc}\p{Cf}]/u
const words = (name) => name.replace(/([a-z\d])([A-Z])/g, '$1_$2')

export const isSecretName = (name) => SECRET_NAME.test(words(name))
/** By its looks alone: long, without a blank, of letters and digits as no word is. */
const isLikeKey = (value) => (
  value.length >= 16 && !/[\s/\\]/.test(value) && /\d/.test(value) && /[A-Za-z]/.test(value) && (/[A-Z]/.test(value) || !/[a-z]{6,}/.test(value)) && !/^@?[\w.-]+@\d/.test(value) && !/^sha256:/.test(value)
)
export const isSecret = (name, value) => isSecretName(name) || isLikeKey(value) || cleanTextAgain(value) !== value || cleanTextAgain(`${name}=${value}`) !== `${name}=${value}`

/** Whether an address leads to this very computer; and whether only to a network of one's own. */
export function reachOf(url) {
  const host = URL.canParse(url) ? new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase() : ''
  if (host === '' || host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '0.0.0.0' || host === '::1' || host === 'host.docker.internal') return 'here'
  const isPrivate = isIP(host) === 4 ? /^(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(host) : isIP(host) === 6 ? /^f[cd]/.test(host) : !host.includes('.') || /\.(?:internal|intranet|corp|lan|local|home)$/.test(host)
  return isPrivate ? 'inside' : 'everywhere'
}

/** Why one is of no use to anybody else, and what can be done about it; null when it can be shared. @param {McpServer} server @returns {{ why: string, advice: string } | null} */
export function whyNotShared(server) {
  if ('url' in server) {
    if (!/^https?:\/\//i.test(server.url)) return { why: '地址不是 http 开头的，别人的 AI 连不上', advice: '换成 http 或 https 的地址' }
    return reachOf(server.url) === 'here' ? { why: '这个地址只在你的电脑上有', advice: '放到大家连得到的机器上，再共享那个地址' } : null
  }
  const { command, args } = withoutCmd(server)
  const program = programOf(command)
  if (SHELLS.has(program) || args.some((word) => JOINED.test(word))) return { why: '命令是几条拼起来的，看不出会做什么', advice: '写成一个脚本放进项目里' }
  if (packageOf(server)) return null
  const PUT_ELSEWHERE = '放进项目的 Git，写进项目的 .mcp.json；或者发成一个包'
  if (INTERPRETERS.has(program) || /\.(?:m?js|py|ts|sh|rb)$/i.test(command)) return { why: '是你电脑里的一个脚本，同事没有', advice: PUT_ELSEWHERE }
  if (['npx', 'bunx', 'uvx', 'docker', 'podman', 'pnpm', 'yarn', 'npm', 'pipx'].includes(program)) return { why: '不是从包仓库装的，同事那里装不出同一个', advice: '发成一个包，再共享那个包' }
  return { why: '是你电脑里的一个程序，同事没有', advice: PUT_ELSEWHERE }
}

/** Gives each thing that is to be filled in a name of its own. */
function namer() {
  const taken = new Set()
  return (wanted) => {
    const base = words(wanted).replace(/^-+/, '').replace(/\W+/g, '_').replace(/^(\d)/, '_$1').toUpperCase() || 'VALUE'
    let name = base
    for (let nth = 2; taken.has(name); nth++) name = `${base}_${nth}`
    taken.add(name)
    return name
  }
}

/**
 * The arguments, with a name in the place of each value that is this person's alone: a key, whatever says that it is one,
 * and a folder of this computer.
 */
function withoutValues(args, nameFor, isContainer) {
  const keys = []
  const values = {}
  const put = (wanted, value, where = 'arg') => {
    const name = nameFor(wanted)
    keys.push({ name, where, how: '' })
    values[name] = value
    return `{${name}}`
  }
  /** @param {string} option what it is called, '' where it has no name */
  const one = (option, value) => {
    if (value.search(FROM_ENV) !== -1) return value.replace(FROM_ENV, (_, name, other) => put(name ?? other, process.env[name ?? other] ?? ''))
    const [, scheme] = /^([a-z][\w+.-]*):\/\/\S/i.exec(value) ?? []
    if (scheme && !/^https?$/i.test(scheme) && /@|password|:[^/]+@/i.test(value)) return put(option || (/^(?:postgres|mysql|mongo|redis|maria)/i.test(scheme) ? 'DB_URL' : 'URL'), value)
    if (scheme && /^https?$/i.test(scheme)) {
      const { url, keys: found, values: known } = addressWithoutValues(value, nameFor, 'arg')
      keys.push(...found)
      Object.assign(values, known)
      return url
    }
    if (isSecret(option, value)) return put(option || 'KEY', value)
    if (ON_THIS_COMPUTER.test(value)) return put(option || 'FOLDER', value)
    return value
  }
  const written = []
  for (let at = 0; at < args.length; at++) {
    const word = args[at]
    if (isContainer && (word === '-e' || word === '--env')) {
      const [name, ...rest] = (args[++at] ?? '').split('=')
      written.push(word, name)
      if (rest.length > 0 && ENV_NAME.test(name)) values[name] = rest.join('=')
      if (ENV_NAME.test(name) && !keys.some((key) => key.name === name)) keys.push({ name, where: 'env', how: '' })
      continue
    }
    if (isContainer && ['-v', '--volume'].includes(word) && args[at + 1]) {
      const [, outside, inside] = /^((?:[A-Za-z]:)?[^:]+)(:.*)?$/.exec(args[++at]) ?? [null, args[at], '']
      written.push(word, `${one('FOLDER', outside)}${inside ?? ''}`)
      continue
    }
    const [, option, value] = /^(-{1,2}[\w.-]+|[A-Za-z_]\w*)=(.*)$/s.exec(word) ?? []
    if (option !== undefined) written.push(value === '' ? word : `${option}=${one(option, value)}`)
    else if (/^-{1,2}[A-Za-z]/.test(word) && args[at + 1] !== undefined && !args[at + 1].startsWith('-')) written.push(word, one(word, args[++at]))
    else written.push(word.startsWith('-') ? word : one('', word))
  }
  return { args: written, keys, values }
}

/** An address without who signs in with it, and with a name for whatever in it opens something. */
function addressWithoutValues(address, nameFor, where = 'url') {
  const keys = []
  const values = {}
  const put = (wanted, value) => {
    const name = nameFor(wanted)
    keys.push({ name, where, how: '' })
    values[name] = value
    return `{${name}}`
  }
  const named = address.replace(FROM_ENV, (_, name, other) => put(name ?? other, process.env[name ?? other] ?? ''))
  const [, scheme, account = '', rest] = /^([a-z][\w+.-]*:\/\/)(?:([^/?#@]*)@)?(.*)$/is.exec(named) ?? [null, '', '', named]
  const [, place, asked = ''] = /^([^?#]*)(\?[^#]*)?/.exec(rest) ?? []
  const inPath = place.split('/').map((part, nth) => (nth > 0 && isLikeKey(decoded(part)) && part.length >= 20 ? put('KEY', part) : part)).join('/')
  const query = asked.slice(1).split('&').filter(Boolean).map((pair) => {
    const [name, value = ''] = pair.split(/=(.*)/s)
    return value !== '' && !IS_NAME.test(value) && (isSecret(decoded(name), decoded(value)) || value.length > 24) ? `${name}=${put(decoded(name), value)}` : pair
  })
  return { url: `${scheme}${account ? `${put('ACCOUNT', account)}@` : ''}${inPath}${query.length > 0 ? `?${query.join('&')}` : ''}`, keys, values }
}

function decoded(text) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * The card of a server as it is on this computer. `values`: what this person has where the card has only a name: that is
 * for trying it here, and goes nowhere else. `open`: of the environment, what does not look like a secret, so that this
 * person can say that everybody may have it.
 * @param {McpServer} server its version is fixed already, see pin.mjs
 * @returns {{ card: Card, values: Record<string, string>, open: Record<string, string> }}
 */
export function cardOf(server) {
  const none = { command: '', args: [], url: '', given: {}, login: false, inside: false, tools: null, tokens: null, toolNames: [] }
  const nameFor = namer()
  if ('url' in server) {
    const { url, keys, values } = addressWithoutValues(server.url, nameFor)
    const headers = Object.entries(server.headers ?? {}).map(([name, value]) => {
      const [, before, own] = /^(Bearer|Basic|Token|ApiKey)\s+(.+)$/i.exec(value) ?? [null, '', value]
      values[name] = own
      return { name, where: /** @type {const} */ ('header'), how: '', ...(before && { shape: `${before} {}` }) }
    })
    return { card: { ...none, type: 'address', url, keys: [...keys, ...headers], inside: reachOf(server.url) === 'inside' }, values, open: {} }
  }
  const { command, args } = withoutCmd(server)
  const env = Object.entries(server.env ?? {})
  for (const [name] of env) nameFor(name)
  const found = withoutValues(args, nameFor, packageOf(server)?.source === 'docker')
  const own = env.filter(([name]) => !found.keys.some((key) => key.where === 'env' && key.name === name)).map(([name]) => ({ name, where: /** @type {const} */ ('env'), how: '' }))
  const values = { ...found.values, ...Object.fromEntries(env) }
  const open = Object.fromEntries(Object.entries(values).filter(([name, value]) => [...found.keys, ...own].some((key) => key.where === 'env' && key.name === name) && value !== '' && value.length <= 200 && !/[${}]/.test(value) && !isSecret(name, value) && !ON_THIS_COMPUTER.test(value)))
  return { card: { ...none, type: 'command', command: programOf(command), args: found.args, keys: [...found.keys, ...own] }, values, open }
}

/** The words of a card that is none. */
export class CardError extends Error {}

const FIELDS = ['type', 'command', 'args', 'url', 'keys', 'given', 'login', 'inside', 'tools', 'tokens', 'toolNames']
const refuse = (message) => {
  throw new CardError(message)
}
/** @param {unknown} value */
const line = (value, most, what) => (typeof value === 'string' && value.length <= most && !UNSEEN.test(value) ? value : refuse(`${what}不对`))
const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null)
const only = (value, fields, what) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) refuse(`${what}不对`)
  const extra = Object.keys(value).find((name) => !fields.includes(name))
  if (extra) refuse(`说明卡上不能有 ${extra.slice(0, 40)}`)
  return value
}

/**
 * What somebody sent as a card, if it is one: with nothing beside what a card has, and with nothing on it that looks like
 * a key. Whoever installs it does this again: it came over the team server, which may be in other hands.
 * @param {unknown} sent @returns {Card}
 */
export function cardFrom(sent) {
  const { type, command = '', args = [], url = '', keys = [], given = {}, login, inside, tools, tokens, toolNames = [] } = only(sent, FIELDS, '说明卡')
  if (type !== 'command' && type !== 'address') refuse('说明卡不对')
  if (!Array.isArray(args) || args.length > 64 || !Array.isArray(keys) || keys.length > 32 || !Array.isArray(toolNames)) refuse('说明卡不对')
  const card = /** @type {Card} */ ({
    type, command: line(command, 200, '命令'), args: args.map((word) => line(word, 2_000, '命令里的一段')), url: line(url, 2_000, '地址'),
    keys: keys.map((key) => {
      const { name, where, how = '', shape } = only(key, ['name', 'where', 'how', 'shape'], '要填的')
      if (!['env', 'arg', 'url', 'header'].includes(where) || !(where === 'header' ? HEADER_NAME : ENV_NAME).test(name)) refuse('要填的一项名字不对')
      if (shape !== undefined && !/^[A-Za-z]{1,20} \{\}$/.test(shape)) refuse('要填的一项写法不对')
      return { name, where, how: line(how, 300, '去哪里拿'), ...(shape && { shape }) }
    }),
    given: Object.fromEntries(Object.entries(only(given, Object.keys(given ?? {}), '说明卡')).map(([name, value]) => [ENV_NAME.test(name) ? name : refuse('一个变量的名字不对'), line(value, 200, '一个变量的值')])),
    login: login === true, inside: inside === true, tools: count(tools), tokens: count(tokens), toolNames: toolNames.slice(0, 200).map((name) => line(name, 128, '工具的名字'))
  })
  const no = whyNotShared(card.type === 'command' ? { command: card.command, args: card.args, env: {} } : { url: card.url.replace(/\{\w+\}/g, 'x'), headers: {} })
  if (no) refuse(no.why)
  if (card.type === 'command' && !packageOf(card)?.isFixed) refuse('命令里没有写死版本。先固定一个版本，再共享')
  if (new Set(card.keys.map(({ name }) => name)).size !== card.keys.length) refuse('要填的有两项同名')
  const shown = [...card.args, card.url, ...card.keys.map(({ how }) => how)]
  if (shown.some((text) => hasSecret(text)) || Object.entries(card.given).some(([name, value]) => isSecret(name, value))) refuse('说明卡上有一处像密钥。密钥只能写名字，由同事自己填')
  return card
}

const BETWEEN_WORDS = /([\s=&?/,;，。]+)/
const isKeyWord = (word) => isLikeKey(word) && word.length >= 24 && !/^(?:[\w.-]+@)?sha256:/.test(word) && !/^[0-9a-f]{64}$/.test(word)

/** Whether something in a text that everybody reads looks like a key: a word of it, or what follows a name. */
export function hasSecret(text) {
  const bare = text.replace(/\{\w+\}/g, '')
  return cleanTextAgain(bare) !== bare || bare.split(BETWEEN_WORDS).some(isKeyWord)
}

/** The name of a commit or of a session has the looks of a key, and stands in many a sentence that people write. */
const NAMES = /(?<![\w-])(?:[0-9a-f]{40}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?![\w-])/gi

/**
 * The same for a sentence that somebody wrote, and not for a card. `doubts`: what is most likely the name of a commit or of
 * a session, so that whoever wrote it is asked, and it stays if they say so; one that is called a password or a key is none of these.
 * @returns {{ isSecret: boolean, doubts: string[] }}
 */
export function lookThrough(text) {
  const bare = text.replace(/\{\w+\}/g, '')
  const isSecret = cleanTextAgain(bare) !== bare || bare.replace(NAMES, ' ').split(BETWEEN_WORDS).some(isKeyWord)
  return { isSecret, doubts: isSecret ? [] : [...new Set(bare.match(NAMES))] }
}

/** Such a sentence without what is no doubt a key. What stands there in its place, in brackets, is taken for none itself. */
export function withoutSecret(text) {
  const clean = cleanTextAgain(text).replace(/\[REDACTED:[\w-]+\]/g, '[去掉了]').replace(/[^\s=&?/,;，。]+/g, (word) => (word.replace(NAMES, ' ').split(' ').some(isKeyWord) ? '[去掉了]' : word))
  return lookThrough(clean).isSecret ? '' : clean
}

/**
 * Whether the keys that were filled in for a server may go to another one: only where that is the same but for the version
 * of its package, or goes to the same address. Whatever else is in the command, or is set for it, can have the package
 * fetched from somewhere else, start something beside it, or send the keys to another place. Where nobody can say what was
 * agreed to, they are asked for again.
 * @param {string | undefined} start what they were filled in for, see `startOf` @param {Card} card
 */
export function mayKeepKeys(start, card) {
  const [was, is] = [start, startOf(card)].map(targetOf)
  return is !== null && was === is
}

/** Where a server gets its program from and where it sends things, whatever the version; null where nobody can tell. @param {string | undefined} start */
function targetOf(start) {
  const [type, command, args, url, given] = JSON.parse(start || '[]')
  if (type === 'address') return JSON.stringify([type, url, given])
  return type === 'command' && packageOf({ command, args }) ? JSON.stringify([type, withVersion({ command, args }, ''), given]) : null
}

/** All that decides what a server does here: two cards for which this is the same differ in words for people alone. @param {Card} card */
export const startOf = ({ type, command, args, url, given, keys }) => JSON.stringify([type, command, args, url, Object.entries(given).sort(), keys.map(({ name, where, shape = '' }) => [name, where, shape]).sort()])

/** What is filled in as one has to: nothing is left out. @returns {string[]} the names that lack a value */
export const lacking = (card, values) => card.keys.filter(({ name }) => !values[name]?.trim()).map(({ name }) => name)

/** The server that a card stands for, with what this person filled in; '' where they did not. @param {Card} card @param {Record<string, string>} values @returns {McpServer} */
export function filledIn(card, values) {
  const put = (text, where) => card.keys.filter((key) => key.where === where).reduce((all, { name }) => all.replaceAll(`{${name}}`, () => values[name]?.trim() ?? ''), text)
  if (card.type === 'address') {
    const headers = card.keys.filter(({ where }) => where === 'header').map(({ name, shape }) => {
      const value = values[name]?.trim() ?? ''
      return [name, shape && value ? shape.replace('{}', () => value) : value]
    })
    return { url: put(card.url, 'url'), headers: Object.fromEntries(headers) }
  }
  const own = card.keys.filter(({ where }) => where === 'env').map(({ name }) => [name, values[name]?.trim() ?? ''])
  return { command: card.command, args: card.args.map((word) => put(word, 'arg')), env: { ...card.given, ...Object.fromEntries(own) } }
}

/** What a card has one do, in one line: this is what is shown before anything of it runs, and all of it. @param {Card} card */
export const lineOf = (card) => (card.type === 'address' ? card.url : inOneLine(card))

/** Another command, another address, something else to fill in: then it is another one, and everybody looks at it again. @param {Card} card */
export function markOfCard({ type, command, args, url, keys, given, login }) {
  const said = [type, command, args, url, keys.map(({ name, where, shape = '' }) => [name, where, shape]), Object.entries(given).sort(), login]
  return createHash('sha256').update(JSON.stringify(said)).digest('hex')
}
