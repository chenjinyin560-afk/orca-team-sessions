/**
 * What a report of something that went wrong may say. It goes to the team's own server for whoever looks into it there, and
 * they are to read which step failed and why, and nothing of what somebody works on: no words of a session, no path, no name
 * of a project or a branch, no address, no password. Each of those becomes a word in 〈…〉 that says what stood there.
 *
 * Whoever reports uses this before anything is sent, and the server uses it once more on all that comes in: what was done
 * already stays as it is. Where it cannot be told what something is, it goes: a reason that is lost is asked for again, a
 * name that got out is not taken back. So whoever writes a line for a report puts the reason first, and what it is about last.
 */
import { createHash } from 'node:crypto'
import { cleanTextAgain } from './clean.mjs'

/** How much there can be of a report, for both sides. Longer texts are cut, and what is more than that is not taken. */
export const REPORT = {
  /** In one request. */
  entries: 100, bytes: 256 * 1024,
  /** Of each entry, in characters. `what` is one step of the trail, `about` each thing that is said of the computer. */
  text: 1_000, stack: 6_000, trail: 50, what: 200, about: 60, tools: 20
}
/** So much of a text is looked at. Of one that was longer, the end is not to be trusted: half a key is not known as one. */
const LOOKED_AT = 8_000
const NOT_TRUSTED = 200
/** A line of signs, as people draw them between two things: it says nothing, and to look for a password behind each colon takes long. */
const LINE = /([^\p{L}\p{N}])\1{20,}/gu

const CODE = /^[a-z][a-z0-9-]{0,29}\.[a-z][a-z0-9-]{0,29}$/
/** Whether this is a name for a kind of failure: two short words, as `panel.draw`. */
export const codeOk = (code) => typeof code === 'string' && CODE.test(code)

/** The same session has the same one each time, and nobody finds it by that who does not have its id. */
export const idForReport = (id) => `#${createHash('sha256').update(String(id).toLowerCase()).digest('hex').slice(0, 8)}`

const [SOMETHING, PATH, NAME, ADDRESS, EMAIL, NUMBER, TEAM] = ['〈…〉', '〈路径〉', '〈名字〉', '〈地址〉', '〈邮箱〉', '〈号〉', '〈团队服务器〉']
const LABELS = new Set([SOMETHING, PATH, NAME, ADDRESS, EMAIL, NUMBER, TEAM])

/** Stands for a known name while the rest is looked for, so that `<name>@example.com` is still an address. Nobody writes it. */
const HIDDEN = '\uE000'
const WORD = `A-Za-z0-9_${HIDDEN}`
/** What ends a word, besides blanks: signs that stand around paths and names, not in them. */
const AROUND = String.raw`"'\x60“”「」『』《》【】〈〉()（）\[\]{}<>|=,，。；;：:、！!？?*…`
/** Nothing but the beginning of a word: no letter before it, no slash. */
const BEGINS = String.raw`(?<![^\s${AROUND}])`
/** Names that say nothing of anybody, and without which nobody understands what went wrong. */
const NO_NAMES = new Set(['main', 'master', 'orca', 'claude', 'codex', 'gemini', 'node', 'team', 'test', 'api', 'src', 'host', 'server', 'panel', 'worker', 'program', 'local', 'ssh', 'wsl', 'error'])

/** Reasons that stand in what is taken out, and say nothing else. */
const REASON = /\b(?:E(?:NOENT|ACCES|PERM|EXIST|NOTDIR|ISDIR|NOTEMPTY|BUSY|MFILE|NFILE|NOSPC|ROFS|XDEV|LOOP|NAMETOOLONG|INVAL|IO|PIPE|CONNREFUSED|CONNRESET|CONNABORTED|TIMEDOUT|HOSTUNREACH|NETUNREACH|NOTFOUND|ADDRINUSE|AI_AGAIN|NOTCONN|SRCH|CHILD|NOEXEC|NOMEM|BADF)|ERR_[A-Z]+(?:_[A-Z]+){0,8})\b/
const withReason = (label, gone) => {
  const reason = REASON.exec(gone)?.[0]
  return reason ? `${label}（${reason}）` : label
}

