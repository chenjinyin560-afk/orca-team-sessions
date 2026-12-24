/** With whom a session of one's own is shared, and who of them may write into it: the words of its row and of its page. */
import type { Session } from '../../protocol'
import { unsharedIn } from '../../unshared'
import { named } from './people'
import type { Rec } from './records'

/** Of one's own session that is on another computer and not on the server: which way comes what is said in it, once it is opened. '' of every other one. */
export const passedOnWords = ({ id, ownId }: Pick<Rec, 'id' | 'ownId'>): string => (!id && unsharedIn(ownId ?? '')?.hostId ? '这个会话没有共享，内容经过团队服务器转一下，不保存' : '')

/** How many colleagues see what is said in a session of one's own: 3 个人; '' for nobody. @param people the team, empty while that is not known */
export function seenByMany({ id, ownerId, visibility, grants }: Pick<Rec, 'id' | 'ownerId' | 'visibility' | 'grants'>, people: { id: string }[]): string {
  if (!id || visibility === 'private') return ''
  if (visibility === 'team' && people.length === 0) return '全团队'
  const others = people.filter((one) => one.id !== ownerId).length
  if (visibility === 'team') return others > 0 ? `全团队 ${others} 个人` : ''
  return !grants ? '同事' : grants.length > 0 ? ` ${grants.length} 个人` : ''
}

/**
 * Whoever may write into it stands first. Older servers tell the names only of a session that was opened. Whoever leaves the
 * team is not among them any more.
 */
export function sharedWith({ visibility, role, grants }: Pick<Session, 'visibility' | 'grants'> & { role?: Session['role'] }): string {
  if (visibility === 'private') return '只有我能看'
  if (visibility === 'team') return `全团队能看${role === 'edit' ? '、能发话' : ''}`
  if (!grants) return '共享给了指定的同事'
  if (grants.length === 0) return '共享给的同事都离开了，现在只有我能看'
  const whoMay = (what: Session['role']) => named(grants.filter((grant) => grant.role === what).map(({ name = '一位同事' }) => name))
  const [writers, readers] = [whoMay('edit'), whoMay('view')]
  return [writers && `${writers}能发话`, readers && `${readers}能看`].filter(Boolean).join('，')
}
