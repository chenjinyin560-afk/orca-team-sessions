/**
 * What the samples in agent-sessions.mjs are made with. Every sample says the same: a person, the agent, what it thought, a
 * step with its result. What must never leave the computer has a mark (`never`), in every place that the agent's files have
 * for such a thing.
 */
import { appendFileSync, mkdirSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Stands wherever something is that must never leave the computer. */
export const never = (what) => `NEVER-${what}`
export const MARKS = /NEVER-[a-z-]+/g

/** Writes a file with its folder. */
export function put(file, text) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}
export function add(file, ...records) {
  mkdirSync(path.dirname(file), { recursive: true })
  appendFileSync(file, records.map((record) => `${JSON.stringify(record)}\n`).join(''))
}

/** For an agent of which it is not known how it notes that a chat was taken back: its file ends there again. @returns {() => void} */
export function endOf(...files) {
  const sizes = files.map((file) => statSync(file).size)
  return () => files.forEach((file, nth) => truncateSync(file, sizes[nth]))
}

/** One moment after the other, from a minute ago on. */
export function clock() {
  let at = Date.now() - 60_000
  return () => (at += 1_000)
}
export const iso = (time) => new Date(time).toISOString()

/**
 * What a test has an agent write.
 * @typedef {object} Writer
 * @property {(title: string) => void} [named] what the agent calls the session from its next answer on
 * @property {string} id what the session is called on the server
 * @property {(words: string) => void} person somebody says something
 * @property {(words: string) => void} agent the agent answers
 * @property {(words: string) => void} thinks what it thinks, before the next answer
 * @property {(name: string, input: object, output: string | null, failed?: boolean) => void} step `output`: null for one that is
 *   broken off, which only some samples can write: those of the agents whose results do not say of which step they are
 * @property {() => () => void} mark a place in the chat; what this gives takes the chat back to it. After that somebody says
 *   something first. `isNoted` of the sample says whether that is written as the agent does it
 */
/**
 * @typedef {object} Sample
 * @property {(places: { home: string, cwd: string, id?: string }) => Writer} begin the session, with nothing said in it yet. `id`: another one than it has by itself, for a second session in the same database
 * @property {boolean} [isNoted] whether it is known, from the agent's own source or Orca's, how it writes down that a chat was taken back. Without it, `mark` takes away what was written after it, as from a file that is written anew
 * @property {boolean} [isInDatabase] whether all of its sessions are in one database
 * @property {boolean} [hasSteps] whether Orca reads its steps, or ours does
 * @property {boolean} [hasResults] whether its file has what the steps gave
 * @property {boolean} [saysNoFailure] whether that is all, and nothing says that a step went wrong
 * @property {string} [model] the one that the sample is with
 * @property {boolean} [hasNoFolder] whether nothing says which folder it is in
 * @property {(places: { home: string }) => { secret: string, whose: string[] }} signIn writes down an account as this agent keeps it: a key, and what tells whose it is. Nobody may read any of that
 */

/** Most keep a token and whose it is in one file, as JSON, or as one value in each line. */
export function signIn(file, secret) {
  const whose = ['ann.private@example.com', 'user_01ABCDEF234567']
  const account = { access_token: secret, email: whose[0], userId: whose[1] }
  const line = { '.yml': (name, value) => `${name}: ${value}`, '.toml': (name, value) => `${name} = "${value}"` }[path.extname(file)]
  put(file, line ? Object.entries(account).map(([name, value]) => `${line(name, value)}\n`).join('') : JSON.stringify(account))
  return { secret, whose }
}
