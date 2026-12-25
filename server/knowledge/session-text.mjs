/**
 * A session as an agent reads it from files: one for each day that something was said in it, all of it, and a short view
 * beside that, in which a line stands for each thing that was said or done. A session can go on for days and be as long
 * as a book: a day of it is what can be read in one go.
 *
 * Whatever is said stands behind a number, `#48213`, by which a place is named: the same number goes by it in both files,
 * and at the team server, which looks there whether a quote is what was said. So all that is shown goes through `shown`,
 * here and there.
 */
import { cleanAgain, cleanTextAgain, readablePaths } from '../../host/clean.mjs'
import { tellingIn } from '../../host/gist.mjs'

/** Of a result, its beginning and its end: what a program complains about stands at one of them. */
const [HEAD, TAIL] = [2_500, 2_500]
const [MOST_WORDS, MOST_LINE] = [20_000, 180]
/**
 * Letters large and small and digits in one long word: a key of some kind, which none of the rules knows by its beginning.
 * In a conversation it stays, as it may as well be the name of something. An agent that writes for the whole team has no use for it.
 */
const LIKE_A_KEY = /(?<![\w/+.-])(?=[\w+-]*[a-z])(?=[\w+-]*[A-Z])(?=[\w+-]*\d)[\w+-]{24,}={0,2}(?![\w/+-])/g

/** Somebody's own folder, on whichever system: a computer takes out its own before it sends anything, and a session can name that of another one. What follows it stays, as that is what one looks for in a repository. */
const OWN_FOLDER = /(?:(?<![\w/\\.~-])[A-Za-z]:[\\/]+Users|(?:(?<![\w/\\.~:-])|(?<=file:\/\/))(?:\/mnt\/[a-z])?\/(?:Users|home))[\\/]+[^\\/\s"'`<>|:*?]+/g
/** Any other place on a disk of Windows, by its whole path: only the end of it says something to others. */
const ON_A_DISK = /(?<![\w/\\.~-])[A-Za-z]:[\\/]+([^\s"'`<>|:*?]+)/g
const KEPT_PARTS = 4
const endOf = (_, rest) => `…/${rest.split(/[\\/]+/).filter(Boolean).slice(-KEPT_PARTS).join('/')}`

/** A session is here as it was said. What a tool was given can be known for a password by the name of its field alone, which is gone once all of that is one text. */
const withoutSecrets = (item) => cleanAgain(item).item
/** What an agent gets to read of a text that somebody shared: without passwords, and without the folders of their computer. */
export const shown = (text) => cleanTextAgain(readablePaths(String(text ?? ''))).replace(OWN_FOLDER, '~').replace(ON_A_DISK, endOf).replace(LIKE_A_KEY, '[像密钥，去掉了]')

const middleOut = (text, head, tail) => (text.length > head + tail + 200 ? `${text.slice(0, head)}\n…（中间 ${text.length - head - tail} 个字没有放进来）\n${text.slice(-tail)}` : text)
const whoIn = ({ kind, auto }) => (kind === 'assistant' ? 'AI' : kind === 'summary' ? '前面对话的摘要' : auto ? '程序' : '人')
const momentOf = ({ at }) => (Date.parse(at) ? new Date(at).toISOString().slice(11, 16) : '')
/** By the calendar in Greenwich: all computers say the same day. */
export const dayIn = ({ at }) => (Date.parse(at) ? new Date(at).toISOString().slice(0, 10) : '')
const oneLine = (text) => {
  const line = shown(text).replace(/\s+/g, ' ').trim()
  return line.length > MOST_LINE ? `${line.slice(0, MOST_LINE)}…` : line
}

/** What was run, or what the tool was given. */
const askedIn = ({ input }) => (typeof input.command === 'string' ? input.command : JSON.stringify(input, null, 1))

/** @param {(object & { seq: number })[]} items oldest first @returns {string} */
export function fullText(items) {
  return items.map(withoutSecrets).map((item) => [
    `## #${item.seq} ${whoIn(item)} ${momentOf(item)}`,
    ...item.blocks.map((block) => {
      if (block.t === 'text') return middleOut(shown(block.text), MOST_WORDS, TAIL)
      if (block.t === 'use') return `${typeof block.input.command === 'string' ? '命令' : '做'}（${block.name}）：\n${middleOut(shown(askedIn(block)), HEAD, TAIL)}`
      if (block.t === 'result') return `${block.error ? '报错' : '结果'}：\n${middleOut(shown(block.text), HEAD, TAIL)}`
      return '（图片，没有放进来）'
    })
  ].join('\n')).join('\n\n')
}

/** Results that went well are left out: what the agent made of them, it says next. */
export function shortText(items) {
  return items.map(withoutSecrets).flatMap(({ seq, blocks, ...item }) => blocks.flatMap((block) => {
    if (block.t === 'text') return [`#${seq} ${whoIn(item)}：${oneLine(block.text)}`]
    if (block.t === 'use') return [`#${seq} ${typeof block.input.command === 'string' ? '命令' : `做 ${block.name}`}：${oneLine(tellingIn(block.input))}`]
    return block.t === 'result' && block.error ? [`#${seq} 报错：${oneLine(block.text.slice(-600))}`] : []
  })).join('\n')
}

/** How many times a person spoke, not a program in their name. */
export const saidByPeople = (items) => items.filter((item) => whoIn(item) === '人' && item.blocks.some(({ t }) => t === 'text')).length

/** All words of one item, on one line, for looking whether a quote stands in it. */
export const wordsOf = (item) => onOneLine(withoutSecrets(item).blocks.map((block) => (block.t === 'use' ? `${askedIn(block)}\n${tellingIn(block.input)}` : block.text ?? '')).join('\n'))
export const onOneLine = (text) => shown(text).replace(/\s+/g, ' ').trim()
