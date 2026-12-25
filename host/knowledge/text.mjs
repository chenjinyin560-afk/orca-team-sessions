/**
 * What stands in an entry, and what a person or a program wrote, made fit to be compared: for the hooks, which have a
 * moment for it and nobody to ask. Nothing here is judged by what it means.
 */

/** Colours and the like that programs write for a terminal. */
const FOR_TERMINALS = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g
/** What looks like a tag, and those among them that agents take for a part of their own instructions, when they stand in what they are given. */
const TAGS = /<(\/?[a-zA-Z][\w:-]*(?:\s[^<>]*)?)>/g
const OF_INSTRUCTIONS = /^\/?(?:system|human|assistant|user|instruction|function|tool|command|antml|thinking|example)/i
/** Only then the letters in a “什么时候” are those of an error. */
const TELLS_ERROR = /看到|报|错|失败|提示|出现|返回|error|fail/i
const LEAST_SIGN = 8

/** On one line, in small letters, without colours. */
export const plain = (text) => String(text ?? '').replace(FOR_TERMINALS, '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * An entry is information for an agent, whoever wrote it: nothing in it may look like a part of the agent's own instructions. Any other
 * tag can be what the entry is about, as the `<where>` of a query: it stays, in brackets that make no tag.
 */
export const withoutTags = (text) => String(text ?? '').replace(TAGS, (_, tag) => (OF_INSTRUCTIONS.test(tag) ? ' ' : `＜${tag}＞`)).replace(/[ \t]+/g, ' ').trim()

/** The parts of a text that are no Chinese, as commands, messages of programs and names of files are. */
const latinIn = (text) => (text.match(/[\x20-\x7e]+/g) ?? []).map((part) => part.replace(/^[\s"'`.,:;()]+|[\s"'`.,:;(]+$/g, ''))

/**
 * What an error says word for word, as it stands in the “什么时候” of an entry: `看到 port 5433 already in use`. Several
 * words, or one that nothing else is called, as ECONNREFUSED.
 */
export function signsIn(when) {
  if (!TELLS_ERROR.test(when)) return []
  return latinIn(when).filter((part) => part.length >= LEAST_SIGN && (/\s/.test(part) || /[A-Z_]{6}/.test(part)))
}

/** The beginning of a text on one line, with a sign that there is more. */
export function shortened(text, most) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > most ? `${line.slice(0, most - 1).replace(/[\ud800-\udbff]$/, '')}…` : line
}
