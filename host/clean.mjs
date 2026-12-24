/**
 * Makes conversation items safe and portable before they leave this computer: secrets and account
 * identifiers are removed, and local folders become placeholders.
 */
import { homedir } from 'node:os'
import path from 'node:path'
import { isClaude, sourceOf } from './agents.mjs'
import { MAX_TITLE, shorten, shortenResult } from './cut.mjs'
import { EnvFiles } from './env-files.mjs'
import { countMarkers, isAllKnown, isSameForm, leftOut } from './left-out.mjs'
import { envRedactionPatterns, selectSecrets } from './vendor/claude-handoff/envSecrets.js'
import { CLAUDE_STORE_KEY_PLACEHOLDER, CLAUDE_STORE_PLACEHOLDER, deepRewrite, HOME_PLACEHOLDER, localToPortable, portableToLocal, PROJECT_ROOT_PLACEHOLDER } from './vendor/claude-handoff/paths.js'
import { redactText } from './vendor/claude-handoff/redactor.js'
import { extractAccountIdentity, identityRedactionPatterns } from './vendor/claude-handoff/sanitizeRecord.js'

/**
 * Raise this when what is removed changes: every computer then replaces what it brought to the server before.
 * 2: passwords of every project that a session has been in, not only of the first one.
 * 3: private keys without their last line and those of PGP; passwords in commands that go on in the next line;
 *    arguments of tools that are named like request headers, and passwords that are numbers; passwords said
 *    without a colon, after `sshpass -p` and `docker login -p`; keys of Amazon for some hours, OpenRouter and Stripe;
 *    folders right before Chinese punctuation, and the account's address where it was said before the file told it.
 * 4: all of a password in quotes, also with blanks or a quote in it, and in quotes that stand in a text in quotes; and
 *    the keys that Claude, Codex and every other agent keep in files of their own, wherever those are.
 */
export const CLEANING = 4

/** What people here paste that the borrowed rules do not know. A `$NAME` or `{…}` is a reference, not a value. */
const REFERENCE = String.raw`[$({<\[]`
/** Without quotes, a value ends at a blank, at a quote, or where a Chinese sentence goes on. */
const WORD = String.raw`[^\s"'，。；、）]`
/** Letters, digits and signs, without blanks and without anything Chinese. */
const PLAIN = String.raw`[\x21-\x7e]`
/** What a value can stand in, and what closes it then. */
const QUOTES = [['"', '"'], ["'", "'"], ['“', '”'], ['「', '」']]
const OPENING = `[${QUOTES.map(([open]) => open).join('')}]`
/**
 * After a quote that opens no value, but closes the quotes around the command before it: `'mysql -u root -p' 再跑 'ls'`.
 * That is only certain where those quotes open like any others, not right after a word, and where nothing that could be
 * a password would stay readable: a blank or Chinese punctuation comes next, and then, up to the next such quote, which
 * is no part of a value, never three letters, digits or signs in a row.
 */
const closes = (quote) => `(?<=(?<!(?![(\\[{=:,])${PLAIN})${quote}[^${quote}\\n]{1,200}${quote})(?=[ \\t，。；、：！？）](?:(?!${PLAIN}{3})[^${quote}\\n])*(?:(?<!${PLAIN})${quote}(?!["'\\\\])|\\n|$))`
/**
 * What stands in quotes, up to the one that closes them in the same line. A quote can be part of it: with a backslash
 * before it, or as shells and SQL have it, which end the quotes and open them again at once, with nothing or only that
 * quote between them: `'it\'s'`, `'it'\''s'`, `'it''s'`. Where nothing closes them when it is read like that, a
 * backslash was only a backslash, as in `'C:\'`. There must be only one way to read a text, and what is read from one
 * opening quote ends at the next one, also where they look different, and what can stand between two quotes has an end:
 * or a long line of them takes for ever.
 */
function between([open, close], least = 1) {
  const upToNext = `[^${open}${close}\\n]{${least},}(?=${close})`
  const other = { '"': "'", "'": '"' }[open]
  if (!other) return upToNext
  const openedAgain = `${close}(?:\\\\.|${other}[^${other}\\n]*${other}){0,20}${open}`
  return `(?!${closes(open)})(?:(?:\\\\.|[^${close}\\\\\\n]|${openedAgain}){${least},}(?=${close})|${upToNext})`
}
/**
 * A piece of what stands in quotes that have backslashes before them, as many as `slashes`, because all of it is itself
 * in a text in quotes: a `quote` that has more of them is part of it. There is only one way to read a run of backslashes.
 */
