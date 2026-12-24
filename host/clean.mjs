/**
 * Makes conversation items safe and portable before they leave this computer: secrets and account
 * identifiers are removed, and local folders become placeholders.
 */
import { EnvFiles } from './env-files.mjs'
import { countMarkers, leftOut } from './left-out.mjs'
import { envRedactionPatterns } from './vendor/claude-handoff/envSecrets.js'
import { deepRewrite, HOME_PLACEHOLDER, localToPortable, portableToLocal, PROJECT_ROOT_PLACEHOLDER } from './vendor/claude-handoff/paths.js'
import { redactText } from './vendor/claude-handoff/redactor.js'
import { extractAccountIdentity, identityRedactionPatterns } from './vendor/claude-handoff/sanitizeRecord.js'

/**
 * Raise this when what is removed changes: every computer then replaces what it brought to the server before.
 * 2: passwords of every project that a session has been in, not only of the first one.
 * 3: private keys without their last line and those of PGP; passwords in commands that go on in the next line;
 *    arguments of tools that are named like request headers, and passwords that are numbers; passwords said
 *    without a colon, after `sshpass -p` and `docker login -p`; keys of Amazon for some hours, OpenRouter and Stripe;
 *    folders right before Chinese punctuation, and the account's address where it was said before the file told it.
 */
export const CLEANING = 3

/** What people here paste that the borrowed rules do not know. A `$NAME` or `{…}` is a reference, not a value. */
const VALUE = String.raw`(?![$({<\[])[^\s"'，。；、）]`
/** The rest of a command up to one of its options. A line that ends in a backslash goes on in the next one. */
const IN_COMMAND = String.raw`(?:[^\n|;]|\\\n){0,200}`
/** What follows `-p` where that is a password, not a port as in `docker run -p 3306:3306`. */
const AFTER_P = String.raw`(?![$({<\[]|\d+:\d+)[^\s"']{3,}`
/**
 * Where nothing but a space says that a password follows, “密码 Abc12345xyz”, only what nobody takes for a word or a
 * place counts: letters and digits, eight or more, no path and no address.
 */
const UNLIKE_A_WORD = String.raw`(?![$({<\[/.~]|\w+:\/\/)(?=[\x21-\x7e]*\d)(?=[\x21-\x7e]*[A-Za-z])[\x21-\x7e]{8,}`
const password = (before, value) =>({ name: 'password', regex: new RegExp(`(?<=${before})${value}`, 'g'), replacement: '[REDACTED:password]' })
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
const MORE_RULES = [
  password(String.raw`(?:账号|用户名)[/和、及]?(?:密码|口令)\s{0,3}(?:是|为)?\s{0,3}[:：=]\s{0,3}`, String.raw`[\x21-\x7e]+[ /,，]\s?[\x21-\x7e]{4,}`),
  password(String.raw`(?:密码|口令|密钥|令牌)\s{0,3}(?:(?:是|为|(?:改|换|设置?|重置|更新|定)(?:成|为))\s{0,3}[:：=]?|[:：=])\s{0,3}["'“「]?`, String.raw`(?![$({<\[]|(?:string|text|null|undefined|bcrypt|required|optional|empty)\b)[\x21-\x7e]{4,}`),
  password(String.raw`(?:密码|口令|密钥|令牌)\s{1,3}["'“「]?`, UNLIKE_A_WORD),
  password(String.raw`\b(?:[Pp]assword|PASSWORD|passwd)[ \t]{1,3}(?:is[ \t]{1,3})?["'\x60]?`, UNLIKE_A_WORD),
  password(String.raw`\b[A-Za-z0-9_]{1,40}_(?:PASS|pass)["']?\s{0,3}[:=]\s{0,3}["']?`, `${VALUE}{4,}`),
  password(String.raw`\b(?:password|passwd|secret|token|api_?key)["']?\s{0,3}(?:=>|:=)\s{0,3}["']`, String.raw`[^"'\n]{4,}`),
  password(String.raw`\b(?:mysql|mysqldump|mariadb)\b${IN_COMMAND}\s-p["']?`, AFTER_P),
  password(String.raw`\b(?:docker|podman)\s{1,3}login\b${IN_COMMAND}\s-p[ =]?["']?`, AFTER_P),
  password(String.raw`\bsshpass\s{1,3}-p\s{0,3}["']?`, `${VALUE}{3,}`),
  password(String.raw`\bcurl\b${IN_COMMAND}\s(?:-u|--user)[ =]?["']?[^\s:"']{1,80}:`, `${VALUE}{3,}`),
  password(String.raw`\s--?(?:password|passwd|pass|token|secret)[ =]["']?`, `(?!(?:id|type|src|env)=|file:)${VALUE}{4,}`),
  password(String.raw`\\{1,3}"[\w-]{0,40}(?:password|passwd|secret|token|api_?key)\\{1,3}"\s{0,3}:\s{0,3}\\{1,3}"`, String.raw`[^"\\]{4,}`),
  { name: 'basic-auth', regex: /(?<=\bBasic\s)(?=[A-Za-z0-9+/]*[0-9+/=])[A-Za-z0-9+/]{12,}={0,2}/g, replacement: '[REDACTED:basic-auth]' },
  { name: 'gitlab-token', regex: /\bgl(?:pat|dt|rt|cbt|ptt|ft|soat|imt|agent)-[\w-]{20,}/g, replacement: '[REDACTED:gitlab-token]' },
  { name: 'jwt', regex: /(?<![\w-])eyJ[\w-]{8,2000}\.eyJ[\w-]{8,}\.[\w-]{8,}/g, replacement: '[REDACTED:jwt]' },
  // The borrowed rules know `AKIA…`; an access key that Amazon gives for some hours begins with `ASIA`.
  { name: 'aws-key', regex: /\bASIA[0-9A-Z]{16}\b/g, replacement: '[REDACTED:aws-key]' },
  { name: 'openrouter-key', regex: /\bsk-or-v1-[0-9a-f]{32,}/g, replacement: '[REDACTED:openrouter-key]' },
  { name: 'stripe-key', regex: /\b[sr]k_live_[0-9A-Za-z]{16,}/g, replacement: '[REDACTED:stripe-key]' },
  { name: 'private-key', regex: PRIVATE_KEY, replacement: '[REDACTED:private-key]' }
]
/** An argument of a tool whose name says that its value is a secret, also written as a request header: `x-api-key`. */
const SECRET_FIELD = /pass(?:word|wd|phrase)?$|secret(?:[_-]?key)?$|(?:api|access|private)[_-]?key$|credentials?$|(?:^|access|auth|bearer|refresh|bot)[_-]?token$/i
const MAX_TEXT = 200_000
const MAX_TITLE = 60

