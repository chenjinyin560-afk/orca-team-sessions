/**
 * Whose account an agent runs with on this computer, and with which keys: what it keeps of that in its own files. None of
 * it may leave the computer in a conversation, where a step can have printed it. Nothing of it is kept or told here either.
 */
import { readFile, stat } from 'node:fs/promises'
import { AGENT_ACCOUNT } from './clean.mjs'
import { credentialsIn, isDatabase } from './credential-table.mjs'
import { NOT_THERE } from './env-files.mjs'
import { parseLooseJson } from './loose-json.mjs'
import { isSecretName } from './vendor/claude-handoff/envSecrets.js'

/** Not `git@github.com:ann/web`, which is nobody's. */
const EMAIL = /(?<![\w.%+-])(?!git@)[\w.%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g
/** Under these names stands who somebody is: `userId`, `installation_id`, `sub`. Not `modelId`, which is no secret and in many a conversation. */
const NAMES_SOMEBODY = /(?:^sub|(?:user|auth|account|installation|device|org|organization|team|customer)[_-]?(?:id|uid|uuid))$/i
const IS_ID = /^(?=.*\d)[\w:|.-]{12,}$/
/** A name can have a word for secrets in it and be about something else: `auth_mode`, `token_type`, `bearer_token_env_var`. */
const ABOUT_A_KEY = /(?:type|mode|method|provider|scopes?|name|ur[li]|path|file|var|id|at)$/i
/** As a variable of the environment is called, a date, an address: known to everybody, or of use to nobody. */
const NO_KEY = /^(?:[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|\d{4}-\d\d-\d\d[T ][\d:.+Z-]*|[a-z][a-z0-9+.-]*:\/\/[^@]*)$/
/** Whom one writes to, or a package with its version. Under a name that says so, it is a password all the same: `Orchid7@vault`. */
const LIKE_AN_ADDRESS = /^[^@\s]+@[^@\s]+$/
/** `gpt-4o-mini-2024-07-18` looks like a key, and is in every conversation. */
const NAMES_A_MODEL = /models?$/i
/** What some call a key without saying so: `{ type: "oauth", access: "…", refresh: "…" }`. A word as short and plain as `read-only` is none. */
const CALLED_SO = /^(?:access|refresh|bearer|authorization|cookie|jwt)$/i
const [A_KEYS_LENGTH, OF_A_WORD] = [16, /[a-z]{6,}/]
/** What a request says of who asks: only the last word of it is a key. */
const IN_A_HEADER = /(?:^|[\s:=])(?:Bearer|Basic|Token)\s+(\S+)$/i
const IN_AN_ADDRESS = /[?&]([\w.-]+)=([^&#\s]+)/g

/** A line that is one name and its value, which can have blanks and commas in it: `name=value`, `name: value`. */
const LINE = /^[ \t]*(?:-[ \t]+|export[ \t]+)?["']?([\w.-]+)["']?[ \t]*[=:](.+)$/gm
/** A name with its value anywhere in a line, as in `{ name = "value", … }`. There is only one way to read it, or a long line takes for ever. */
const PAIR = /(?<![\w.\\-])(?:"((?:\\.|[^"\\\n])*)"|'([^'\n]*)'|([A-Za-z_][\w.-]*))[ \t]*[=:][ \t]*(?:"((?:\\.|[^"\\\n])*)"|'([^'\n]*)'|([^\s"'#,{}[\]][^\s"',}\]]*(?:[ \t]+[^\s"'#,}\]][^\s"',}\]]*)*))/g
/** `RELAY_API_KEY=…` alone in a file. A key can end in `=`, too. */
const A_VARIABLE = /^\s*[A-Za-z_][\w.-]*=[^=\s]/
/** A value that has no name of its own, as in a list. */
const ALONE = /(?<!\\)"((?:\\.|[^"\\\n])*)"|'([^'\n]*)'|^[ \t]*-[ \t]+([^\s"':]+)[ \t]*$/gm

/** What SQLite says of a database that another program is writing. */
const IS_BUSY = [5, 6]

const NOTHING = { emails: [], ids: [], keys: [], isUnread: false }
/** By file, as it was last. */
const known = new Map()

/** @typedef {string | { file: string, only?: string[] }} AccountFile `only`: what of it is about the account, for one that has much else in it, as what somebody asked */
/**
 * @param {AccountFile[]} files where an agent keeps its account; most need not be there
 * @returns {Promise<{ type: string, emails: string[], ids: string[], keys: { key: string, value: string }[], isUnread: boolean }>}
 *   a record that a cleaner can learn from. `isUnread`: one of these files is there and cannot be read, so nobody knows what is in it
 */
export async function accountFrom(files) {
  const all = await Promise.all(files.map((one) => accountIn(typeof one === 'string' ? { file: one } : one)))
  return { type: AGENT_ACCOUNT, emails: all.flatMap(({ emails }) => emails), ids: all.flatMap(({ ids }) => ids), keys: all.flatMap(({ keys }) => keys), isUnread: all.some(({ isUnread }) => isUnread) }
}

async function accountIn({ file, only }) {
  const before = known.get(file)
  try {
    const info = await stat(file)
    if (!info.isFile()) return NOTHING
    // What was written last into a database stands beside it for a while.
    const beside = await stat(`${file}-wal`).catch(() => null)
    const stamp = [info.mtimeMs, info.size, beside?.mtimeMs, beside?.size].join()
    if (before?.stamp === stamp) return before.account
    const account = accountOf(await isDatabase(file) ? credentialsIn(file) : partOf(textOf(await readFile(file)), only))
    known.set(file, { stamp, account })
    return account
  } catch (error) {
    if (before && (error instanceof SyntaxError || IS_BUSY.includes(error.errcode))) return before.account // it is just being written: until that is done, it is what it was
    return { ...NOTHING, isUnread: !NOT_THERE.has(error.code) }
  }
}

/** Windows' own editors and shells put a mark in front, and some write two bytes for each letter. */
const textOf = (bytes) => new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(bytes)

/** @throws where a file of which only a part counts is no JSON: it is just being written */
function partOf(text, only) {
  if (!only || text.trim() === '') return text
  const all = JSON.parse(text)
  return JSON.stringify(Object.fromEntries(only.filter((name) => all?.[name] !== undefined).map((name) => [name, all[name]])))
}

/** What a file with this in it tells of an account. @param {string} text */
export function accountOf(text) {
  const values = valuesIn(text)
  const ids = values.filter(({ names, value }) => NAMES_SOMEBODY.test(names.at(-1) ?? '') && IS_ID.test(value)).map(({ value }) => value)
  const inAddresses = values.flatMap(({ value }) => [...value.matchAll(IN_AN_ADDRESS)].map(([, name, one]) => ({ names: [name], value: one })))
  return { ...NOTHING, emails: [...new Set(text.match(EMAIL))], ids, keys: [...values, ...inAddresses].flatMap(keysFrom) }
}

/** Each text in a file, by the names that lead to it. @returns {{ names: string[], value: string }[]} */
function valuesIn(text) {
  try {
    return inside(parseLooseJson(text), [])
  } catch {
    if (/^\s*\S+\s*$/.test(text) && !A_VARIABLE.test(text)) return [{ names: ['token'], value: text.trim() }] // nothing but a key
    const lines = [...text.matchAll(LINE)].map(([, name, rest]) => ({ names: [name], value: rest.trim().replace(/,$/, '').replace(/^(["'])(.*)\1$/, '$2') }))
    const pairs = [...text.matchAll(PAIR)].map(([, ...said]) => ({ names: [firstOf(said.slice(0, 3))], value: firstOf(said.slice(3)) }))
    const alone = [...text.replace(PAIR, '').matchAll(ALONE)].map(([, ...said]) => ({ names: ['value'], value: firstOf(said) }))
    return [...lines, ...pairs, ...alone].map(({ names, value }) => ({ names, value: value.replace(/\\(["\\/])/g, '$1') }))
  }
}

const firstOf = (said) => said.find((one) => one !== undefined)

function inside(value, names) {
  if (typeof value === 'string') return [{ names: names.length > 0 ? names : ['token'], value }]
  if (value === null || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([name, one]) => inside(one, Array.isArray(value) ? names : [...names, name]))
}

/** `accessToken` in the words that names of secrets are told by. */
const inWords = (name) => name.replace(/([a-z\d])([A-Z])/g, '$1_$2')

/**
 * A value with the name by which it counts as a secret, or as one only if it looks like a key: that is for `selectSecrets`
 * to say. Its own name can tell, or one around it: `copilot_tokens: { "https://github.com:ann": "gho_…" }`. None for what is no key.
 */
function keysFrom({ names, value }) {
  const [, inHeader] = IN_A_HEADER.exec(value) ?? []
  if (inHeader) return [{ key: 'token', value: inHeader }]
  const says = (name) => isSecretName(inWords(name)) && !ABOUT_A_KEY.test(name)
  const own = names.at(-1)
  if (NO_KEY.test(value) || NAMES_A_MODEL.test(own) || (LIKE_AN_ADDRESS.test(value) && !says(own))) return []
  const near = names.findLast((name) => says(name) || CALLED_SO.test(name))
  const tells = says(own) ? own : near && isLikeKey(value) ? near : ''
  return [{ key: CALLED_SO.test(tells) ? `${tells}_token` : inWords(tells).replace(/[^\w.-]+/g, '_') || 'value', value }]
}

const isLikeKey = (value) => value.length >= A_KEYS_LENGTH && !/\s/.test(value) && /\d/.test(value) && /[A-Za-z]/.test(value) && (/[A-Z]/.test(value) || !OF_A_WORD.test(value))