const IN_ESCAPED = String.raw`(?:(?!\k<quote>)[^\\\n]|\\+(?!\\|\k<quote>)|\k<slashes>\\+\k<quote>)`
/** What follows a quote that closes, and no value begins with: `{\"run\":\"mysql -u root -p\"},\n{\"run\":…`. */
const GOES_ON = String.raw`(?:\s|\\{1,3}[nrt]|[,;:)}\]]+(?:[\s\\"'{\[]|$))`
/**
 * How a value stands in quotes inside a text in quotes: with backslashes, `bash -c "mysql -p\"…\""`, as in JSON. In
 * single quotes a shell has none. There, the outer ones end, and open again: `bash -c 'mysql -p'\''…'\'''`. `open` gives
 * the names that `inside` and `close` go by, so one rule can have these only once.
 */
const ESCAPED_QUOTES = [
  { open: String.raw`(?<slashes>\\{1,7})(?<quote>["'])(?!${GOES_ON})`, inside: IN_ESCAPED, close: String.raw`\k<slashes>\k<quote>` },
  { open: String.raw`(?<reopened>'(?:\\{1,7}'|"'")')(?!${GOES_ON})`, inside: String.raw`(?:(?!\k<reopened>)[^\n])`, close: String.raw`\k<reopened>` }
]
const ESCAPED_OPENING = `(?:${ESCAPED_QUOTES.map(({ open }) => open.replace(/\?<\w+>/g, '?:')).join('|')})`
/** A value in quotes, and the quotes: in plain ones, and in escaped ones. */
const QUOTED = `(?:${QUOTES.map(([open, close]) => `${open}${between([open, close])}${close}`).join('|')})`
const ESCAPED_QUOTED = `(?:${ESCAPED_QUOTES.map(({ open, inside, close }) => `${open}${inside}+${close}`).join('|')})`
/** What can stand right after the name of a value: nothing, or the quote that closes it, as in JSON; and that in JSON which is itself in a text. */
const NAME_ENDS = [String.raw`["']?`, String.raw`\\{1,7}["']`]
/** The rest of a command up to one of its options. A line that ends in a backslash goes on in the next one. */
const IN_COMMAND = String.raw`(?:[^\n|;]|\\\n){0,200}`
/** What follows `-p` where that is a password, not a port as in `docker run -p 3306:3306`. */
const AFTER_P = { chars: String.raw`[^\s"']`, least: 3, not: String.raw`${REFERENCE}|\d+:\d+` }
/**
 * Where nothing but a space says that a password follows, “密码 Abc12345xyz”, only what nobody takes for a word or a
 * place counts: letters and digits, eight or more, no path and no address. What begins like that in quotes is taken up
 * to the closing one, the quotes with it.
 */
const UNLIKE_A_WORD = [`(?:${QUOTED}${PLAIN}*|${PLAIN}+)`, `${ESCAPED_QUOTED}${PLAIN}*`]
  .map((value) => String.raw`(?=[“「]?(?![$({<\[/.~]|\w+:\/\/)(?=${PLAIN}*\d)(?=${PLAIN}*[A-Za-z])${PLAIN}{8})${value}`)
/**
 * What stands after `before` is a password, in each of these ways to write one. Each is looked for by itself, and what
 * two of them find is left out together: so a new way never ends what another one takes.
 */
const passwords = (before, ways, flags = 'g') => ways.map((value) => ({ name: 'password', regex: new RegExp(`(?<=${before})${value}`, flags), replacement: '[REDACTED:password]' }))
/**
 * A password that is known by what stands `before` it, where people also write it in quotes. In quotes it is all
 * `between` them, blanks included; without them, or where a quote is not closed, it is `least` or more of `chars`.
 * @param {{ chars?: string, least?: number, not?: string, name?: string }} [value] `not`: what is no value there, in
 *   quotes or not. `name`: what can stand between an opening quote and the value, as in `curl -u "name:password"`
 */
