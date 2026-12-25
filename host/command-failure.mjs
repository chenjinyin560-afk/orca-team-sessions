/**
 * How a command ended that did not do what it was asked, for a log or an error. A command can have on its line what a
 * person wrote into a session that is theirs alone, and can print that again. So of its line only the first words are
 * named, which say what was asked for, and of what it printed nothing but its code for why. The message of an error from
 * `execFile` has the whole line in it, and goes nowhere.
 */

/** What stands behind one of these, a person wrote, or it is a secret. */
const OF_PEOPLE = ['--text', '--body', '--subject', '--prompt']
export const hasWordsOfPeople = (words) => words.some((word) => OF_PEOPLE.includes(word))

/**
 * @param {string} program @param {string[]} words
 * @param {{ killed?: boolean, code?: unknown }} error as `execFile` fails: `code` is what it ended with, or why the system did not start it
 * @param {string} [why] see `codeIn`
 */
export function howItEnded(program, words, { killed, code }, why = '') {
  const asked = words.slice(0, 2).filter((word) => /^[a-z][a-z-]*$/.test(word))
  const end = killed ? '没有在时限内结束' : typeof code === 'number' ? `退出码 ${code}` : code ? `没能运行（${code}）` : '没有成'
  return `${[program, ...asked].join(' ')}：${end}${why && `，它说的是 ${why}`}`
}

/** Why Orca's command says no, in the one word that it has for that; '' where it has none. @param {string | undefined} said */
export function codeIn(said) {
  if (/unknown command/i.test(said ?? '')) return 'unknown command'
  try {
    const { code } = JSON.parse(said ?? '').error
    return /^[\w.-]{1,60}$/.test(code) ? code : ''
  } catch {
    return ''
  }
}
