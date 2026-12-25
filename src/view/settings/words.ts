/** The words of the settings: codes to pass on, and what can be done about a member. */
import type { GoesWith, Invitation, Member } from '../../protocol'

/** What the settings are called: who manages nobody finds no members there. */
export const settingsName = (isAdmin = false): string => (isAdmin ? '设置和成员' : '设置')

// ----- codes to pass on -----

export type CodeKind = 'self' | 'colleague' | 'relogin' | 'return'

/** Who came in by an invitation. */
export const cameIn = (joined: Invitation['joined']): string => (joined.length === 0 ? '还没有人用' : `进来了 ${joined.length} 人：${joined.map(({ name }) => name).join('、')}`)

const [HOUR, DAY] = [3_600_000, 86_400_000]
/** For how long something can still be used. */
export const stillFor = (until: number, now: number): string => (until - now > DAY ? `还能用 ${Math.ceil((until - now) / DAY)} 天` : `还能用 ${Math.max(1, Math.ceil((until - now) / HOUR))} 小时`)

// ----- one's computers -----

/** What stops when a computer is disconnected on which this person shares so many sessions. */
export const stopsThere = (shared: number): string => (shared > 0
  ? `你在那里共享的 ${shared} 个会话会停住：不再更新，同事也发不进消息。已经存到服务器的内容还在，同事照样能看。`
  : '那里没有你共享的会话。')

// ----- members -----

/** What an administrator does about a member. */
export type Deed = 'relogin' | 'promote' | 'demote' | 'remove' | 'return'

/** Who joined without connecting a computer is there all the same. */
export const isOnline = ({ leftAt, online, connected }: Member) => !leftAt && (online === true || connected > 0)

/** Not how many sessions they have: an administrator may open some of these at most, and is not to be told of the others. */
export function memberFacts(member: Member): string {
  const { isAdmin, leftAt, connected } = member
  const isThere = leftAt ? '已离开' : !isOnline(member) ? '不在线' : connected > 0 ? '在线' : '在线，没连电脑'
  return [isAdmin && '管理员', isThere].filter(Boolean).join(' · ')
}

/** What can be done about this member. `isMe`: by themselves. `canDemote`: a server from before takes it from nobody that they are an administrator. */
export function deedsFor({ leftAt, isAdmin }: Pick<Member, 'leftAt' | 'isAdmin'>, { isMe, canDemote }: { isMe: boolean; canDemote: boolean }): { deed: Deed; title: string }[] {
  if (leftAt) return [{ deed: 'return', title: '让他回来' }]
  const demoting = isAdmin && canDemote ? [{ deed: 'demote' as const, title: '取消管理员' }] : []
  if (isMe) return demoting
  return [{ deed: 'relogin', title: '重新登录码' }, ...(isAdmin ? demoting : [{ deed: 'promote' as const, title: '设为管理员' }]), { deed: 'remove', title: '移除' }]
}
/** Those that are asked about first; the others make a code to pass on, which does nothing until it is used. */
export const isAskedFirst = (deed: Deed): boolean => deed === 'promote' || deed === 'demote' || deed === 'remove'

type Asked = { title: string; button: string; doing: string; done: string; text: string; stay?: string }

/** What is asked before one of them is done. `invitations`: those that still let people in. `goes`: what is deleted with whoever is removed. */
export function questionFor(deed: Deed, member: Member, { isMe, invitations, goes = {} }: { isMe: boolean; invitations: Invitation[]; goes?: GoesWith }): Asked {
  const { name } = member
  if (deed === 'remove') return { title: `把 ${name} 移出团队？`, button: '移除', doing: '正在移除…', done: `${name} 已不能登录。`, text: leavingWords(name, goes) }
  if (deed === 'promote') return { title: `把 ${name} 设为管理员？`, button: '设为管理员', doing: '正在设置…', done: `${name} 现在是管理员。`, text: '管理员能邀请和移除成员、开关功能、看操作记录。以后可以随时取消。' }
  const theirs = madeBy(member, invitations).length
  const stays = theirs > 0 && `${isMe ? '你' : '他'}发出去的 ${theirs} 个邀请码还能用，不要的，在“还能用的邀请”里作废。`
  return {
    title: isMe ? '不再当管理员？' : `取消 ${name} 的管理员身份？`, button: '取消管理员', stay: '先不改', doing: '正在取消…', done: isMe ? '你不再是管理员。' : `${name} 不再是管理员。`,
    text: [`${isMe ? '你' : `${name} `}不能再邀请和移除成员、开关功能、看操作记录，马上生效。${isMe ? '你' : '他'}的会话不受影响。`, isMe && '以后要再当，得由别的管理员来设。', stays].filter(Boolean).join('')
  }
}

/** Why somebody stays an administrator: nobody else is one. */
export const ONLY_ADMIN = '你是唯一的管理员，取消以后没有人能邀请同事、管成员。先把另一位同事设为管理员。'
export const isOnlyAdmin = (id: string, members: Member[]): boolean => members.filter(({ isAdmin, leftAt }) => isAdmin && !leftAt).every((one) => one.id === id)

export const madeBy = ({ id }: Pick<Member, 'id'>, invitations: Invitation[]): Invitation[] => invitations.filter(({ by }) => by.id === id)

/** The one that this member came in by, if it still lets people in: they have it, and can come back by it under another name. */
export const wayInOf = ({ id }: Pick<Member, 'id'>, invitations: Invitation[]): Invitation | undefined => invitations.find(({ joined }) => joined.some((one) => one.id === id))

/** What goes from the server with whoever is removed: how much, and of nobody's what. */
function leavingWords(name: string, { sessions, bots, hasSubs, stillActs }: GoesWith): string {
  const counted = [sessions && `他共享的 ${sessions} 个会话`, bots && `${sessions ? '' : '他的 '}${bots} 个机器人`].filter(Boolean).join('、')
  return [
    `${name} 不能再登录。`, counted && `${counted}会一起删掉，找不回来。`, hasSubs && '他订的迭代通知也一起停掉、删掉。', sessions && '他自己电脑上的会话不受影响。',
    bots && '飞书里的应用还在，要停得去飞书后台。', stillActs && '群里能叫机器人动手的，请到飞书里把他移出群。'
  ].filter(Boolean).join('')
}