function quotable(before, { chars = WORD, least = 4, not = REFERENCE, name = '' } = {}) {
  const behind = (open) => `(?<=${open}${name && `(?:${name})?`})`
  const inQuotes = QUOTES.map(([open, close]) => `${behind(open)}${between([open, close], least)}`)
  const inEscaped = ESCAPED_QUOTES.map(({ open, inside, close }) => `${behind(open)}${inside}{${least},}(?=${close})`)
  const bare = `(?!${closes('"')}|${closes("'")}|${OPENING}|\\\\+(?!${chars})["'])${chars}{${least},}`
  return [
    [`${OPENING}?${name && `${name}${OPENING}?`}`, inQuotes],
    [name ? `(?:${ESCAPED_OPENING}${name}|${name}${ESCAPED_OPENING})` : ESCAPED_OPENING, inEscaped]
  ].flatMap(([opening, values]) => passwords(`${before}${opening}`, [`${not && `(?!${not})`}(?:${[...values, bare].join('|')})`]))
}
/** The next line of a file, as tools show it: at times with its number in front. */
const NEXT_LINE = String.raw`\r?\n[ \t]*(?:\d+[\t→][ \t]*)?`
const LINE_END = String.raw`(?=\r?\n|$)`
/** What a private key begins with, or ends with after `END`. PGP has one more word in it. */
const KEY_NAME = String.raw`[A-Z ]*PRIVATE KEY(?: BLOCK)?-----`
/**
 * The borrowed rule wants a key with its last line. This one also takes what was only read in part: the first line,
 * the lines that say how it is encrypted, if any, and every line after them that is nothing but key.
 * There must be only one way to read a line, blanks included: with two, a long text takes for ever.
 */
