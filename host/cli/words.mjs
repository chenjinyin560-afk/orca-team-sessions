/** Reads what was typed: which command it is, its words and its options; and for what nobody knows, the nearest that there is. */
import { TeamError } from './part.mjs'

/** They count for every command. */
const COMMON = { json: '回答写成 JSON', help: '这条命令怎么用' }
/** What takes a value says which, at the beginning of what it does. */
const takesValue = (about) => /^<[^>]+>/.test(about)
const isMany = (about) => about.trimEnd().endsWith('…')

/** How many signs one has to change to get from one word to the other. */
export function distance(one, other) {
  let row = Array.from({ length: other.length + 1 }, (_, at) => at)
  for (let i = 1; i <= one.length; i++) {
    const next = [i]
    for (let j = 1; j <= other.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (one[i - 1] === other[j - 1] ? 0 : 1))
    row = next
  }
  return row[other.length]
}

/** The two that are most like a word. One that begins alike comes first, as people and agents leave off the end. @param {string} word @param {string[]} known */
export function nearest(word, known) {
  const typed = word.toLowerCase()
  const far = (name) => (name.startsWith(typed) || typed.startsWith(name) ? 0 : distance(typed, name) / Math.max(typed.length, name.length))
  return [...new Set(known)].sort((one, other) => far(one) - far(other)).slice(0, 2)
}

export const isCalled = (one, word) => one.name === word || one.also?.includes(word)

/** What stands behind the first `--` is taken as it is, whatever it looks like. */
export function apart(words) {
  const at = words.indexOf('--')
  return at === -1 ? { typed: words, raw: null } : { typed: words.slice(0, at), raw: words.slice(at + 1) }
}
export const isJsonCall = (words) => apart(words).typed.includes('--json')
/** Whether something is to be read that was piped in. */
export const wantsInput = (words) => apart(words).typed.includes('-')

/**
 * @param {string[]} words @param {import('./part.mjs').Part[]} parts
 * @returns {{ part: import('./part.mjs').Part | null, command: import('./part.mjs').Command | null, words: string[], options: Record<string, any>, isRaw: boolean, isHelp: boolean, isJson: boolean }}
 *   `part` null: nothing was typed but `team`. `isRaw`: some of the words stood behind `--`
 */
export function readCall(words, parts) {
  const { typed: all, raw } = apart(words)
  const isJson = isJsonCall(words)
  const rest = all.filter((word) => word !== '--json')
  // `team help defect` and `team defect help` as well: people and agents try all of them.
  const asksHelp = rest.some((word) => word === '--help' || word === '-h') || rest[0] === 'help' || (rest.length === 2 && rest[1] === 'help')
  const typed = asksHelp ? rest.filter((word) => !['--help', '-h', 'help'].includes(word)) : rest
  const [first, second] = typed
  if (first === undefined) return { part: null, command: null, words: [], options: {}, isRaw: false, isHelp: true, isJson }
  const part = parts.find((one) => isCalled(one, first.toLowerCase()))
  if (!part) throw unknownPart(first, typed.slice(1), parts)
  const plain = part.commands.find(({ name }) => name === '')
  const named = second === undefined ? undefined : part.commands.find((one) => one.name !== '' && isCalled(one, second.toLowerCase()))
  if (asksHelp) return { part, command: named ?? null, words: [], options: {}, isRaw: false, isHelp: true, isJson }
  if (!named && !plain) {
    if (second === undefined) return { part, command: null, words: [], options: {}, isRaw: false, isHelp: true, isJson }
    throw unknownCommand(part, second, typed.slice(2))
  }
  const command = named ?? plain
  const read = optionsIn(part, command, typed.slice(named ? 2 : 1))
  return { part, command, options: read.options, words: [...read.words, ...raw ?? []], isRaw: raw !== null, isHelp: false, isJson }
}

function unknownPart(word, rest, parts) {
  // The second word is often enough to know what was meant: `team comment 0003 …`.
  const [owner] = parts.filter((part) => part.commands.some((one) => one.name !== '' && isCalled(one, word.toLowerCase())))
  const near = nearest(word, parts.map(({ name }) => name))
  const next = owner ? [callOf([owner.name, word, ...rest])] : near.map((name) => callOf([name, ...rest]))
  return new TeamError('usage', `没有“${word}”这个词。`, [...new Set([...next, ...near.map((name) => `team ${name} --help`)])].slice(0, 3))
}

function unknownCommand(part, word, rest) {
  const names = part.commands.map(({ name }) => name).filter(Boolean)
  return new TeamError('usage', `team ${part.name} 后面没有“${word}”这个词。`, [...nearest(word, names).map((name) => callOf([part.name, name, ...rest])), `team ${part.name} --help`])
}

function optionsIn(part, command, typed) {
  const known = { ...command.options, ...COMMON }
  const words = []
  const options = {}
  for (let at = 0; at < typed.length; at++) {
    const word = typed[at]
    const [, name, value] = /^--([a-z][a-z-]*)(?:=([\s\S]*))?$/i.exec(word) ?? []
    if (name === undefined) {
      words.push(word)
      continue
    }
    const about = Object.hasOwn(known, name) ? known[name] : undefined
    if (about === undefined) {
      const near = nearest(name, Object.keys(known).filter((one) => one !== 'help'))
      throw new TeamError('usage', `“${word}”这个选项不认识。最像的是 ${near.map((one) => `--${one}`).join('、')}。`, [`team ${[part.name, command.name].filter(Boolean).join(' ')} --help`])
    }
    if (!takesValue(about)) {
      options[name] = true
      continue
    }
    const given = value ?? typed[++at]
    if (given === undefined) throw new TeamError('usage', `--${name} 后面要写${/^<([^>]+)>/.exec(about)[1]}。`, command.examples.slice(0, 1))
    options[name] = isMany(about) ? [...options[name] ?? [], given] : given
  }
  return { words, options }
}

/** As it is typed: a word with a blank in it stands in quotes. */
export const callOf = (words) => ['team', ...words].map((word) => (/^[^\s"'`$\\&|;<>()*?!#~]+$/.test(word) ? word : `"${word.replace(/["\\$`]/g, '\\$&')}"`)).join(' ')
