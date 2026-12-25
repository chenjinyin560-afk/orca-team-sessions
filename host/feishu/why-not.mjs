/**
 * Why an agent's command gave no answer: from what it says itself to a sentence that anybody may read, and to what its owner
 * reads in their panel, with the very words of the command and with what they can do about it.
 */
import { refusedWith, troubleIn } from '../no-answer.mjs'

const [MOST_WORDS, IN_A_WHILE] = [300, '过几分钟再送']

/**
 * By the kind of trouble, see no-answer.mjs. `is`: for whoever asked; 主人 is the owner of the session, who is named in its place where it is read.
 * @type {Record<string, { is: (name: string) => string, next: (name: string) => string }>}
 */
const REASONS = {
  signed_out: { is: (name) => `主人电脑上的 ${name} 没有登录，或者登录过期了`, next: (name) => `在那台电脑的终端里运行一次 ${name}，登录好再送` },
  limit: { is: (name) => `主人的 ${name} 额度用完了`, next: () => '等额度恢复再送，或者换一个会话来答' },
  no_model: { is: () => '这个会话用的模型现在用不了', next: () => '在那个会话里换一个模型，或者换一个会话来答' },
  too_long: { is: () => '这个会话太长，AI 一次读不下', next: () => '在那个会话里压缩一次（/compact），或者换一个会话来答' },
  not_found: { is: (name) => `主人电脑上的 ${name} 找不到这个会话`, next: () => '在 Orca 里打开它看看还在不在，或者换一个会话来答' },
  too_old: { is: (name) => `主人电脑上的 ${name} 太旧，不会只看不改地答`, next: (name) => `把那台电脑上的 ${name} 更新一次` },
  busy: { is: (name) => `${name} 现在连不上，或者太忙`, next: () => IN_A_WHILE }
}
const NARROWER = '问得细一点再送，或者换一个会话来答。'

/** `message`: for whoever asked. For the owner alone: `detail`, with the very words of the command or with what it looked at; and `next`, only what they can do, which says nothing of the session. */
export class CopyError extends Error {
  constructor(code, message, detail = '', next = '') {
    super(message)
    Object.assign(this, { code, detail, next })
  }
}

/**
 * With which number its server refused it, by the words of a program: null where they name none, as it did not get as far as that. Of a server
 * that is too busy, Codex says only that.
 */
