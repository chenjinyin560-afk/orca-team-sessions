/**
 * Why an agent's command gave no answer: from what it says itself to a sentence that anybody may read, and to what its owner
 * reads in their panel, with the very words of the command and with what they can do about it.
 */
import { refusedWith, troubleIn } from '../no-answer.mjs'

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
  busy: { is: (name) => `${name} 现在连不上，或者太忙`, next: () => '过几分钟再送' }
}
const MOST_WORDS = 300

/** `message`: for whoever asked. `detail`: for the owner alone. */
export class CopyError extends Error {
  constructor(code, message, detail = '') {
    super(message)
    this.code = code
    this.detail = detail
  }
}

/**
 * Claude Code that gets no answer from its model tries again by itself, ten times in three minutes, and writes a line for each try
 * (2.1.358, 2026-12-24: after 0.4, 1, 2, 4, 9, 18, 36, 71, 105 … seconds). `status`: with which number its server refused it, null
 * where it did not get as far as that; more it does not say. `nth`: which try that is; `wait`: in how many milliseconds.
 * @typedef {{ nth: number, status: number | null, wait: number }} Try
 * @param {any} line of its output @returns {Try | null}
 */
export function tryIn({ type, subtype, attempt, error_status: status, retry_delay_ms: wait }) {
  return type === 'system' && subtype === 'api_retry' ? { nth: Number(attempt) || 1, status: Number.isInteger(status) ? status : null, wait: Number(wait) || 0 } : null
}

/** The try that it was at when it was ended, if nothing has come after that. */
function triedLast(lines) {
  const last = lines.findLast((line) => line.type !== 'system' || tryIn(line))
  return last ? tryIn(last) : null
}

/** It was ended. What it was at tells its owner whether it was at work, or never got to it. @param {object[]} lines what it wrote until then @param {string} beside */
export function tooSlow(name, limit, lines, beside) {
  const time = `${Math.round(limit / 60_000)} 分钟`
  const tried = triedLast(lines)
  if (tried) {
    const next = tried.status === null ? '多半是那台电脑的代理没开，或者代理的端口变了。弄好以后再送' : tried.status === 401 ? REASONS.signed_out.next(name) : '过几分钟再送'
    return new CopyError('no_model_answer', `主人的 ${name} ${time}里试了 ${tried.nth} 次，${refusedWith(tried.status) || '模型那边没有回答'}，停下了`, `${next}。`)
  }
  const last = lines.map(({ item, message }) => item?.command ?? message?.content?.findLast?.(({ type }) => type === 'tool_use')?.input).findLast(Boolean)
  const hasSpoken = Boolean(last) || lines.some(({ type }) => type === 'assistant' || type === 'item.completed')
  const was = last ? `最后在看的是：${typeof last === 'string' ? last : Object.values(last).join(' ')}` : hasSpoken ? '它说了一半' : lines.length > 1 ? '它还没有开口：可能连不上模型，也可能在想' : '它一直没有动静，可能卡在启动上'
  const besides = beside.replace(/\s+/g, ' ').trim().slice(-MOST_WORDS)
  return new CopyError('too_slow', hasSpoken ? `主人的 ${name} 用了 ${time}还没有答完，停下了` : `主人的 ${name} ${time}没有动静，停下了，可能连不上模型`, [
    `${was.slice(0, MOST_WORDS)}。`, ...(lines.length <= 1 && besides ? [`它旁边说的是：${besides}`] : []), '问得细一点再送，或者换一个会话来答。'
  ].join('\n'))
}

/** @param {'claude' | 'codex'} name @param {string} words what the command itself said, in its output or beside it @param {string} [end] how it ended, for one that said nothing */
export function notAnswered(name, words, end = '') {
  const plain = words.replace(/\x1b\[[\d;]*m/g, '')
  // Beside an error there can stand warnings, which are about something else.
  const errors = plain.split('\n').filter((line) => /^\s*error\b/i.test(line))
  const said = (errors.join(' ') || plain).replace(/\s+/g, ' ').trim().slice(0, MOST_WORDS)
  const trouble = troubleIn(said)
  const reason = trouble && REASONS[trouble]
  const its = said ? `${name} 说：${said}` : `${name} 什么也没有说${end && `（${end}）`}`
  return new CopyError(trouble ?? 'failed', reason?.is(name) ?? '复制出来的那一份没有答成', reason ? `${its}\n${reason.next(name)}。` : its)
}