const PRIVATE_KEY = new RegExp(`-----BEGIN ${KEY_NAME}(?:${NEXT_LINE}(?:[A-Za-z-]+: [^\\n]*)?${LINE_END})*(?:${NEXT_LINE}[A-Za-z0-9+/=]+${LINE_END})+(?:${NEXT_LINE}-----END ${KEY_NAME})?`, 'g')
/** “账号密码：” and the like, after which the name comes first. */
const NAME_AND_PASSWORD = String.raw`(?:账号|用户名)[/和、及]?(?:密码|口令)\s{0,3}(?:是|为)?\s{0,3}[:：=]\s{0,3}`
const MORE_RULES = [
  // With the longest name there can be, and with the shortest: in `admin/"two words"`, the quote is no part of it.
  passwords(NAME_AND_PASSWORD, [
    String.raw`${PLAIN}+[ /,，]\s?(?:${QUOTED}${PLAIN}*|${PLAIN}{4,})`, String.raw`${PLAIN}{1,80}?\s?[ /,，]\s?(?:${QUOTED}|${ESCAPED_QUOTED})${PLAIN}*`
  ]),
  quotable(String.raw`(?:密码|口令|密钥|令牌)\s{0,3}(?:(?:是|为|(?:改|换|设置?|重置|更新|定)(?:成|为))\s{0,3}[:：=]?|[:：=])\s{0,3}`, { chars: PLAIN, not: String.raw`${REFERENCE}|(?:string|text|null|undefined|bcrypt|required|optional|empty)\b` }),
  passwords(String.raw`(?:密码|口令|密钥|令牌)\s{1,3}["'“「]?`, UNLIKE_A_WORD),
  passwords(String.raw`\b(?:[Pp]assword|PASSWORD|passwd)[ \t]{1,3}(?:is[ \t]{1,3})?["'\x60]?`, UNLIKE_A_WORD),
  NAME_ENDS.flatMap((end) => quotable(String.raw`\b[A-Za-z0-9_]{1,40}_(?:PASS|pass)${end}\s{0,3}[:=]\s{0,3}`)),
  NAME_ENDS.flatMap((end) => quotable(String.raw`\b(?:password|passwd|secret|token|api_?key)${end}\s{0,3}(?:=>|:=)\s{0,3}(?=\\{0,7}["'])`, { chars: String.raw`[^"'\n]`, not: '' })),
  quotable(String.raw`\b(?:mysql|mysqldump|mariadb)\b${IN_COMMAND}\s-p`, AFTER_P),
  quotable(String.raw`\b(?:docker|podman)\s{1,3}login\b${IN_COMMAND}\s-p[ =]?`, AFTER_P),
  quotable(String.raw`\bsshpass\s{1,3}-p\s{0,3}`, { least: 3 }),
  quotable(String.raw`\bcurl\b${IN_COMMAND}\s(?:-u|--user)[ =]?`, { least: 3, name: String.raw`[^\s:"']{1,80}:` }),
  quotable(String.raw`\s--?(?:password|passwd|pass|token|secret)[ =]`, { not: String.raw`${REFERENCE}|(?:id|type|src|env)=|file:` }),
  // JSON that is itself in a text: its quotes have a backslash, or three.
  passwords(String.raw`\\{1,3}"[\w-]{0,40}(?:password|passwd|secret|token|api_?key)\\{1,3}"\s{0,3}:\s{0,3}(?<slashes>\\{1,3})(?<quote>")`, [`(?:${IN_ESCAPED}|\\n){4,}`]),
  // The borrowed rule for this takes a value with the quotes around it, and ends it at its first blank. What both take is left out once.
  passwords(String.raw`(?:password|passwd|pwd)["']?[ \t]{0,10}[=:][ \t]{0,10}`, [QUOTED, ESCAPED_QUOTED], 'gi'),
  { name: 'basic-auth', regex: /(?<=\bBasic\s)(?=[A-Za-z0-9+/]*[0-9+/=])[A-Za-z0-9+/]{12,}={0,2}/g, replacement: '[REDACTED:basic-auth]' },
  { name: 'gitlab-token', regex: /\bgl(?:pat|dt|rt|cbt|ptt|ft|soat|imt|agent)-[\w-]{20,}/g, replacement: '[REDACTED:gitlab-token]' },
  { name: 'jwt', regex: /(?<![\w-])eyJ[\w-]{8,2000}\.eyJ[\w-]{8,}\.[\w-]{8,}/g, replacement: '[REDACTED:jwt]' },
  // The borrowed rules know `AKIA…`; an access key that Amazon gives for some hours begins with `ASIA`.
  { name: 'aws-key', regex: /\bASIA[0-9A-Z]{16}\b/g, replacement: '[REDACTED:aws-key]' },
  { name: 'openrouter-key', regex: /\bsk-or-v1-[0-9a-f]{32,}/g, replacement: '[REDACTED:openrouter-key]' },
  { name: 'stripe-key', regex: /\b[sr]k_live_[0-9A-Za-z]{16,}/g, replacement: '[REDACTED:stripe-key]' },
  { name: 'private-key', regex: PRIVATE_KEY, replacement: '[REDACTED:private-key]' }
].flat()
/** An argument of a tool whose name says that its value is a secret, also written as a request header: `x-api-key`. */
const SECRET_FIELD = /pass(?:word|wd|phrase)?$|secret(?:[_-]?key)?$|(?:api|access|private)[_-]?key$|credentials?$|(?:^|access|auth|bearer|refresh|bot|api|app|user|session|personal|private|deploy|project|service|client|admin|git(?:hub|lab)|gh|npm|slack|id)[_-]?token$/i
/** As variables of the environment are called. Such a name counts as it does in a `.env`. */
const VARIABLE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/
const NO_TITLE = '没有标题'

/**
 * @param {{ projectRoot: string, folders?: string[], home: string, storeDir?: string }} places `projectRoot` is
 *   where the session began, and what paths are relative to; `folders` is where else it has been; `storeDir`: see `storeOf`
 */
