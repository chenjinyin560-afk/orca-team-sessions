/** What the team server stores by itself, who may see that at first, and for how long everything stays: what administrators say of it. */
import { repositoryName } from '../host/repository.mjs'
import { oneOf, Refusal } from './http.mjs'

const MAX_KEEP_DAYS = 3_650

export function rulesFrom({ repositories, visibility, keepDays }) {
  if (!Array.isArray(repositories)) throw new Refusal(400, 'bad_input', 'repositories 不对')
  if (!Number.isInteger(keepDays) || keepDays < 0 || keepDays > MAX_KEEP_DAYS) throw new Refusal(400, 'bad_input', `天数要在 0 到 ${MAX_KEEP_DAYS} 之间，要一直留着就填 0`)
  return {
    repositories: [...new Set(repositories.map((one) => repositoryName(String(one))).filter(Boolean))],
    visibility: oneOf(visibility, ['private', 'team'], 'visibility'),
    keepDays
  }
}

/** What stands now, for whoever is told that somebody else has changed it. */
const NOW = {
  repositories: ({ repositories }) => `自动存哪些仓库，现在是${repositories.length > 0 ? ` ${repositories.join('、')}` : '一个都不存'}`,
  visibility: ({ visibility }) => `刚存上来时谁能看，现在是“${visibility === 'team' ? '全团队' : '只有本人'}”`,
  keepDays: ({ keepDays }) => `多少天没用就删，现在是${keepDays > 0 ? ` ${keepDays} 天` : '一直留着'}`
}

/**
 * What an administrator saves who had `before` on screen. Somebody else can have saved something since: what this one did not
 * change stays as it is `now`, and where both have changed the same, nothing is saved until this one has read that. A
 * panel from before does not say what it had on screen, and says all of it.
 */
export function rulesOver(now, { before, ...asked }) {
  if (!before) return rulesFrom(asked)
  const [seen, wanted] = [rulesFrom(before), rulesFrom(asked)]
  const isSame = (one, other, key) => String(one[key]) === String(other[key])
  const mine = Object.keys(NOW).filter((key) => !isSame(wanted, seen, key))
  const both = mine.filter((key) => !isSame(now, seen, key) && !isSame(now, wanted, key))
  if (both.length > 0) throw new Refusal(409, 'changed_meanwhile', `刚才别的管理员也改了：${both.map((key) => NOW[key](now)).join('；')}。你填的还在，看过再点一次保存，就按你的来`)
  return { ...now, ...Object.fromEntries(mine.map((key) => [key, wanted[key]])) }
}

export function inWords({ repositories, visibility, keepDays }) {
  const access = visibility === 'team' ? '全团队能看' : '内容只有本人能看，管理员还看得到标题、分支和在不在运行'
  const collecting = repositories.length === 0 ? '不自动集中任何仓库' : `${repositories.join('、')} 里的会话会存到团队服务器，刚存上来时${access}`
  return `${collecting}。${keepDays > 0 ? `服务器上的会话，${keepDays} 天没用就删除，共享的也一样` : '服务器上的会话一直留着'}`
}
