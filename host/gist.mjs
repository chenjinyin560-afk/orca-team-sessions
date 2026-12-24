/** What a list shows about a conversation besides its title, taken from its newest items; and what in it is nobody's words. */

const MAX_PREVIEW = 200
/** Claude Code writes this as if the person had, when they stop the agent. */
export const isInterruption = (text) => /^\[Request interrupted by user/.test(text)
/** What stands in the place of that wherever a conversation is shown. */
export const INTERRUPTED = '（到这里被打断了）'

/**
 * What a person or the agent said last, in full: it has to be clean before `previewOf` cuts it.
 * @param {object[]} items oldest first
 * @returns {{ from: 'person' | 'agent', text: string } | null}
 */
export function lastSaid(items) {
  for (const { kind, auto, blocks } of [...items].reverse()) {
    if (auto || kind === 'summary') continue
    const text = blocks.filter((block) => block.t === 'text').map((block) => block.text).join('\n').trim()
    if (text && !isInterruption(text)) return { from: kind === 'user' ? 'person' : 'agent', text }
  }
  return null
}

export function lastModel(items) {
  return items.findLast(({ kind }) => kind === 'assistant')?.model ?? ''
}

/** @param {(text: string) => string} readable makes the words fit to be shown */
export function previewOf(said, readable) {
  return said && { from: said.from, text: brief(readable(said.text), MAX_PREVIEW) }
}

export function brief(text, limit) {
  return text.replace(/\s+/g, ' ').trim().slice(0, limit)
}
