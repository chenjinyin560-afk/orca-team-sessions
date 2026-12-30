/**
 * Why an agent gave no answer, as far as the words tell in which its own program says so: which kind of trouble it is, and
 * in words that anybody may read, wherever a conversation is shown.
 */

/** Which kind of trouble it is, by what stands in those words; the first that fits counts. */
const KINDS = [
  ['signed_out', /(?:not|n['’]t) (?:logged|signed) in|please run \/login|failed to authenticate|authentication|invalid api key|fix external api key|oauth token|codex login|\b401\b/i],
  ['limit', /(?:usage|session|weekly|hour|rate|opus|fable|sonnet)[ _-]?limit|limit reached|(?:hit|reached) your|credit balance|quota|\b429\b/i],
  ['no_model', /issue with the selected model|model_not_found|model.{0,80}(?:not (?:exist|supported|found|available)|no access)/i],
  ['too_long', /prompt is too long|context (?:window|length)|too many tokens/i],
  ['not_found', /no conversation found|thread not loaded|no rollout found|session not found/i],
  ['too_old', /unknown (?:option|argument)|unexpected argument|unrecognized (?:option|argument|subcommand)/i],
  ['busy', /overloaded|\b(?:500|502|503|529)\b|internal server error|connection error|stream (?:error|disconnected)|network|timed? ?out/i]
]

/** @param {string} said @returns {string | undefined} nothing for what nobody has thought of */
export const troubleIn = (said) => KINDS.find(([, fits]) => fits.test(said))?.[0]

/** Of a request that did not get through, how far it came. These count before the others: what stands in the way can speak of signing in, too. */
const ON_THE_WAY = [
  ['refused', /ECONNREFUSED|connection refused/i],
  ['blocked', /cloudflare|attention required|unsupported_country|territory not supported|not (?:available|supported) in your (?:country|region)/i],
  ['unreachable', /ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|unable to connect|connection (?:error|closed|reset)|socket hang up|fetch failed|error sending request|stream (?:error|disconnected)|request timed out|network error|certificate/i]
]
/** So much at once is too much for its server: nobody has used up anything. With a key, that is said by a rate limit, which sounds like the other. */
const SLOWED = /not your usage limit|too many requests|rejected \(429\)|exceed your (?:account|organization)\S{0,2} rate limit|rate limit reached for/i
/** Nor here, where the provider is short of something itself. */
const NOT_THEIR_LIMIT = /temporar|request rejected/i
/** What there are words of our own for. Of anything else, the agent's own say it best. `mostly`: what it is that is in the way, where that is mostly the same. `passes`: by itself, and nobody can do anything about it. */
const TOLD = {
  signed_out: { is: '没有登录，或者登录过期了', next: '在 Orca 里打开这个会话，重新登录，再发一次' },
  limit: { is: '额度用完了', next: '等恢复了再发一次；着急的话，在 Orca 里给它换一个账号或者模型' },
  refused: { is: '连不上它的服务器，连接被拒绝', mostly: '多半是代理软件没开，或者代理的端口变了', next: '开好以后再发一次' },
  blocked: { is: '它的服务器不让现在这个网络用', mostly: '多半是代理的出口不对', next: '换一个出口再发一次' },
  unreachable: { is: '连不上它的服务器', next: '检查一下网络和代理，好了以后再发一次' },
  slowed: { is: '它的服务器暂时限流了', next: '过几分钟再发一次', passes: true },
  no_model: { is: '这个会话用的模型现在用不了', next: '在 Orca 里打开这个会话，换一个模型，再发一次' }
}

/**
 * @typedef {{ why: string | null, resetsAt: number | null }} NoAnswer `why`: null where only its own words tell.
 *   `resetsAt`: from when on there is something to use again, where they say so
 * @param {string} said the agent's own words @param {number} at when it said them
 * @param {{ resetsAt?: number }} [known] what else is known of it, as `failedItem` marks it
 * @returns {NoAnswer}
 */
export function noAnswerIn(said, at, { resetsAt } = {}) {
  const why = ON_THE_WAY.find(([, fits]) => fits.test(said))?.[0] ?? (SLOWED.test(said) ? 'slowed' : NOT_THEIR_LIMIT.test(said) ? undefined : troubleIn(said))
  return { why: why && why in TOLD ? why : null, resetsAt: why === 'limit' ? resetsAt ?? resetIn(said, at) : null }
}

/**
 * The same sentence wherever it is read: what it is, and what helps, each without its end; null where only the agent's own words tell.
 * @param {NoAnswer} one
 * @param {{ now: number, clock: (at: number, now: number) => string, owner?: string, isTrying?: boolean }} reader `clock`: how a time is written there.
 *   `owner`: whose session it is, '' for their own: they can do something about it, anybody else waits until they have.
 *   `isTrying`: the agent goes on by itself as soon as it gets through, and whoever said it once more would say it twice
 */
export function wordsFor({ why, resetsAt }, { now, clock, owner = '', isTrying = false }) {
  const told = why ? TOLD[why] : undefined
  if (!told) return null
  if (told.passes) return { is: told.is, next: isTrying ? '它自己接着答，不用再发' : told.next }
  const [mostly, then] = [told.mostly && !owner ? `${told.mostly}。` : '', isTrying ? '它自己接着答，不用再发' : '再发一次']
  if (resetsAt !== null && resetsAt <= now) return { is: `${told.is}，${clock(resetsAt, now)} 已经恢复`, next: '现在再发一次就行' }
  if (resetsAt !== null) return { is: `${told.is}，${clock(resetsAt, now)} 恢复`, next: owner ? '等恢复了再发一次' : told.next }
  if (owner) return { is: told.is, next: `要等 ${owner} 在自己的电脑上弄好，${then}` }
  return { is: told.is, next: `${mostly}${isTrying ? `弄好以后${then}` : told.next}` }
}

/**
 * What is in the way, where the program says no more than with which number its server refused it: '' where nobody can tell by that.
 * One that has used up what it may use is not tried again, so 429 is not that.
 * @param {number | null} status null: its server was not reached at all @param {string} [said] its words, where it has any
 */
export function refusedWith(status, said = '') {
  if (ON_THE_WAY.find(([why]) => why === 'blocked')[1].test(said)) return TOLD.blocked.is
  if (status === null) return TOLD.unreachable.is
  if (status === 401) return TOLD.signed_out.is // of a key that is over: with it, Claude Code tries as often as with anything else
  if (status === 429) return TOLD.slowed.is
  return status >= 500 ? '它的服务器太忙，或者出错了' : ''
}

/**
 * Why there is no answer to what was said, if this item says that, for somebody who does not see the conversation. `is`: in one line that anybody may
 * read; null where only the agent's own words tell. Those, `its`, can name an address, a company or an account: they are for the owner alone.
 * @returns {{ is: string | null, its: string } | null}
 */
export function reasonIn({ at, blocks, failed }, reader) {
  if (!failed) return null
  const its = blocks.map(({ text = '' }) => text).join('\n')
  return { is: wordsFor(noAnswerIn(its, Date.parse(at), failed), reader)?.is ?? null, its }
}

/** By which an error can name the account: that is nobody else's, whichever account it is. */
const ACCOUNT = [[/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '（账号）'], [/\b(?:org|user|acct|account)[-_][A-Za-z0-9][\w-]{7,}|\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '（编号）']]

export const withoutAccount = (said) => ACCOUNT.reduce((left, [name, instead]) => left.replace(name, instead), said.trim())

/**
 * Why there is no answer, as an item of the conversation, see conversation.mjs. It is made on the computer where that was said:
 * a time without a place is by the clock there. @param {{ id: string, at: string, said: string, error?: unknown }} one `error`: the program's own word for it
 */
export function failedItem({ id, at, said, error, ...more }) {
  const resetsAt = resetIn(said, Date.parse(at), { isHere: true })
  return { id, kind: 'assistant', at, blocks: [{ t: 'text', text: withoutAccount(said) }], ...more, failed: { ...(typeof error === 'string' && { error }), ...(resetsAt !== null && { resetsAt }) } }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** “resets 3am (America/New_York)”, “resets Dec 29, 4:30pm (Asia/Shanghai)”; and of Codex, “try again at 5:41 AM”, “try again at Dec 29th, 2026 5:41 PM”. */
const RESETS = /(?:resets|try again at)\s+(?:at\s+)?(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:(\d{4}),?\s+)?(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b(?:\s*\(([\w/+-]+)\))?/i
/** An older one: “usage limit reached|1766012400”. */
const RESETS_AT = /limit reached\|(\d{10})\b/i
const DAY = 86_400_000

/** The next time after `at` that the clock there shows what is said. null: it is not said, or not where, unless that is here. */
function resetIn(said, at, { isHere = false } = {}) {
  const seconds = RESETS_AT.exec(said)?.[1]
  if (seconds) return Number(seconds) * 1_000
  const [, month, day, itsYear, hour, minute = '0', half, zone] = RESETS.exec(said) ?? []
  if (!hour || (!zone && !isHere) || !Number.isFinite(at)) return null
  try {
    const there = new Date(at + aheadIn(zone, at))
    const time = (Number(hour) % 12 + (half.toLowerCase() === 'pm' ? 12 : 0)) * 3_600_000 + Number(minute) * 60_000
    if (!month) {
      const today = startOf(there.getUTCFullYear(), there.getUTCMonth(), there.getUTCDate()) + time
      return [today, today + DAY].map((one) => momentIn(zone, one)).find((one) => one > at) ?? null
    }
    const nth = MONTHS.indexOf(month.toLowerCase())
    if (nth === -1) return null
    const year = Number(itsYear ?? there.getUTCFullYear())
    return [year, year + 1].map((one) => momentIn(zone, startOf(one, nth, Number(day)) + time)).find((one) => one > at - DAY) ?? null
  } catch {
    return null // no such place
  }
}

const startOf = (year, month, day) => Date.UTC(year, month, day)
/** By how much the clocks there are ahead of UTC at a moment. @param {string | undefined} zone undefined: here */
function aheadIn(zone, at) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at)
  const of = (type) => Number(parts.find((part) => part.type === type).value)
  return Date.UTC(of('year'), of('month') - 1, of('day'), of('hour'), of('minute'), of('second')) - Math.floor(at / 1_000) * 1_000
}
/** When the clocks there show what a clock of UTC shows at `shown`. Asked twice, as they can be put forward or back in between. */
const momentIn = (zone, shown) => shown - aheadIn(zone, shown - aheadIn(zone, shown))
