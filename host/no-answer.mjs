/**
 * Why an agent gave no answer, as far as the words tell in which its own program says so: which kind of trouble it is, and
 * in words that anybody may read, wherever a conversation is shown.
 */

/** Which kind of trouble it is, by what stands in those words; the first that fits counts. */
const KINDS = [
  ['signed_out', /not logged in|please run \/login|failed to authenticate|authentication|invalid api key|fix external api key|oauth token|codex login|\b401\b/i],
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
  ['blocked', /cloudflare|attention required|unsupported_country|not (?:available|supported) in your (?:country|region)/i],
  ['unreachable', /ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|unable to connect|connection (?:error|closed|reset)|socket hang up|fetch failed|request timed out|network error|certificate/i]
]
/** The provider is short of something itself: nobody has used up anything. */
const NOT_THEIR_LIMIT = /not your usage limit|temporar|request rejected/i
/** What there are words of our own for. Of anything else, the agent's own say it best. */
const TOLD = {
  signed_out: { is: '没有登录，或者登录过期了', next: '在 Orca 里打开这个会话，重新登录，再发一次' },
  limit: { is: '额度用完了', next: '等恢复了再发一次；着急的话，在 Orca 里给它换一个账号或者模型' },
  refused: { is: '连不上它的服务器，连接被拒绝', next: '多半是代理软件没开，或者代理的端口变了。开好以后再发一次' },
  blocked: { is: '它的服务器不让现在这个网络用', next: '多半是代理的出口不对。换一个出口再发一次' },
  unreachable: { is: '连不上它的服务器', next: '检查一下网络和代理，好了以后再发一次' },
  no_model: { is: '这个会话用的模型现在用不了', next: '在 Orca 里打开这个会话，换一个模型，再发一次' }
}

/**
 * @typedef {{ why: string | null, resetsAt: number | null }} NoAnswer `why`: null where only its own words tell.
 *   `resetsAt`: from when on there is something to use again, where they say so
 * @param {string} said the agent's own words @param {number} at when it said them
 * @returns {NoAnswer}
 */
export function noAnswerIn(said, at) {
  const why = ON_THE_WAY.find(([, fits]) => fits.test(said))?.[0] ?? (NOT_THEIR_LIMIT.test(said) ? undefined : troubleIn(said))
  return { why: why && why in TOLD ? why : null, resetsAt: why === 'limit' ? resetIn(said, at) : null }
}

/** What it is, and what its owner can do about it, each without its end; null where only the agent's own words tell. */
export const wordsFor = ({ why }) => (why ? TOLD[why] ?? null : null)

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** “resets 3am (America/New_York)”, “resets Dec 29, 4:30pm (Asia/Shanghai)”. */
const RESETS = /resets\s+(?:at\s+)?(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*\(([\w/+-]+)\)/i
/** An older one: “usage limit reached|1766012400”. */
const RESETS_AT = /limit reached\|(\d{10})\b/i
const DAY = 86_400_000

/** The next time after `at` that the clock there shows what is said. null: it is not said, or not where. */
function resetIn(said, at) {
  const seconds = RESETS_AT.exec(said)?.[1]
  if (seconds) return Number(seconds) * 1_000
  const [, month, day, hour, minute = '0', half, zone] = RESETS.exec(said) ?? []
  if (!zone || !Number.isFinite(at)) return null
  try {
    const there = new Date(at + aheadIn(zone, at))
    const time = (Number(hour) % 12 + (half.toLowerCase() === 'pm' ? 12 : 0)) * 3_600_000 + Number(minute) * 60_000
    if (!month) {
      const today = startOf(there.getUTCFullYear(), there.getUTCMonth(), there.getUTCDate()) + time
      return [today, today + DAY].map((one) => momentIn(zone, one)).find((one) => one > at) ?? null
    }
    const nth = MONTHS.indexOf(month.toLowerCase())
    if (nth === -1) return null
    const year = there.getUTCFullYear()
    return [year, year + 1].map((one) => momentIn(zone, startOf(one, nth, Number(day)) + time)).find((one) => one > at - DAY) ?? null
  } catch {
    return null // no such place
  }
}

const startOf = (year, month, day) => Date.UTC(year, month, day)
/** By how much the clocks there are ahead of UTC at a moment. */
function aheadIn(zone, at) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at)
  const of = (type) => Number(parts.find((part) => part.type === type).value)
  return Date.UTC(of('year'), of('month') - 1, of('day'), of('hour'), of('minute'), of('second')) - Math.floor(at / 1_000) * 1_000
}
/** When the clocks there show what a clock of UTC shows at `shown`. Asked twice, as they can be put forward or back in between. */
const momentIn = (zone, shown) => shown - aheadIn(zone, shown - aheadIn(zone, shown))
