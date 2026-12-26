/** What an error says of itself, for whoever has to find out why it was. */
import { ServerError } from '../link.mjs'

/** Codes that say nothing, as everything can be behind them. */
const SAYS_NOTHING = ['failed', 'error', undefined]
/**
 * A sentence of another program, in English: what is not in English in it, is what somebody called something. Our own begin
 * with what was done, or with the command and `：`.
 */
const OF_ANOTHER = /^(?![\x20-\x7e]+：)[A-Za-z][\x21-\x7e]*(?: [\x21-\x7e]+){2}/
const plain = (message) => (OF_ANOTHER.test(message) ? message.replace(/[^\x00-\x7f]+/g, '〈…〉') : message)
const words = (...parts) => parts.filter((part) => ['string', 'number'].includes(typeof part) && part !== '').join(' ')

/**
 * Where the server or the system has a code for it, that is enough: their sentences can name a colleague, a session or a file.
 * Any other goes on with what it says, and `wordsForReport` takes out what is not to leave this computer.
 * @param {any} error whatever was thrown
 */
export function whyOf(error) {
  if (error === null || typeof error !== 'object') return String(error)
  const { name, code, status, reason, syscall, message, cause } = error
  if (error instanceof ServerError) return words(code, status || '', reason, cause?.code, SAYS_NOTHING.includes(code) ? message : '')
  if (syscall) return words(syscall, code)
  const inner = cause?.code && cause.code !== code ? `（${cause.code}）` : ''
  return `${words(name === 'Error' ? '' : name, code, typeof message === 'string' ? plain(message) : '')}${inner}`
}

/**
 * Writes into the log that something went wrong: `what` did, and what the error says of it. The log of this computer gets
 * the same line as ever. What is told to the team's server besides has the kind of error, and where in the program it was.
 * @param {(line: string, about?: import('./reports.mjs').About) => void} log
 * @param {string} what in one sentence, without a title, a name or a path in it
 * @param {any} error
 * @param {Pick<import('./reports.mjs').About, 'code' | 'level'>} [how]
 */
export const wentWrong = (log, what, error, how) => log(`${what}：${error?.message ?? error}`, { ...how, what, error })

/**
 * A line of the log, beside which more is known than it says: see `About`. The log of this computer gets the line, and the
 * team's server gets `about.what` in its place, where the line has something in it that is not to leave this computer.
 * @param {(line: string, about?: import('./reports.mjs').About) => void} log @param {string} line @param {import('./reports.mjs').About} [about]
 */
export const logged = (log, line, about) => log(line, about)
