/** A teammate's message as it stands in the session: it says who wrote it. What the session's owner hands to it themselves has nobody's name (''). */
export const signed = (from, text) => (from ? `【${from}】${text}` : text)

/** Who wrote a message that was sent this way; null for anything else. */
export function signatureOf(message) {
  const [, name, words] = /^【([^】]+)】([\s\S]*)$/.exec(message) ?? []
  return name ? { name, words } : null
}

/** For a terminal, where a line break may count as Enter. */
export const onOneLine = (text) => text.replace(/\s*\n\s*/g, ' ')

/** Claude Code shows a long paste as this in its input box: one on a single line, as ours are, without a count of lines. Each has a number of its own. */
const PASTE = /^\[Pasted text #\d+\]$/
/** A box that is lower than its words shows their end; so much of it is no coincidence. */
const ENOUGH = 20
/** Nobody else's words begin with so many letters of a message, in which the name of its writer comes first. */
const FIRST = 4

/** Where a line is broken and how signs are drawn is the terminal's affair. Every message has letters, as it is signed. */
const lettersOf = (text) => text.replace(/[^\p{L}\p{N}]/gu, '')

/**
 * What stands in Claude Code's input box in the place of a long paste, when that is all there is; null for anything else. It
 * does not say what was pasted: whose it is, only the number tells, to whoever saw it come.
 * @param {string | null} box
 */
export function pasteSignIn(box) {
  const all = box?.trim() ?? ''
  return PASTE.test(all) ? all : null
}

/** Whether these words, as they are, are all that stands in Claude Code's input box. @param {string | null} box */
export function standsInBox(words, box) {
  if (!box) return false
  const [all, shown] = [words, box].map(lettersOf)
  return shown === all || (shown.length >= ENOUGH && all.endsWith(shown))
}

/**
 * Whether what stands in Claude Code's input box is a part of these words and nothing else: the beginning, when their last rows
 * were taken out, or any part of them in a box that is lower than they are. @param {string | null} box
 */
export function isPartOf(words, box) {
  const [all, shown] = [words, box ?? ''].map(lettersOf)
  return shown !== '' && (all.startsWith(shown) || (shown.length >= ENOUGH && all.includes(shown)))
}

/** Whether the box begins with these words, or with their first ones, whatever stands behind them. @param {string | null} box */
export function beginsWith(words, box) {
  const [all, shown] = [words, box ?? ''].map(lettersOf)
  return all !== '' && shown.startsWith(all.slice(0, FIRST))
}

/** Whether a line, such as that of a shell with its prompt, ends with these words, or with their end where they take more than one. */
export function standsBehind(words, line) {
  const [all, shown] = [words, line].map(lettersOf)
  return shown.endsWith(all) || (shown.length >= ENOUGH && all.endsWith(shown))
}

/** What Claude Code says of a draft that is put away, between the other signs of its status line: `◐ medium · /effort · draft stashed`, and before 2.1.333 `› stashed`. */
const STASHED = /(?:^|[·›❯>])\s*(?:draft )?stashed\s*(?:$|[·(])/i
/** Whether something that was in Claude Code's input box is put away, as its owner has done with Ctrl+S: it says so right over the box, or under it. @param {{ tail: string[] }} terminal see below */
export function hasPutAway({ tail: screen }) {
  const rules = screen.flatMap((line, at) => (/^\s*[─━]{8,}/.test(line) ? [at] : []))
  return rules.length > 1 && [...screen.slice(Math.max(0, rules.at(-2) - 3), rules.at(-2)), ...screen.slice(rules.at(-1) + 1)].some((line) => STASHED.test(line))
}

/**
 * What is in Claude Code's input box, the part between the last two long lines on its screen.
 * @param {{ tail: string[], draft?: string }} terminal what `orca terminal read --screen` says; Orca
 *   takes words that were typed but not sent out of the screen and gives them as `draft`
 * @returns {string | null} null when there is no such box: another program, a question, another view
 */
export function inputOnScreen({ tail: screen, draft = '' }) {
  const rules = screen.flatMap((line, at) => (/^\s*[─━]{8,}/.test(line) ? [at] : []))
  const box = rules.length > 1 ? screen.slice(rules.at(-2) + 1, rules.at(-1)).join('\n').trim() : ''
  return box.startsWith('❯') ? draft + box.slice(1).trim() : null
}
