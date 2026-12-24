/** Words about time. Nothing here is kept: they are made when a row is drawn, from the moment the server gave and the time it is now. */

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000]

/** How long ago, in a few words: 刚刚, 5 分钟前, 3 小时前, 2 天前. */
export function ago(at: number, now: number): string {
  const passed = now - at
  if (passed < MINUTE) return '刚刚'
  if (passed < HOUR) return `${Math.floor(passed / MINUTE)} 分钟前`
  if (passed < DAY) return `${Math.floor(passed / HOUR)} 小时前`
  return `${Math.floor(passed / DAY)} 天前`
}

export const DAYS = ['今天', '昨天', '最近 7 天', '更早'] as const
export type Day = typeof DAYS[number]

/** Which group of a list a moment falls into, by the calendar where this person is: yesterday begins at midnight. */
export function dayOf(at: number, now: number): Day {
  const today = new Date(now).setHours(0, 0, 0, 0)
  return at >= today ? '今天' : at >= today - DAY ? '昨天' : at >= today - 6 * DAY ? '最近 7 天' : '更早'
}

/** Within the last 30 days. */
export const isRecent = (at: number, now: number): boolean => at > now - 30 * DAY