/**
 * @param {{ projectRoot: string, folders?: string[], home: string, storeDir: string }} places `projectRoot` is
 *   where the session began, and what paths are relative to; `folders` is where else it has been
 */
export async function createCleaner({ projectRoot, folders = [], home, storeDir }) {
  const envFiles = new EnvFiles({ projectRoot, home })
  const identity = []
  const known = new Set()
  let patterns = MORE_RULES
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
    /** Whether there are projects whose passwords are not recognised: their folder was gone already, or a `.env` there may not be read. */
    get isEnvMissing() {
      return envFiles.isMissing
    },
    /** What was left out of an item when it was `before` is a secret from now on, if it can be told what that was. @returns whether something is one that was not */
    recall: (item, before) => usesNow(envFiles.remember(leftOut(portable(item.blocks), before.blocks))),
    /**
     * An item stays as it was `before`, less what is left out by now.
     * @returns {{ item: object, removed: number, isRecalled: boolean }} `isRecalled`: what was left out would be found again
     */
    keep(item, before) {
      const kept = cleanItem({ ...item, blocks: before.blocks }).item
      const isRecalled = countMarkers(cleanItem(item).item, 'env:') >= countMarkers(kept, 'env:')
      return { item: kept, removed: countMarkers(kept), isRecalled }
    },
    /** Remembers the account's email and ids from a record, so they are removed everywhere. @returns whether something is removed now that was not */
    learn(record) {
      const before = known.size
      for (const pattern of identityRedactionPatterns(extractAccountIdentity(record))) {
        const key = String(pattern.regex)
        if (known.has(key)) continue
        known.add(key)
        identity.push(pattern)
        patterns = [pattern, ...patterns]
      }
      return known.size > before
    },
    /** @returns {{ item: object, removed: number }} */
    clean(item) {
      const { item: whole, removed } = cleanItem(item)
      return { item: { ...deepRewrite(whole, shorten), id: item.id, mid: item.mid }, removed }
    },
    cleanText,
    cleanTitle: (title) => cleanText(title).slice(0, MAX_TITLE)
  }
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
  const { value, hits } = withoutSecrets(portable({ ...item, blocks: item.blocks.map((block) => (block.t === 'use' ? { ...block, input: withoutSecretFields(block.input, fields) } : block)) }), patterns)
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

function withoutSecretFields(value, count) {
  if (Array.isArray(value)) return value.map((one) => withoutSecretFields(one, count))
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, one]) => {
    if (!isSecretValue(one) || !SECRET_FIELD.test(key)) return [key, withoutSecretFields(one, count)]
    count.hits++
    return [key, '[REDACTED:password]']
  }))
}

/** A secret as a tool gets it: in words, or as a number. `true` only says that there is one. */
const isSecretValue = (value) => (typeof value === 'string' && value !== '') || typeof value === 'number'

/** Is this one of the records that a cleaner can `learn` the account from? */
export function tellsAccount(record) {
  return Object.values(extractAccountIdentity(record)).some((found) => found.length > 0)
}

function shorten(text) {
  return text.length <= MAX_TEXT ? text : `${text.slice(0, MAX_TEXT)}\n…（太长，后面 ${text.length - MAX_TEXT} 个字没有共享）`
}

/** Puts this computer's folders back into items that came from somewhere else. */
export function localize(items, { projectRoot, home, storeDir }) {
  return items.map((item) => deepRewrite(item, (text) => portableToLocal(text, projectRoot, home, storeDir)))
}

/** For people reading: `./src/a.ts` and `~/notes` instead of placeholders. */
export function readablePaths(text) {
  return text.replaceAll(PROJECT_ROOT_PLACEHOLDER, '.').replaceAll(HOME_PLACEHOLDER, '~')
}
