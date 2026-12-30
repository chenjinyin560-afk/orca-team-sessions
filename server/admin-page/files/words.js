/** Words about time, and about what a computer is. */

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000]
const two = (number) => String(number).padStart(2, '0')

export const midnight = () => new Date().setHours(0, 0, 0, 0)

/** 今天 10:40, 昨天 10:40, 12月21日 10:40. */
export function dayAndTime(at) {
  const on = new Date(at)
  const day = at >= midnight() ? '今天' : at >= midnight() - DAY ? '昨天' : `${on.getMonth() + 1}月${on.getDate()}日`
  return `${day} ${two(on.getHours())}:${two(on.getMinutes())}`
}

/** 10:40:07, for what comes one right after the other. */
export function toTheSecond(at) {
  const on = new Date(at)
  return [on.getHours(), on.getMinutes(), on.getSeconds()].map(two).join(':')
}

/** 刚刚, 5 分钟前, 3 小时前, and then the day. */
export function ago(at) {
  const passed = Date.now() - at
  if (passed < MINUTE) return '刚刚'
  if (passed < HOUR) return `${Math.floor(passed / MINUTE)} 分钟前`
  return at >= midnight() ? `${Math.floor(passed / HOUR)} 小时前` : dayAndTime(at)
}

/** `local` for the computer that an Orca runs on; else `ssh:…` or `wsl:…`. */
export const kindOfPlace = (place) => (place.startsWith('ssh') ? 'SSH' : place.startsWith('wsl') ? 'WSL' : '')
