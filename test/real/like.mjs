/**
 * What a stand-in says is held against what the real program said (the samples beside this file). A stand-in that says more than the
 * real one hides what does not work: one gave a field that Orca's command never gives, the program that waited for it did nothing, and
 * its tests were green. So a stand-in prints a real answer, with other words in it; and what the real one never had, it cannot say.
 */
import { readFileSync } from 'node:fs'

const sample = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
export const CLAUDE = sample('claude.json')
export const CODEX = sample('codex.json')
export const ORCA = sample('orca.json')

/** What a person or an agent chose: any names can be in there. */
const FREE = ['input', 'tool_use_result', 'toolUseResult', 'env']
const kindOf = (value) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value)

/**
 * Where a made-up value has something that none of the real ones has: another field, or another kind of value in one.
 * @param {unknown} made @param {unknown[]} real the same place in each of the samples @returns {string[]} nothing where it could be real
 */
export function differences(made, real, at = '') {
  if (made === undefined || real.length === 0) return [] // of an empty list nobody knows what would stand in it
  const kinds = new Set(real.map(kindOf))
  if (!kinds.has(kindOf(made))) return [`${at || 'it'} is ${kindOf(made)}, and the real one has ${[...kinds].join(' or ')} there`]
  if (Array.isArray(made)) {
    const theirs = real.flatMap((one) => (Array.isArray(one) ? one : []))
    const alike = (one) => (one?.type === undefined ? theirs : theirs.filter(({ type }) => type === one.type))
    return made.flatMap((one, nth) => (theirs.length > 0 && alike(one).length === 0 ? [`${at}[${nth}]: the real one has nothing of the type ${one.type}`] : differences(one, alike(one), `${at}[${nth}]`)))
  }
  if (kindOf(made) !== 'object') return []
  const theirs = real.filter((one) => kindOf(one) === 'object')
  return Object.entries(made).flatMap(([name, value]) => {
    const there = theirs.filter((one) => name in one).map((one) => one[name])
    if (value === undefined || FREE.includes(name)) return []
    return there.length === 0 ? [`${at && `${at}.`}${name}: the real one has no such thing`] : differences(value, there, `${at && `${at}.`}${name}`)
  })
}

/** A real one, with these other words in it. */
export function filled(real, made) {
  if (kindOf(real) !== 'object' || kindOf(made) !== 'object') return made
  return { ...real, ...Object.fromEntries(Object.entries(made).map(([name, value]) => [name, FREE.includes(name) ? value : filled(real[name], value)])) }
}

/** @param {string} what @param {unknown} made @param {unknown[]} real @returns the first of the real ones, with this in it @throws when it says what the real one never says */
export function asReal(what, made, real) {
  if (real.length === 0) throw new Error(`${what}: there is no sample of that`)
  const other = differences(made, real)
  if (other.length > 0) throw new Error(`${what}, as no real one says it: ${other.join('; ')}`)
  return filled(real[0], made)
}

const saidByClaude = CLAUDE.runs.flatMap(({ lines }) => lines.map(({ said }) => said)).filter((said) => typeof said === 'object')

/** A line of Claude Code's output (`--output-format stream-json`), with all that stands in one. A result says whether it is an error. */
export function lineOfClaude(made) {
  const { type, subtype, is_error: isError } = made
  const real = saidByClaude.filter((one) => one.type === type && (subtype === undefined || one.subtype === subtype) && (type !== 'result' || one.is_error === (isError ?? false)))
  return asReal(`Claude: ${[type, subtype].filter(Boolean).join(' ')}`, made, real)
}

const saidByCodex = CODEX.runs.flatMap(({ lines }) => lines.map(({ said }) => said)).filter((said) => typeof said === 'object')
/** Steps that there is no sample of: it takes an account to search the web, and a second agent to speak with one. */
const NOT_SEEN = ['web_search', 'collab_tool_call']

/** A line of the output of `codex exec --json`, with all that stands in one. */
export function lineOfCodex(made) {
  const { type, item } = made
  if (NOT_SEEN.includes(item?.type)) return made
  return asReal(`Codex: ${[type, item?.type].filter(Boolean).join(' ')}`, made, saidByCodex.filter((one) => one.type === type && one.item?.type === item?.type))
}

const saidByOrca = ORCA.answers.filter(({ said }) => typeof said === 'object')

/** @param {string} name as it is called in orca.json @returns {any} all that the real one printed */
export function answerOfOrca(name) {
  return structuredClone((saidByOrca.find((one) => one.name === name) ?? (() => { throw new Error(`there is no sample of “${name}”`) })()).said)
}

/**
 * What Orca's command prints, or the runtime behind it says, with all that stands in such an answer: the real one that this fits, with these words in it.
 * @param {{ ok: true, result: unknown } | { ok: false, error: { code: string, message?: string, data?: unknown } }} made
 */
export function printedByOrca(made) {
  const real = saidByOrca.map(({ said }) => said).filter(({ ok }) => ok === made.ok)
  // Whichever code it has, a no looks the same; `data` is about what was asked for.
  if (!made.ok) return asReal('Orca: a no', { ...made, error: { message: made.error.code, ...made.error, data: undefined } }, real.filter(({ error }) => !error.data))
  const isEmpty = kindOf(made.result) === 'object' && Object.keys(made.result).length === 0
  if (isEmpty) return { ok: true, result: {} } // of a command of which nothing is read there may be no sample
  const others = real.map((one) => [one, differences(made.result, [one.result])])
  const fits = others.find(([, other]) => other.length === 0)
  if (fits) return filled(fits[0], made)
  const [, nearest] = others.toSorted(([, one], [, other]) => one.length - other.length)[0]
  throw new Error(`Orca, as no real one says it: ${JSON.stringify(made.result).slice(0, 200)}. The nearest one differs in: ${nearest.join('; ')}`)
}

const runIn = ({ runs }) => (name) => runs.find((one) => one.name === name) ?? (() => { throw new Error(`there is no sample of “${name}”`) })()
/** All of a real run: its lines, with the moment of each, what it said beside them, and how it ended. */
export const [runOfClaude, runOfCodex] = [CLAUDE, CODEX].map(runIn)
