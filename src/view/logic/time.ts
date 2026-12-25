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

/** How long something has gone on: 40 秒, 3 分 20 秒, 1 小时 5 分. */
export function lasting(from: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - from) / 1_000))
  const minutes = Math.floor(seconds / 60)
  return minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分` : minutes > 0 ? `${minutes} 分 ${seconds % 60} 秒` : `${seconds} 秒`
}

/** The day and the time themselves, for whoever points at words like “3 小时前”; as Orca writes them there (`formatAbsoluteDate`). */
export const inFull = (at: number): string => new Date(at).toLocaleString('zh-CN', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export const DAYS = ['今天', '昨天', '最近 7 天', '更早'] as const
export type Day = typeof DAYS[number]

/** Which group of a list a moment falls into, by the calendar where this person is: yesterday begins at midnight. */
export function dayOf(at: number, now: number): Day {
  const today = new Date(now).setHours(0, 0, 0, 0)
  return at >= today ? '今天' : at >= today - DAY ? '昨天' : at >= today - 6 * DAY ? '最近 7 天' : '更早'
}

/** The day alone, with its year where that is not this one: 11 月 20 日. */
export function dateOf(at: number, now: number): string {
  const [day, today] = [new Date(at), new Date(now)]
  return `${day.getFullYear() === today.getFullYear() ? '' : `${day.getFullYear()} 年 `}${day.getMonth() + 1} 月 ${day.getDate()} 日`
}

const isAfterToday = (at: number, now: number) => new Date(at).setHours(0, 0, 0, 0) > now

/** When it was, for what has to be looked up later, or when it will be: 今天 10:20, 昨天 9:05, 12月3日 17:40. */
export function atTime(at: number, now: number): string {
  const [day, then] = [isAfterToday(at, now) ? null : dayOf(at, now), new Date(at)]
  return `${day === '今天' || day === '昨天' ? day : `${then.getMonth() + 1}月${then.getDate()}日`} ${then.getHours()}:${String(then.getMinutes()).padStart(2, '0')}`
}
