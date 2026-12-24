/**
 * What 知识 has for 待办. Administrators decide about what was found and proposed, and each kind of it is one row, however much it
 * is; the others look at what their own agent has written, and hear what became of what they proposed. Nothing of it is in a hurry.
 */
import type { App } from '../acts'
import type { Row } from '../shell/todo'
import { wantsLook } from './cards'
import { nightOf } from './lists'
import { isAdmin, type OwnHere } from './parts'
import { whyNoNight } from './words'

const DAY = 86_400_000

export function knowledgeRows({ state, acts }: OwnHere, app: App): Row[] {
  const page = state.page.value
  if (!page) return []
  const { now } = app.state
  const { proposals, entries, ideas, night } = page
  const toLook = () => acts.showPage('todo')
  const isBusy = (name: string) => state.doing.includes(name)
  const own = proposals.filter(({ isOwn }) => isOwn).map((one): Row => ({
    id: `knowledge own ${one.id}`, urgency: 'knowledge', at: one.at, text: `你的 AI 写好了一条知识，看一眼：${one.when}`, quote: one.do,
    acts: [{ name: isAdmin(app) ? '记下来' : '提给管理员', isMain: true, act: () => void acts.take(one), isBusy: isBusy(`proposal ${one.id}`) }, { name: '去看', act: toLook }], open: toLook
  }))
  return [...own, ...(isAdmin(app) ? forAdmins() : []), ...told(app)]

  function forAdmins(): Row[] {
    const others = proposals.filter(({ isOwn }) => !isOwn)
    const [found, asked] = [others.filter(({ by }) => !by).length, others.filter(({ by }) => by)]
    const { last } = night
    const row = (id: string, text: string, more: Partial<Row> = {}): Row => ({ id: `knowledge ${id}`, urgency: 'knowledge', text, acts: [{ name: '去看', isMain: true, act: toLook }], open: toLook, ...more })
    return [
      ...asked.map((one) => row(`asked ${one.id}`, `提了一处知识：${one.when ?? entries.find(({ id }) => id === one.entries[0])?.when ?? ''}`, { who: one.by!, at: one.at, quote: one.why || one.do })),
      ...ideas.filter(({ by }) => by).map((one) => row(`idea ${one.id}`, '提了知识标准的改法', { who: one.by!, at: one.at, quote: one.why })),
      ...entries.filter(wantsLook).map((entry) => row(`wrong ${entry.id}`, `说一条知识不对：${entry.when}`, {
        ...((entry.doubt ?? entry.wrong?.by) && { who: (entry.doubt ?? entry.wrong!.by)! }), at: entry.doubt?.at ?? entry.wrong?.at, quote: entry.doubt?.why || entry.wrong?.why || entry.do, open: () => acts.openEntry(entry.id)
      })),
      ...(found > 0 ? [row(`found ${last?.id ?? 0}`, `${last?.endedAt ? nightOf(last.endedAt, now) : ''}整理出 ${found} 处知识，等你看`, { at: last?.endedAt ?? undefined })] : []),
      ...(last?.state === 'failed' && last.endedAt && now - last.endedAt < DAY && !whyNoNight(night)
        ? [row(`failed ${last.id}`, '团队知识没有整理成', { at: last.endedAt, quote: last.why, acts: [{ name: '再整理一次', act: () => void acts.start(), isBusy: isBusy('run') }], open: () => acts.open('night') })] : []),
      ...(whyNoNight(night) ? [row('agent', whyNoNight(night), { acts: [{ name: '去弄好', isMain: true, act: () => acts.open('night') }], open: () => acts.open('night') })] : [])
    ]
  }

  /** What others did about something of this person's. */
  function told({ acts: { inboxOf, putAway } }: App): Row[] {
    return inboxOf('knowledge').flatMap((item): Row[] => {
      // What an administrator has to decide has rows of its own above.
      return item.kind === 'asked' ? [] : [{
        id: `knowledge told ${item.id}`, at: item.at, text: item.text, ...(item.by && { who: item.by }), ...(item.quote && { quote: item.quote }), urgency: 'result', isNews: true, acts: [], open: toLook, known: () => putAway([item])
      }]
    })
  }
}
