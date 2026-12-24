/** What 知识 has for 待办: that the agents of the night have found something, for the administrators, who decide about it. Whatever else is to be looked at is on its own page. */
import type { App } from '../acts'
import type { Row } from '../shell/todo'
import { nightOf } from './lists'
import { isAdmin, type OwnHere } from './parts'

export function knowledgeRows({ state, acts }: OwnHere, app: App): Row[] {
  const page = state.page.value
  if (!page || !isAdmin(app)) return []
  const [found, { last }] = [page.proposals.filter(({ isOwn, by }) => !isOwn && !by).length, page.night]
  if (found === 0) return []
  const look = () => acts.showPage('todo')
  return [{
    id: `knowledge found ${last?.id ?? 0}`, urgency: 'knowledge', at: last?.endedAt ?? undefined, text: `${last?.endedAt ? nightOf(last.endedAt, app.state.now) : ''}整理出 ${found} 处知识，等你发布`,
    acts: [{ name: '看差别', isMain: true, act: look }], open: look
  }]
}