export async function createCleaner({ projectRoot, folders = [], home, storeDir }) {
  const envFiles = new EnvFiles({ projectRoot, home })
  const identity = []
  const known = new Set()
  let patterns = MORE_RULES
  let isAccountUnread = false
  /** Before anything is cleaned that was said in other `folders` than until now. @returns whether something is a secret now that was not */
  const refresh = async (folders) => usesNow(await envFiles.refresh(folders))
  const usesNow = (isNews) => {
    if (isNews) patterns = [...envRedactionPatterns(envFiles.secrets), ...identity, ...MORE_RULES]
    return isNews
  }
  await refresh(folders)
  const portable = (value) => deepRewrite(value, (text) => localToPortable(text, projectRoot, home, storeDir))
  const cleaned = (value) => withoutSecrets(portable(value), patterns)
  const cleanItem = (item) => cleanItemWith(patterns, item, portable)
  /** Words that are shown outside the conversation. Whoever cuts them does so afterwards: half a secret is not recognised as one. */
  const cleanText = (text) => readablePaths(cleaned(text).value)
  return {
    refresh,
    /** Whether there are projects whose passwords are not recognised: their folder was gone already, or a `.env` there may not be read, or a folder in which one could be. */
    get isEnvMissing() {
      return envFiles.isMissing
    },
    /** What was left out of an item when it was `before` is a secret from now on, if it can be told what that was. @returns whether something is one that was not */
    recall: (item, before) => usesNow(envFiles.remember(isSameForm(item, before) ? leftOut(portable(item.blocks), before.blocks) : [])),
    /**
     * An item stays as it was `before`, less what is left out by now.
     * @returns {{ item: object, removed: number, isRecalled: boolean }} `isRecalled`: what was left out would be found again
     */
    keep(item, before) {
      const kept = cleanItem({ ...item, blocks: before.blocks }).item
      return { item: kept, removed: countMarkers(kept), isRecalled: isSameForm(item, before) && isAllKnown(kept.blocks, cleanItem(item).item.blocks) }
    },
    /** Whether an agent keeps its account in a file here that cannot be read: its keys are not recognised then. */
    get isAccountUnread() {
      return isAccountUnread
    },
    /** Remembers the account's email, ids and keys from a record, so they are removed everywhere. @returns whether something is removed now that was not */
    learn(record) {
      const before = known.size
      for (const pattern of identityRedactionPatterns(accountIn(record))) {
        const key = String(pattern.regex)
        if (known.has(key)) continue
        known.add(key)
        identity.push(pattern)
        patterns = [pattern, ...patterns]
      }
      if (record.type !== AGENT_ACCOUNT) return known.size > before
      isAccountUnread = record.isUnread
      return usesNow(envFiles.remember(record.keys)) || known.size > before
    },
    /** @returns {{ item: object, removed: number }} */
    clean(item) {
      const { item: whole, removed } = cleanItem(item)
      return { item: { ...whole, blocks: whole.blocks.map(shortenBlock) }, removed }
    },
    cleanText,
    /**
     * What others see as the title of a session, never nothing: the server refuses that. A title of its own stays as it
     * is written, less what is left out: `<Select>` can be all of it. What was said first is tidied into one. Either
     * changes only once it is clean: a password is known by how it is spelled, blanks included.
     */
    cleanTitle(title, { isOwnTitle = false } = {}) {
      const clean = cleanText(title)
      return (isOwnTitle ? clean.trim() : asTitle(clean)).slice(0, MAX_TITLE) || NO_TITLE
    }
  }
}

/**
 * Where Claude Code keeps the sessions of a project: the folder is called after the way to it, and what Claude writes down
 * elsewhere is called after that. No other agent does so: the folder of a session can have the name of that session alone.
 * @param {{ id: string, file: string }} session
 */
export const storeOf = ({ id, file }) => (isClaude(sourceOf(id).agent) ? path.dirname(file) : undefined)

/**
 * For words about several sessions: one for each project, as making one looks through its folders for `.env` files.
 * @param {{ id: string, cwd: string, file: string, folders: string[], accountRecords: object[] }[]} sessions
 * @returns {Promise<Map<string, Awaited<ReturnType<typeof createCleaner>>>>} by `cwd`
 */
export async function cleanersFor(sessions) {
  const places = new Map()
  for (const session of sessions) {
    const { cwd, folders } = session
    places.set(cwd, { projectRoot: cwd, folders: [...places.get(cwd)?.folders ?? [], ...folders], home: homedir(), storeDir: storeOf(session) ?? places.get(cwd)?.storeDir })
  }
  const cleaners = new Map(await Promise.all([...places].map(async ([cwd, place]) => [cwd, await createCleaner(place)])))
  for (const { cwd, accountRecords } of sessions) for (const record of accountRecords) cleaners.get(cwd).learn(record)
  return cleaners
}

/** @returns {{ value: unknown, hits: number }} `hits`: how many secrets were left out. Only counted: one long result can have hundreds of thousands. */
function withoutSecrets(value, patterns) {
  let hits = 0
  const clean = deepRewrite(value, (text) => {
    const found = redactText(text, patterns)
    hits += found.hits.length
    return found.text
  })
  return { value: clean, hits }
}

