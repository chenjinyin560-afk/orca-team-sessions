/**
 * The key by which Claude Code sends what stands in its input box and that does nothing anywhere else: Enter also takes what is
 * chosen in a question of Claude's, and that is for its owner alone. While Claude is at work, it hears
 * the words at once, and not only at the end of the step, as with Enter; a command that runs is not stopped by that.
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { HAS_SEND_NOW, isBefore } from './claude-versions.mjs'

/**
 * Ctrl+X Ctrl+S, as numbers (CSI u). As the plain signs of these keys, Claude 2.1.358 lost them behind more than some 45 letters that came in
 * the same piece, on Windows and on Linux; like this they came through behind 20,000.
 */
export const SEND_NOW = '\x1b[120;5u\x1b[115;5u'
/**
 * Ctrl+S. It puts away what stands in the box, and Claude puts that there again once something else was sent. So whatever its owner is typing at
 * that moment is neither sent with somebody else's words nor lost. With an empty box it does nothing, unless something is put away already: that comes back.
 */
export const PUT_AWAY = '\x1b[115;5u'
/**
 * Brings back what is put away, in front of what its owner has typed since, all in one piece: a sign, so that there is something to take in any case; Ctrl+U, which takes all of the row; Ctrl+S,
 * which into an empty box brings back; Ctrl+Y, which puts what was taken behind it; and away with the sign. 60 of 60 with the real 2.1.358 for Windows. Only for a box with one row: with something left in it, Ctrl+S would put
 * that away in the place of what is there, and that would be gone.
 */
export const PUT_BACK = '·\x1b[117;5u\x1b[115;5u\x1b[121;5u\x7f'
/** Where one of these stands in what somebody has chosen for their keys, it may do something else for them, as putting the words away. */
const MAY_BE_CHANGED = /ctrl\s*\+\s*x|ctrl\s*\+\s*s|control\s*\+\s*[xs]|sendNow/i
const BACK_CHANGED = /(?:ctrl|control)\s*\+\s*[uy]\b/i

/**
 * Why nothing but Enter sends there. It also takes what is chosen in a question of Claude's, and Orca can press it seconds later than it was asked to:
 * so where Claude may ask its owner something, nothing is typed at all. `old`: this Claude does not have the key, or does not say which one it is;
 * `changed`: its owner has chosen something for these keys, or that cannot be read. '' where the key does it.
 * @param {{ version?: string, home?: string }} running the Claude that the words are for: `home`: the folder with its settings
 * @returns {Promise<'' | 'old' | 'changed'>}
 */
export async function whyOnlyEnter({ version, home }) {
  if (!version || !home || isBefore(version, HAS_SEND_NOW)) return 'old'
  return MAY_BE_CHANGED.test(await chosenKeys(home)) ? 'changed' : ''
}

/** @param {{ home?: string }} running @returns {Promise<string | null>} null where these keys may do something else */
export async function putBackKeysOf({ home }) {
  return home && !BACK_CHANGED.test(await chosenKeys(home)) ? PUT_BACK : null
}

const chosenKeys = (home) => readFile(path.join(home, 'keybindings.json'), 'utf8').catch((error) => (error.code === 'ENOENT' ? '' : 'sendNow ctrl+u'))
