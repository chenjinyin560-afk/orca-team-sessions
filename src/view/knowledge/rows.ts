/** What 知识 has for 待办: that something new was found at night, for administrators, in one row however much it is. All of it is done beside that. */
import type { KnowledgePage } from '../../knowledge/protocol'
import type { App } from '../acts'
import type { TodoRow } from '../todo/rows'
import { isAdmin, type OwnHere } from './parts'
import { nightOf } from './words'

export function knowledgeRows({ state: { page: { value } }, acts }: OwnHere, app: App): TodoRow[] {
  const title = value && isAdmin(app) && foundIn(value, app.state.now)
  if (!title) return []
  const { last } = value.night
  const look = () => acts.showPage('todo')
  return [{
    id: 'knowledge found', title,
    sub: [last && last.read > 0 && `读了 ${last.read} 个会话`, '看过再发布'].filter(Boolean).join(' · '), at: last?.endedAt ?? undefined, act: { name: '去看', act: look }, open: look
  }]
}

/** What waits there for an administrator, in a few words; '' for nothing. */
export function foundIn({ proposals, skill, night: { last } }: KnowledgePage, now: number): string {
  if (proposals.length === 0) return skill?.draft ? '整理的 AI 改了技能“团队知识”的说法' : ''
  return `${last?.endedAt ? nightOf(last.endedAt, now) : ''}整理出 ${proposals.length} 处新知识`
}
