/** What 知识 has for 待办: that something new was found at night, for administrators, in one row however much it is. */
import type { App } from '../acts'
import type { Row } from '../shell/todo'
import { nightOf } from './lists'
import { isAdmin, type OwnHere } from './parts'

export function knowledgeRows({ state: { page: { value } }, acts }: OwnHere, app: App): Row[] {
  if (!value || !isAdmin(app)) return []
  const { proposals, skill, night: { last } } = value
  if (proposals.length === 0 && !skill?.draft) return []
  const [at, open] = [last?.endedAt ?? undefined, () => acts.showPage('todo')]
  return [{
    id: `knowledge found ${last?.id ?? 0}`, urgency: 'knowledge', at, open, acts: [{ name: '看差别', isMain: true, act: open }],
    text: proposals.length > 0 ? `${at ? nightOf(at, app.state.now) : ''}整理出 ${proposals.length} 处知识，等你发布` : '整理的 AI 改了技能“团队知识”的说法，等你发布'
  }]
}