/** @param {(value: object) => object} [portable] puts placeholders where this computer's folders are, before anything is looked for */
function cleanItemWith(patterns, item, portable = (value) => value) {
  const fields = { hits: 0 }
  const nameOf = (name) => {
    const { text, hits } = redactText(portable(name), patterns)
    fields.hits += hits.length
    return text
  }
  const inputOf = ({ input }) => renamed(withoutSecretFields(input, fields), nameOf)
  const { value, hits } = withoutSecrets(portable({ ...item, blocks: item.blocks.map((block) => (block.t === 'use' ? { ...block, input: inputOf(block) } : block)) }), patterns)
  return { item: { ...value, id: item.id, mid: item.mid }, removed: hits + fields.hits }
}

/**
 * The same once more where items arrive, as the team server does it for what an older program brings: whatever can be
 * told by how it is written. That is a password which is called one, a token by its shape, a private key. It is not
 * what stands in a project's `.env`, nor the account: only the computer that a session is on knows those. An item
 * that was cleaned with these rules stays as it is.
 * @returns {{ item: object, removed: number }}
 */
export const cleanAgain = (item) => cleanItemWith(MORE_RULES, item)

/** Likewise for words that are shown outside the conversation, like a title. */
export const cleanTextAgain = (text) => redactText(text, MORE_RULES).text

/** Whether a field with this name and value holds a secret. */
const isSecretField = (name, value) => isSecretValue(value) && (SECRET_FIELD.test(name) || (VARIABLE.test(name) && selectSecrets([{ key: name, value: String(value) }], { namedKeysOnly: true }).length > 0))

function withoutSecretFields(value, count) {
  if (Array.isArray(value)) return value.map((one) => withoutSecretFields(one, count))
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, one]) => {
    if (!isSecretField(key, one)) return [key, withoutSecretFields(one, count)]
    count.hits++
    return [key, '[REDACTED:password]']
  }))
}

/** The same with other names for its fields. What a tool gets can be called by what was said: a path of this computer, or a password. */
function renamed(value, nameOf) {
  if (Array.isArray(value)) return value.map((one) => renamed(one, nameOf))
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([name, one]) => [nameOf(name), renamed(one, nameOf)]))
}

/** A secret as a tool gets it: in words, or as a number. `true` only says that there is one. */
const isSecretValue = (value) => (typeof value === 'string' && value !== '') || typeof value === 'number'

/** Is this one of the records that a cleaner can `learn` the account from? */
export function tellsAccount(record) {
  return Object.values(accountIn(record)).some((found) => found.length > 0)
}

/** Not a record of a session: what an agent keeps of its account elsewhere, see agent-accounts.mjs. */
export const AGENT_ACCOUNT = 'agent_account'

/** Whose account a record tells of: one of Claude Code's, as the borrowed code knows them, the first of a Codex session, or what an agent keeps elsewhere. */
function accountIn(record) {
  if (record.type === AGENT_ACCOUNT) return { emails: record.emails, accountUuids: record.ids, orgUuids: [] }
  if (record.type !== 'session_meta') return extractAccountIdentity(record)
  const { creator_user_id: person, creator_account_id: account } = record.payload
  return { emails: [], accountUuids: person ? [person] : [], orgUuids: account ? [account] : [] }
}

/** What is too long in a block keeps its beginning. A result says how much more there was as results do, any other text at its end. */
const shortenBlock = (block) => (block.t === 'result' ? shortenResult(block) : deepRewrite(block, shorten))

/** Puts this computer's folders back into items that came from somewhere else. Without a `storeDir`, as for an agent that has none, Claude's stays one that is not here. */
export function localize(items, { projectRoot, home, storeDir }) {
  const local = (text) => readableStore(portableToLocal(text, projectRoot, home, storeDir))
  return items.map((item) => renamed(deepRewrite(item, local), local))
}

/** Words as a title: in one line, without what stands in angle brackets. */
export const asTitle = (text) => text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

/** For people reading: `./src/a.ts` and `~/notes` instead of placeholders. */
export function readablePaths(text) {
  return readableStore(text).replaceAll(PROJECT_ROOT_PLACEHOLDER, '.').replaceAll(HOME_PLACEHOLDER, '~')
}

/** The way to a project on its owner's computer is in both, and is left out. */
const readableStore = (text) => text.replaceAll(CLAUDE_STORE_PLACEHOLDER, '~/.claude/projects/…').replaceAll(CLAUDE_STORE_KEY_PLACEHOLDER, '…')
