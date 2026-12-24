/** A teammate's message as it stands in the session: it says who wrote it. What the session's owner hands to it themselves has nobody's name (''). */
export const signed = (from, text) => (from ? `【${from}】${text}` : text)

/** Who wrote a message that was sent this way; null for anything else. */
export function signatureOf(message) {
  const [, name, words] = /^【([^】]+)】([\s\S]*)$/.exec(message) ?? []
  return name ? { name, words } : null
}

/** For a terminal, where a line break may count as Enter. */
export const onOneLine = (text) => text.replace(/\s*\n\s*/g, ' ')

/** Claude Code shows a long paste as this in its input box. */
const PASTE = /^\[Pasted text #\d+(?: \+\d+ lines?)?\]$/
/** A box that is lower than its words shows their end; so much of it is no coincidence. */
const ENOUGH = 20

/** Where a line is broken and how signs are drawn is the terminal's affair. Every message has letters, as it is signed. */
const lettersOf = (text) => text.replace(/[^\p{L}\p{N}]/gu, '')

/** Whether these words are all that stands in Claude Code's input box. @param {string | null} box */
export function standsInBox(words, box) {
  if (!box) return false
  const [all, shown] = [words, box].map(lettersOf)
  return PASTE.test(box.trim()) || shown === all || (shown.length >= ENOUGH && all.endsWith(shown))
}

/** Whether a line, such as that of a shell with its prompt, ends with these words, or with their end where they take more than one. */
export function standsBehind(words, line) {
  const [all, shown] = [words, line].map(lettersOf)
  return shown.endsWith(all) || (shown.length >= ENOUGH && all.endsWith(shown))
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