/** Hosts that anybody may know. Every other one can have the name of a company in it. */
const KNOWN_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]', 'github.com', 'api.github.com', 'raw.githubusercontent.com', 'registry.npmjs.org', 'project.feishu.cn', 'open.feishu.cn', 'feishu.cn', 'api.anthropic.com', 'api.openai.com', 'claude.ai', 'chatgpt.com'])
const HERE = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]'])
/** What the last part of a host is. Of the second kind are also words in code, as in `electron.app`. */
const ENDS_HOST = new Set('com cn net org edu gov internal corp lan intranet example invalid hk tw jp kr sg uk eu de fr ru'.split(' '))
const MAY_END_HOST = new Set('app me info test local io ai co home dev site online tech top cloud xyz us biz'.split(' '))

const ROOTS = 'home|Users|mnt|root|tmp|var|etc|opt|srv|data|usr|private|Volumes|workspaces?|app|proc|dev|run|media|Applications|Library|System|nix|snap|bin|sbin|lib(?:64)?|boot|sys'
/** A path ends where nobody can tell: a folder can have blanks, colons and brackets in its name. So all of the line goes. */
const PATHS = new RegExp([
  String.raw`\bfile:(?=[/\\])`,
  String.raw`(?<![A-Za-z0-9])[A-Za-z]:[\\/]`,
  String.raw`\\\\[^\s\\]`,
  String.raw`(?<![${WORD}~])~[^\s/\\~]{0,40}[/\\]`,
  String.raw`\$\{?(?:env:)?\w{1,40}\}?[/\\]`, String.raw`%\w{1,40}%[/\\]`,
  String.raw`(?<![${WORD}.~-])\/(?:${ROOTS})(?=\/)`,
  String.raw`(?<!〉)${BEGINS}\/{1,2}(?!api\/)[^\s/${AROUND}]+\/(?=[^\s])`,
  String.raw`${BEGINS}\/(?!connect\.mjs|host-files\.json)[^\s/${AROUND}]+\.\w{1,8}(?!\w)`,
  // Claude Code calls the folder with the sessions of a project after the way to it.
  String.raw`(?<![${WORD}\p{L}-])(?:-(?:${ROOTS})|[A-Za-z]-)-(?=[${WORD}\p{L}])`
].map((begins) => `(?:${begins})[^\\n]*`).join('|'), 'gu')
/** Not all with a slash in it is a path or a branch: `1/3`, `是/否`, `application/json`, `claude/2.1.3`, and what is asked of a server on this computer. */
const NO_PATH = /^(?:\d+(?:\/\d+)+|\p{Script=Han}(?:\/\p{Script=Han})+|(?:text|application|image|audio|video|multipart|font)\/[a-z0-9.+-]+|HTTP\/\d(?:\.\d)?|(?:claude|claude-code|codex|gemini|opencode|meegle|orca|node|chrome|electron)\/\d+(?:\.\d+)+|(?:\d{1,5}|localhost|127\.0\.0\.1)\/api(?:\/[\w.#-]+)*\/?|SSH\/WSL|TCP\/IP|and\/or|N\/A|I\/O)$/iu
const WITH_SLASH = new RegExp(String.raw`${BEGINS}[^\s/\\${AROUND}]+(?:[/\\]+[^\s/\\${AROUND}]+)+[/\\]*`, 'gu')
/** Files that people write, by their names alone. Those of programs have no such name: `main.mjs`. */
const DOCUMENT = new RegExp(String.raw`${BEGINS}(?!(?:README|CLAUDE|AGENTS|GEMINI|SKILL)\.md)[^\s/\\${AROUND}]+\.(?:md|txt|docx?|xlsx?|pptx?|pdf|csv|png|jpe?g|gif|webp|mp4|zip|pem|key|env)(?![\w.])`, 'giu')

const URLS = new RegExp(String.raw`(?<![A-Za-z0-9])(?!file:)[A-Za-z][A-Za-z0-9+.-]{1,20}:\/\/[^\s"'\x60<>“”「」，。；、（）〈〉]*`, 'g')
const HOSTS = new RegExp(String.raw`(?<![${WORD}.@/\\-])[${WORD}-]{1,63}(?:\.[${WORD}-]{1,63})+(?::\d{1,5})?(?:[/?#][^\s"'\x60<>“”「」，。；、（）()〈〉]*)?`, 'g')
const IPV6 = /(?<![\w:.])\[?[0-9a-f:]{3,39}\]?(?::\d{1,5})?(?![\w:])/gi
const EMAILS = new RegExp(String.raw`[${WORD}.+-]{1,64}@(?!\d+\.|latest\b)[${WORD}][${WORD}.-]{0,200}`, 'g')
/** Ids of sessions and what is said in them, as the agents write them. */
const IDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?<![A-Za-z0-9])(?:ses|sess|session|msg|toolu|req|run|call|prt)_(?=[A-Za-z0-9]{0,60}\d)[A-Za-z0-9]{8,64}/gi
const LONG = /(?<![\w#-])(?=[\w-]{0,200}\d)(?=[\w-]{0,200}[A-Za-z])[\w-]{16,}/g
/** Not as a hash: a number can be found by trying all of them. */
const NUMBERS = /(?<!\d)(?:\+?86[ -]?)?1[3-9]\d[ -]\d{4}[ -]\d{4}(?!\d)|\+\d{1,3}[ -]?\d[\d -]{5,14}\d|(?<!\d)0\d{2,3}-\d{7,8}(?!\d)|(?<![#\d])(?<!0x)\d{8,}/g
const QUERY = new RegExp(String.raw`(?<=[\w/〉])\?(?![…\s])[^\s]+`, 'g')

/**
 * @param {unknown} text in a sentence or two
 * @param {{ names?: string[], server?: string, most?: number }} [known] `names`: what this computer knows of names that must
 *   not get out, of the account, the computer, workspaces, projects, branches and colleagues; the same list each time, as long
 *   as nothing changed. `server`: the address of the team's own server. `most`: how long it may be afterwards
 */
export function wordsForReport(text, { names = [], server = '', most = REPORT.text } = {}) {
  const whole = String(text ?? '').replace(new RegExp(`${HIDDEN}|[\\x00-\\x08\\x0b-\\x1f\\x7f-\\x9f]`, 'g'), '').replace(LINE, (_, sign) => sign.repeat(20))
  const isCut = whole.length > LOOKED_AT
  const clean = withoutPlaces(withoutQuoted(withoutNames(cleanTextAgain(whole.slice(0, LOOKED_AT)), names)), hostOf(server)).trim()
  return cutTo(isCut ? clean.slice(0, -NOT_TRUSTED) : clean, most)
}

/**
 * Of what `error.stack` says, only which functions of which files: what the error said is for `wordsForReport`. Of a file of
 * the plugin it says where that is in the plugin, of any other only what it is called.
 */
export function stackForReport(stack) {
  const calls = String(stack ?? '').slice(0, 4 * REPORT.stack).split('\n').flatMap((line) => callIn(line) ?? [])
  let kept = ''
  for (const call of calls) {
    if (kept.length + call.length + 1 > REPORT.stack) break
    kept += `${kept && '\n'}${call}`
  }
  return kept
}

function callIn(line) {
  const call = /^\s*at (.{1,1000})$/.exec(line)?.[1].trim()
  if (!call) return null
  const [, name, place] = /^([^(]{1,200}) \((.*)\)$/.exec(call) ?? [null, '', call]
  const where = placeIn(place)
  return `at ${name ? `${/^[\w$.#<>[\] ]{1,120}$/.test(name) ? name : SOMETHING} (${where})` : where}`
}

function placeIn(place) {
  if (/^(?:<anonymous>|native|index \d+|node:[\w/]+(?::\d+){0,2})$/.test(place)) return place
  const [, file, at] = /^(.*?)((?::\d+){0,2})$/.exec(place)
  const way = file.replace(/[?#].*$/, '').replaceAll('\\', '/')
  const ours = /^(?:.*\/)?((?:src|host|server)\/[\w./-]+\.[cm]?[jt]sx?)$/.exec(way)?.[1]
  return `${ours ?? /(?:^|\/)([\w.-]+\.[cm]?[jt]sx?)$/.exec(way)?.[1] ?? SOMETHING}${at}`
}

/** Not through the middle of what the eye takes for one letter's half, nor of a word in 〈…〉. */
function cutTo(text, most) {
  if (text.length <= most) return text
  const kept = text.slice(0, most)
  const open = kept.lastIndexOf('〈')
  return (open > kept.lastIndexOf('〉') ? kept.slice(0, open) : kept).replace(/[\uD800-\uDBFF]$/, '')
}

/** For the names of a computer, which are the same with every line that it reports. */
const rulesFor = new WeakMap()

function withoutNames(text, names) {
  if (names.length === 0) return text
  if (!rulesFor.has(names)) rulesFor.set(names, ruleFor(names))
  const rule = rulesFor.get(names)
  return rule ? text.replace(rule, HIDDEN) : text
}

/** The longest first: `登录重构` before `登录`. A name in letters is one only as a whole word. */
function ruleFor(names) {
  const known = [...new Set(names.map((name) => String(name ?? '').trim()))]
    .filter((name) => name.length >= (/^[\x20-\x7e]*$/.test(name) ? 3 : 2) && !NO_NAMES.has(name.toLowerCase()))
    .sort((one, other) => other.length - one.length)
  if (known.length === 0) return null
  const each = known.map((name) => `${/^\w/.test(name) ? '(?<![A-Za-z0-9])' : ''}${name.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}${/\w$/.test(name) ? '(?![A-Za-z0-9])' : ''}`)
  return new RegExp(`(?<!〈)(?:${each.join('|')})(?!〉)`, 'giu')
}

const PAIRS = { '“': '”', '「': '」', '『': '』', '《': '》', '【': '】' }
const OPENED_BY = Object.fromEntries(Object.entries(PAIRS).map(([open, close]) => [close, open]))
/** What V8 says of code, not of what somebody wrote: `Cannot read properties of undefined (reading 'map')`. */
const OF_CODE = /\((?:reading|setting) $/
const BUILT_IN = new Set([Array, String, Map, Set, Object, Promise, Function, RegExp, Date, Number].flatMap((one) => Object.getOwnPropertyNames(one.prototype)))

/** Whatever stands in quotes, and the quotes. Of one that nothing closes, the rest of its line. */
function withoutQuoted(text) {
  const spans = [...inPairs(text), ...inStraight(text, '"'), ...inStraight(text, '`'), ...inSingle(text)].sort(([one], [other]) => one - other)
  let [clean, at] = ['', 0]
  for (const [from, to, isOpen] of spans) {
    if (to <= at) continue
    if (from >= at) clean += `${text.slice(at, from)}${isOpen ? withReason(SOMETHING, text.slice(from, to)) : SOMETHING}`
    at = to
  }
  return `${clean}${text.slice(at)}`.replace(/〈[^〈〉\n]*〉/g, (label) => (LABELS.has(label) ? label : SOMETHING))
}

const endOfLine = (text, from) => {
  const end = text.indexOf('\n', from)
  return end === -1 ? text.length : end
}

/** Chinese quotes have a beginning and an end of their own, and can stand in each other. */
function* inPairs(text) {
  const open = []
  const waiting = {}
  for (const { 0: sign, index } of text.matchAll(/[“”「」『』《》【】]/g)) {
    if (sign in PAIRS) {
      open.push({ sign, index })
      waiting[sign] = (waiting[sign] ?? 0) + 1
    } else if (waiting[OPENED_BY[sign]] > 0) {
      let last
      do {
        last = open.pop()
        waiting[last.sign]--
      } while (last.sign !== OPENED_BY[sign])
      yield [last.index, index + 1, false]
    }
  }
  for (const { index } of open) yield [index, endOfLine(text, index), true]
}

/**
 * Quotes that look the same at both ends. One with a backslash before it does not end those that have none, as in JSON. Where one is
 * left open at the end of its line, it is closed in the next line that has one too many as well.
 */
function* inStraight(text, sign) {
  if (!text.includes(sign)) return
  let start = 0
  const lines = text.split('\n').map((line) => {
    const from = start
    start += line.length + 1
    return { from, to: from + line.length, quotes: quotesIn(line, sign) }
  })
  const isOdd = lines.map(({ quotes }) => pairsIn(quotes).open !== null)
  let left = isOdd.filter(Boolean).length
  let begun = null
  for (const [at, { from, to, quotes }] of lines.entries()) {
    if (isOdd[at]) left--
    if (begun !== null && !isOdd[at]) continue
    if (begun !== null) yield [begun, from + quotes[0].index + 1, false]
    const { pairs, open } = pairsIn(begun === null ? quotes : quotes.slice(1))
    begun = null
    for (const [one, other] of pairs) yield [from + one, from + other + 1, false]
    if (open === null) continue
    if (left > 0) begun = from + open
    else yield [from + open, to, true]
  }
}

function quotesIn(line, sign) {
  const quotes = []
  let slashes = 0
  for (let index = 0; index < line.length; index++) {
    if (line[index] === '\\') slashes++
    else {
      if (line[index] === sign) quotes.push({ index, slashes })
      slashes = 0
    }
  }
  return quotes
}

function pairsIn(quotes) {
  const pairs = []
  let open = null
  for (const quote of quotes) {
    if (open === null) open = quote
    else if (quote.slashes <= open.slashes) {
      pairs.push([open.index, quote.index])
      open = null
    }
  }
  return { pairs, open: open?.index ?? null }
}

/** One in the middle of a word is none, as in `can't`. */
function* inSingle(text) {
  let at = 0
  for (const { 0: opening, index } of text.matchAll(/(?<![\w'])'+(?=[^\s'])/g)) {
    if (index < at) continue
    const inside = index + opening.length
    const line = text.slice(inside, endOfLine(text, index))
    const closing = /(?<!\\)'+(?!\w)/.exec(line)
    at = inside + (closing ? closing.index + closing[0].length : line.length)
    if (closing && OF_CODE.test(text.slice(Math.max(0, index - 10), index)) && BUILT_IN.has(line.slice(0, closing.index))) continue
    yield [index, at, !closing]
  }
}

/** Addresses, paths, names of files, and ids. What was found stands in 〈…〉, where nothing of it is found again. */
function withoutPlaces(text, team) {
  return text
    .replace(URLS, (url) => address(url, team))
    .replace(HOSTS, (host) => (isHost(host, team) ? address(host, team) : host))
    .replace(IPV6, (said) => (!/^\[?::1?\]?(?::\d+)?$/.test(said) && /::|(?::.*){4}/.test(said) ? ADDRESS : said))
    .replace(EMAILS, (email) => (email.split('@')[1].includes('.') ? EMAIL : ADDRESS))
    .replace(IDS, idForReport)
    .replace(new RegExp(String.raw`(?<![${WORD}.~/\\-])\/api\/[^\s"'\x60，。；、（）()：]*`, 'g'), route)
    .replace(PATHS, (path) => withReason(PATH, path))
    .replace(WITH_SLASH, (name) => (NO_PATH.test(name) ? name : NAME))
    .replace(DOCUMENT, NAME)
    .replace(QUERY, '?…')
    .replace(LONG, SOMETHING)
    .replace(NUMBERS, NUMBER)
    .replace(new RegExp(`(?:${HIDDEN}|${NAME})+`, 'g'), NAME)
}

const partsOf = (address) => /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^/?#]*@)?(\[[^\]]*\]|[^/?#:]*)(:\d+)?(.*)$/is.exec(address)
const hostOf = (server) => {
  const [, host = '', port = ''] = partsOf(String(server)) ?? []
  return host && { host: host.toLowerCase(), port }
}

function isHost(said, team) {
  const [, host, port] = partsOf(said)
  const parts = host.toLowerCase().split('.')
  if (team && host.toLowerCase() === team.host) return true
  if (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) < 256)) return true
  return ENDS_HOST.has(parts.at(-1)) || (MAY_END_HOST.has(parts.at(-1)) && (parts.length > 2 || Boolean(port)))
}

/** Of an address: whether it is the team's own server, or one that anybody may know. */
function address(said, team) {
  const [, end] = /([).,;:!\]]*)$/.exec(said)
  const whole = said.slice(0, said.length - end.length)
  const [, host, port = '', rest] = partsOf(whole)
  const name = host.toLowerCase()
  const isTeam = Boolean(team) && name === team.host && (!port || !team.port || port === team.port)
  if (!isTeam && !KNOWN_HOSTS.has(name)) return `${ADDRESS}${end}`
  const isRoute = rest.startsWith('/api/') && (isTeam || HERE.has(name))
  return `${isTeam ? TEAM : `${name}${port}`}${isRoute ? route(rest) : rest.length > 1 ? '/…' : ''}${end}`
}

/** What was asked of the team server. In one of its routes stand ids and words of ours. */
function route(said) {
  const [, end] = /([:.,;]*)$/.exec(said)
  const [way, ...asked] = said.split('?')
  const parts = way.split('/').map((part) => (/^(?:[\w.:-]*|#[0-9a-f]{8}:?)$/.test(part) || LABELS.has(part) ? part : NAME))
  return `${parts.join('/').replace(IDS, idForReport)}${asked.length > 0 ? `?…${end}` : ''}`
}