const statusIn = (said) => Number(/\b(?:status:? |rejected \()(\d{3})\b/.exec(said)?.[1]) || (/high demand|model is at capacity/i.test(said) ? 503 : null)

/** What Codex writes of a try: “Reconnecting... 2/5 (…)”, and once these are over, for as long as there is no way out: “Reconnecting... waiting for network (…)”. */
const RECONNECTING = /^Reconnecting\.\.\. (?:(\d+)\/\d+|waiting for network) \(([^]*)\)$/
/** When it tries next, it does not say: these are the longest pauses that were seen, of the one kind and of the other (test/real/codex.json). */
const [SOON, LATER] = [20_000, 65_000]

/**
 * An agent that gets no answer from its model tries again by itself, and writes a line for each try. Claude Code does that ten times in three
 * minutes (2.1.358, 2026-12-24: after 0.4, 1, 2, 4, 9, 18, 36, 71, 105 … seconds), Codex five times, and without a network for ever (0.180.0).
 * `status`: with which number its server refused it, null where it did not get as far as that. `nth`: which try that is; `wait`: in how many
 * milliseconds the next one comes.
 * @typedef {{ nth: number, status: number | null, wait: number }} Try
 * @param {any} line of its output @returns {Try | null}
 */
function tryIn({ type, subtype, attempt, error_status: status, retry_delay_ms: wait, message }) {
  if (type === 'system' && subtype === 'api_retry') return { nth: Number(attempt) || 1, status: Number.isInteger(status) ? status : null, wait: Number(wait) || 0 }
  const [, nth, said] = (type === 'error' && RECONNECTING.exec(message)) || []
  return said === undefined ? null : { nth: Number(nth) || 1, status: statusIn(said), wait: nth ? SOON : LATER }
}

/** Reads one line after the other. Codex counts from the beginning again when it takes another way, and in the end not at all: here each try is one more. @returns {(line: any) => Try | null} */
export function triesIn() {
  let last = 0
  return (line) => {
    const one = tryIn(line)
    if (one) one.nth = last = Math.max(one.nth, last + 1)
    return one
  }
}

/** The first two are within a second: often it gets through with the next, and nobody has to read of it. But some say nothing for a long time, and then have tried often already. */
const [FIRST_TOLD, LONG] = [3, 10_000]
/** Whether whoever asked is to hear of it. @param {Try} one @param {number} since for how long the agent is at it by now */
export const isWorthTelling = ({ nth, status }, since) => nth >= FIRST_TOLD || since >= LONG || status === 401

/** The try that it was at when it was ended, if nothing has come after that. What it says of itself, like that it takes another way, is nothing. */
function triedLast(lines) {
  const [read, isOfItself] = [triesIn(), ({ type, item }) => type === 'system' || item?.type === 'error']
  const tries = lines.map((line) => read(line))
  return tries[lines.findLastIndex((line, nth) => tries[nth] || !isOfItself(line))] ?? null
}

/** It was ended. What it was at tells its owner whether it was at work, or never got to it. @param {object[]} lines what it wrote until then @param {string} beside */
export function tooSlow(name, limit, lines, beside) {
  const time = `${Math.round(limit / 60_000)} 分钟`
  const tried = triedLast(lines)
  if (tried) {
    const next = tried.status === null ? '多半是那台电脑的代理没开，或者代理的端口变了。弄好以后再送' : tried.status === 401 ? REASONS.signed_out.next(name) : IN_A_WHILE
    return new CopyError('no_model_answer', `主人的 ${name} ${time}里试了 ${tried.nth} 次，${refusedWith(tried.status) || '模型那边没有回答'}，停下了`, `${next}。`, `${next}。`)
  }
  const last = lines.map(({ item, message }) => item?.command ?? message?.content?.findLast?.(({ type }) => type === 'tool_use')?.input).findLast(Boolean)
  const hasSpoken = Boolean(last) || lines.some(({ type, item }) => type === 'assistant' || (type === 'item.completed' && item?.type !== 'error'))
  const was = last ? `最后在看的是：${typeof last === 'string' ? last : Object.values(last).join(' ')}` : hasSpoken ? '它说了一半' : lines.length > 1 ? '它还没有开口：可能连不上模型，也可能在想' : '它一直没有动静，可能卡在启动上'
  const besides = beside.replace(/\s+/g, ' ').trim().slice(-MOST_WORDS)
  return new CopyError('too_slow', hasSpoken ? `主人的 ${name} 用了 ${time}还没有答完，停下了` : `主人的 ${name} ${time}没有动静，停下了，可能连不上模型`, [
    `${was.slice(0, MOST_WORDS)}。`, ...(lines.length <= 1 && besides ? [`它旁边说的是：${besides}`] : []), NARROWER
  ].join('\n'), NARROWER)
}

/** @param {'claude' | 'codex'} name @param {string} words what the command itself said, in its output or beside it @param {string} [end] how it ended, for one that said nothing */
export function notAnswered(name, words, end = '') {
  const plain = words.replace(/\x1b\[[\d;]*m/g, '')
  // Beside an error there can stand warnings, which are about something else.
  const errors = plain.split('\n').filter((line) => /^\s*error\b/i.test(line))
  const said = (errors.join(' ') || plain).replace(/\s+/g, ' ').trim().slice(0, MOST_WORDS)
  // Where its server said no, that is told in the words in which a try is told of; what its owner can do something about has better ones.
  const status = statusIn(said)
  const refused = status !== null && status !== 401 && refusedWith(status, said)
  const trouble = refused ? 'no_model_answer' : troubleIn(said)
  const reason = refused ? { is: () => `主人的 ${name} 现在答不了，${refused}`, next: () => (status === 403 ? '多半是那台电脑的代理出口不对。换一个出口再送' : IN_A_WHILE) } : trouble && REASONS[trouble]
  const its = said ? `${name} 说：${said}` : `${name} 什么也没有说${end && `（${end}）`}`
  return new CopyError(trouble ?? 'failed', reason?.is(name) ?? `主人的 ${name} 出错了`, reason ? `${its}\n${reason.next(name)}。` : its, reason ? `${reason.next(name)}。` : '')
}
