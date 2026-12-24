/** A teammate's message as it stands in the session: it says who wrote it. */
export const signed = (from, text) => `【${from}】${text}`

/** Who wrote a message that was sent this way; null for anything else. */
export function signatureOf(message) {
  const [, name, words] = /^【([^】]+)】([\s\S]*)$/.exec(message) ?? []
  return name ? { name, words } : null
}

/** For a terminal, where a line break may count as Enter. */
export const onOneLine = (text) => text.replace(/\s*\n\s*/g, ' ')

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
