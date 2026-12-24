/**
 * When an account will be used up, if it goes on as it did lately: an estimate, and it says so wherever it is shown. Where
 * the last hours tell nothing, as they were too few, too quiet or too uneven, there is none.
 */
export type Span = 'hours' | 'week' | 'month'
/** `used`: in percent, from `at` on. */
export type Point = { at: number; used: number; resetsAt: number | null }
/** `endsAt`: null where nothing can be said. `lasts`: it is not used up before it begins anew. */
export type Forecast = { endsAt: number | null; lasts: boolean }

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000]
/** How far to look back, and how much of that there has to be: a week is not to be told from one busy hour. */
const LOOK: Record<Span, { back: number; least: number }> = { hours: { back: 2 * HOUR, least: 20 * MINUTE }, week: { back: 2 * DAY, least: 12 * HOUR }, month: { back: 7 * DAY, least: 2 * DAY } }
/** Orca notes whole percents: less than this is no speed. */
const LEAST_USED = 3
/** One half of the time may be so many times as busy as the other. */
const EVEN = 4
/** Orca itself takes a drop like that for a new beginning. */
const DROP = 5
const NOTHING: Forecast = { endsAt: null, lasts: false }

/** @param points what was noted of the same account and span before, the oldest first: a number stands there only when it was another one. @param now what is known now */
export function forecast(points: Point[], now: Point, span: Span): Forecast {
  const { back, least } = LOOK[span]
  const known = sinceItBegan([...points.filter(({ at }) => at < now.at), now])
  const from = Math.max(known[0].at, now.at - back)
  const usedAt = (at: number) => known.findLast((point) => point.at <= at)!.used
  const [lasted, used] = [now.at - from, now.used - usedAt(from)]
  if (lasted < least || used < LEAST_USED) return NOTHING
  const middle = usedAt(from + lasted / 2)
  const [first, second] = [middle - usedAt(from), now.used - middle]
  if (second <= 0 || first > EVEN * second || second > EVEN * Math.max(first, 1)) return NOTHING
  const endsAt = now.at + (100 - now.used) * (lasted / used)
  return now.resetsAt !== null && endsAt >= now.resetsAt ? { endsAt: null, lasts: true } : { endsAt, lasts: false }
}

/** What was noted before it began anew says nothing about now. */
function sinceItBegan(points: Point[]): Point[] {
  const begins = points.findLastIndex(({ at, used }, nth) => {
    const before = points[nth - 1]
    return before !== undefined && (used < before.used - DROP || (before.resetsAt !== null && at >= before.resetsAt))
  })
  return points.slice(Math.max(begins, 0))
}

/** Below these it is worth a row though nobody can say when it ends; with an estimate, if it ends so soon. */
const LITTLE: Record<Span, number> = { hours: 15, week: 10, month: 5 }
const SOON: Record<Span, number> = { hours: 3 * HOUR, week: 2 * DAY, month: 3 * DAY }
/** Whoever has more than half is not told, however fast it goes. */
const PLENTY = 50

export function isShort(left: number, { endsAt, lasts }: Forecast, span: Span, now: number): boolean {
  if (left <= 0) return true
  if (lasts || left > PLENTY) return false
  return endsAt === null ? left <= LITTLE[span] : endsAt - now <= SOON[span]
}
