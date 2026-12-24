/**
 * Why an agent's command gave no answer: from what it says itself to a sentence that anybody may read, and to what its owner
 * reads in their panel, with the very words of the command and with what they can do about it.
 */

/**
 * The first that fits counts. `is`: for whoever asked; 主人 is the owner of the session, who is named in its place where it is read.
 * @type {{ code: string, fits: RegExp, is: (name: string) => string, next: (name: string) => string }[]}
 */
const REASONS = [
  {
    code: 'signed_out', fits: /not logged in|please run \/login|authentication|invalid api key|fix external api key|oauth token|codex login|\b401\b/i,
    is: (name) => `主人电脑上的 ${name} 没有登录，或者登录过期了`, next: (name) => `在那台电脑的终端里运行一次 ${name}，登录好再送`
  },
  { code: 'limit', fits: /(?:usage|session|weekly|hour|rate|opus|fable|sonnet)[ _-]?limit|limit reached|(?:hit|reached) your|credit balance|quota|\b429\b/i, is: (name) => `主人的 ${name} 额度用完了`, next: () => '等额度恢复再送，或者换一个会话来答' },
  { code: 'no_model', fits: /issue with the selected model|model_not_found|model.{0,80}(?:not (?:exist|supported|found|available)|no access)/i, is: () => '这个会话用的模型现在用不了', next: () => '在那个会话里换一个模型，或者换一个会话来答' },
  { code: 'too_long', fits: /prompt is too long|context (?:window|length)|too many tokens/i, is: () => '这个会话太长，AI 一次读不下', next: () => '在那个会话里压缩一次（/compact），或者换一个会话来答' },
  { code: 'not_found', fits: /no conversation found|thread not loaded|no rollout found|session not found/i, is: (name) => `主人电脑上的 ${name} 找不到这个会话`, next: () => '在 Orca 里打开它看看还在不在，或者换一个会话来答' },
  { code: 'too_old', fits: /unknown (?:option|argument)|unexpected argument|unrecognized (?:option|argument|subcommand)/i, is: (name) => `主人电脑上的 ${name} 太旧，不会只看不改地答`, next: (name) => `把那台电脑上的 ${name} 更新一次` },
  { code: 'busy', fits: /overloaded|\b(?:500|502|503|529)\b|internal server error|connection error|stream (?:error|disconnected)|network|timed? ?out/i, is: (name) => `${name} 现在连不上，或者太忙`, next: () => '过几分钟再送' }
]
const MOST_WORDS = 300

/** `message`: for whoever asked. `detail`: for the owner alone. */
export class CopyError extends Error {
  constructor(code, message, detail = '') {
    super(message)
    this.code = code
    this.detail = detail
  }
}

/** It was ended. What it was at tells its owner whether it was at work, or never got to it. @param {object[]} lines what it wrote until then @param {string} beside */
export function tooSlow(name, limit, lines, beside) {
  const last = lines.map(({ item, message }) => item?.command ?? message?.content?.findLast?.(({ type }) => type === 'tool_use')?.input).findLast(Boolean)
  const was = last ? `最后在看的是：${typeof last === 'string' ? last : Object.values(last).join(' ')}` : lines.length > 1 ? '它在想，还没有开口' : '它一直没有动静，可能卡在启动上'
  const besides = beside.replace(/\s+/g, ' ').trim().slice(-MOST_WORDS)
  return new CopyError('too_slow', `主人的 ${name} 用了 ${Math.round(limit / 60_000)} 分钟还没有答完，停下了`, [
    `${was.slice(0, MOST_WORDS)}。`, ...(lines.length <= 1 && besides ? [`它旁边说的是：${besides}`] : []), '问得细一点再送，或者换一个会话来答。'
  ].join('\n'))
}

/** @param {'claude' | 'codex'} name @param {string} words what the command itself said, in its output or beside it @param {string} [end] how it ended, for one that said nothing */
export function notAnswered(name, words, end = '') {
  const plain = words.replace(/\x1b\[[\d;]*m/g, '')
  // Beside an error there can stand warnings, which are about something else.
  const errors = plain.split('\n').filter((line) => /^\s*error\b/i.test(line))
  const said = (errors.join(' ') || plain).replace(/\s+/g, ' ').trim().slice(0, MOST_WORDS)
  const reason = REASONS.find(({ fits }) => fits.test(said))
  const its = said ? `${name} 说：${said}` : `${name} 什么也没有说${end && `（${end}）`}`
  return new CopyError(reason?.code ?? 'failed', reason?.is(name) ?? '复制出来的那一份没有答成', reason ? `${its}\n${reason.next(name)}。` : its)
}
