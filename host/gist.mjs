/** What a list shows about a conversation besides its title, taken from its newest items; and what in it is nobody's words. */

export const MAX_PREVIEW = 200
/** How many of the last things that were said are told of one session. */
const LAST = 3
/** Claude Code writes this as if the person had, when they stop the agent. */
export const isInterruption = (text) => /^\[Request interrupted by user/.test(text)
/** What stands in the place of that wherever a conversation is shown. */
export const INTERRUPTED = '（到这里被打断了）'
/** The argument that says most about a step; on one line, a command says more than its description. `input` is the only one of a tool that takes a text and no names, see `codex-conversation.mjs`. Other agents write the same words in ways of their own: `CommandLine`, `filePath`. */
const TELLING = [
  'command', 'commandline', 'cmd', 'filepath', 'targetfile', 'absolutepath', 'directorypath', 'searchpath', 'path', 'pattern', 'query', 'url', 'description', 'prompt', 'skill', 'input'
]

/**
 * What a person or the agent said last, in full: it has to be clean before `previewOf` cuts it. `failed`: it is why the agent
 * gave no answer, see conversation.mjs, and nothing has come after it.
 * @param {object[]} items oldest first
 */
export function lastSaid(items) {
  for (const item of [...items].reverse()) {
    const said = saidIn(item)
    if (said) return { ...said, ...(item.failed && item === items.at(-1) && { failed: true }) }
  }
  return null
}

/** What a person said first and what the two of them said last, each in full, too. @param {object[]} beginning @param {object[]} end items, the oldest first */
export const saidAtEnds = (beginning, end) => ({
  first: beginning.map(saidIn).find((said) => said?.from === 'person')?.text ?? null,
  last: end.flatMap((item) => saidIn(item) ?? []).slice(-LAST)
})

/** What a person or the agent says in one item; null where neither of them does. @returns {{ from: 'person' | 'agent', text: string } | null} */
function saidIn({ kind, auto, blocks }) {
  if (auto || kind === 'summary') return null
  const text = blocks.filter((block) => block.t === 'text').map((block) => block.text).join('\n').trim()
  return text && !isInterruption(text) ? { from: kind === 'user' ? 'person' : 'agent', text } : null
}

export function lastModel(items) {
  return items.findLast(({ kind, failed }) => kind === 'assistant' && !failed)?.model ?? ''
}

/** @param {(text: string) => string} readable makes the words fit to be shown */
export function previewOf(said, readable) {
  return said && { from: said.from, text: brief(readable(said.text), MAX_PREVIEW), ...(said.failed && { failed: true }), ...(said.resetsAt && { resetsAt: said.resetsAt }), ...(said.retry && { retry: said.retry }) }
}

/**
 * What a step is about, in full, as its arguments say it; empty where none of them tells.
 * @param {Record<string, unknown>} input
 */
export function tellingIn(input) {
  const given = new Map(Object.entries(input).filter(([, value]) => typeof value === 'string').map(([name, value]) => [name.toLowerCase().replaceAll('_', ''), value]))
  return String(given.get(TELLING.find((one) => given.has(one)) ?? '') ?? '')
}

/** The first `limit` characters of a text, and never half of one, as most emoji take two places. */
export const firstOf = (text, limit) => text.slice(0, limit).replace(/[\ud800-\udbff]$/, '')

export function brief(text, limit) {
  return firstOf(text.replace(/\s+/g, ' ').trim(), limit)
}
