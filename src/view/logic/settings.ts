/** The words of the settings: codes to pass on, what is stored by itself, and what can be done about a member. */
import type { Member, Rules } from '../../protocol'

/** What the settings are called: who manages nobody finds no members there. */
export const settingsName = (isAdmin = false): string => (isAdmin ? '设置和成员' : '设置')

// ----- codes to pass on -----

export type CodeKind = 'self' | 'colleague' | 'relogin' | 'return'

// ----- what is stored on the server by itself -----

/** What a member reads about it, who cannot change it. */
export function storedWords({ repositories, visibility, keepDays }: Rules): { lead: string; text: string; limit: string } {
  const limit = keepDays > 0 ? `服务器上的会话 ${keepDays} 天没用就删除，共享的也一样。` : ''
  if (repositories.length === 0) return { lead: '没有开。', text: '只有你共享的会话会存到服务器。', limit }
  const seenBy = visibility === 'private' ? '内容只有你自己能看，管理员看得到标题。' : '一存上来全团队就能看。'
  return { lead: '管理员开了。', text: `这些仓库里的会话会自动存到服务器：${repositories.join('、')}。${seenBy}`, limit }
}

/** What an administrator changed in the form and has not saved: only that, so that the rest follows what is saved. */
export type RulesDraft = { repositories?: string; visibility?: Rules['visibility']; keepDays?: string }

/** How what is changed in a draft is saved now. */
export const overOf = (draft: RulesDraft, saved: Rules | null): Partial<Rules> => (saved ? Object.fromEntries(Object.keys(draft).map((key) => [key, saved[key as keyof Rules]])) : {})

type RulesForm = {
  repositories: string
  visibility: Rules['visibility']
  keepDays: string
  isChanged: boolean
  /** Why it cannot be saved as it is. */
  problem: string
  /** The number of days after which sessions are deleted at once when this is saved; 0 when none are. */
  deletesAfter: number
  /** What saving sends; null while there is nothing to save or it cannot be. */
  toSave: Rules | null
}

export function rulesForm(saved: Rules, draft: RulesDraft): RulesForm {
  const before = { repositories: saved.repositories.join('\n'), visibility: saved.visibility, keepDays: String(saved.keepDays) }
  const { repositories, visibility, keepDays } = { ...before, ...draft }
  const listed = repositories.split('\n').map((line) => line.trim()).filter(Boolean)
  const days = Number(keepDays.trim() || 0)
  const isChanged = listed.join('\n') !== saved.repositories.join('\n') || visibility !== saved.visibility || days !== saved.keepDays
  const problem = Number.isInteger(days) && days >= 0 ? '' : '天数要填整数，例如 30；0 是一直留着'
  const deletesAfter = isChanged && !problem && days > 0 && (saved.keepDays === 0 || days < saved.keepDays) ? days : 0
  return { repositories, visibility, keepDays, isChanged, problem, deletesAfter, toSave: isChanged && !problem ? { repositories: listed, visibility, keepDays: days } : null }
}

// ----- one's computers -----

/** What stops when a computer is disconnected on which this person shares so many sessions. */
export const stopsThere = (shared: number): string => (shared > 0
  ? `你在那里共享的 ${shared} 个会话会停住：不再更新，同事也发不进消息。已经存到服务器的内容还在，同事照样能看。`
  : '那里没有你共享的会话。')

// ----- members -----

/** What an administrator does about a member. */
export type Deed = 'relogin' | 'promote' | 'remove' | 'return'

export const isOnline = ({ leftAt, connected }: Member) => !leftAt && connected > 0

/** Not how many sessions they have: an administrator may open some of these at most, and is not to be told of the others. */
export function memberFacts({ isAdmin, leftAt, connected }: Member): string {
  return [isAdmin && '管理员', leftAt ? '已离开' : connected > 0 ? '在线' : '不在线'].filter(Boolean).join(' · ')
}

/** What can be done about this member, each with what it leads to. */
export function deedsFor(member: Member): { deed: Deed; title: string; about: string }[] {
  const { name, leftAt, isAdmin } = member
  if (leftAt) {
    return [{ deed: 'return', title: '让他回来', about: `生成一个邀请码发给 ${name}，用了它才算回来。回来后先是普通成员，他自己的会话还归他管；他的机器人停着，要用由他自己打开。` }]
  }
  return [
    { deed: 'relogin', title: '重新登录码', about: '他换了电脑或登录丢了时用。用了之后，他原来的登录全部失效。' },
    ...(isAdmin ? [] : [{ deed: 'promote' as const, title: '设为管理员', about: '管理员能邀请和移除成员、改自动存到服务器的范围、看操作记录。设了以后这里不能取消。' }]),
    { deed: 'remove', title: '移除', about: `${name} 不能再登录。他的机器人会停掉。他共享的会话留着，原来看得到的人照样看得到。还没用掉的邀请码和重新登录码会一起作废，要重新发。` }
  ]
}

/** What the button says that does it. */
export function deedButton(deed: Deed | null, hasCode: boolean): { text: string; busy: string; danger: boolean } | null {
  if (deed === 'relogin') return { text: hasCode ? '再生成一个' : '生成重新登录码', busy: '正在生成…', danger: false }
  if (deed === 'return') return { text: hasCode ? '再生成一个' : '生成邀请码', busy: '正在生成…', danger: false }
  if (deed === 'promote') return { text: '设为管理员', busy: '正在设置…', danger: false }
  if (deed === 'remove') return { text: '移除', busy: '正在移除…', danger: true }
  return null
}
