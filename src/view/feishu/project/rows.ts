/** For 待办: the defects that are this person's turn and in a hurry, whoever asked them something on one, what happened to those that one of their sessions follows, and what does not get where it is to go. */
import { shortNumber } from '../../../feishu/project/links'
import { aboutDefect, type News, type TodoDefect } from '../../../feishu/project/protocol'
import type { Row, RowAct, Tail, Urgency } from '../../shell/todo'
import type { ProjectActs } from './acts'
import { nextStep } from './defects'
import type { ProjectState } from './state'
import { whatHappened } from './who-is-told'
import { inShort } from './words'

const DAY_WORDS = (days: number) => (days > 0 ? `停了 ${days} 天，还没动` : '')
const quoted = (text: string) => `“${inShort(text, 60)}”`
const isFatal = (severity: string) => /致命|阻塞|blocker|critical/i.test(severity)

export function projectRows(state: ProjectState, acts: ProjectActs): Row[] {
  const { value } = state.todo
  if (!value) return []
  const { defects, people, asked, closed, stuck, failed } = value
  const open = (space: string, number: string) => () => acts.show({ space, number })
  /** It was looked at: that is all there is to do about it. */
  const seen = (space: string, number: string, id: string) => () => {
    acts.show({ space, number })
    void acts.takeNews('asked', id, false)
  }
  return [
    ...defects.map((one) => defectRow(state, acts, one, people)),
    ...state.news.map((one) => newsRow(state, acts, one)),
    ...asked.map(({ change, space }): Row => ({
      id: `feishu asked ${change.id}`, urgency: 'colleague', about: aboutDefect(change.number), at: change.at, ...(change.by && { who: { id: change.by.key, name: change.by.name } }),
      text: `在 ${shortNumber(change.number)} 的评论里 @ 了你`, quote: change.title, acts: [{ name: '去看', isMain: true, act: seen(space, change.number, change.id) }], open: seen(space, change.number, change.id)
    })),
    ...failed.map(({ id, address, why, missed, since, space, iteration }): Row => ({
      id: `feishu failed ${id}`, urgency: 'other', at: since, text: `${address} 收不到迭代的变化`, quote: `${why}${missed > 0 ? `，漏了 ${missed} 条` : ''}`,
      acts: [{ name: '现在再发', isMain: true, act: () => void acts.sendAgain(id), isBusy: state.doing.includes(`again ${id}`) }], open: () => acts.showTold({ space, iteration })
    })),
    ...stuck.map(({ space, iteration, name, count, waits }): Row => {
      const go = () => {
        acts.openIteration({ space, id: iteration, name }, { which: 'stuck' })
        acts.showPage('feishu', 'iterations')
      }
      return { id: `feishu stuck ${iteration}`, urgency: 'other', at: `${count} 张`, text: `${name} 有 ${count} 张单停了一天以上`, quote: waits.length > 0 ? `在等 ${waits.join('、')}` : undefined, acts: [{ name: '去提醒', isMain: true, act: go }], open: go }
    }),
    ...closed.map(({ change, space }): Row => ({
      id: `feishu closed ${change.id}`, urgency: 'result', isNews: true, at: change.at, ...(change.by && { who: { id: change.by.key, name: change.by.name } }),
      text: `关掉了 ${shortNumber(change.number)} ${change.title}`, acts: [], open: open(space, change.number), known: () => void acts.takeNews('asked', change.id, false)
    }))
  ]
}

function defectRow(state: ProjectState, acts: ProjectActs, one: TodoDefect, people: Record<string, string>): Row {
  const { space, number, title, severity, isBack, reporter, updatedAt, since, days, last, handed } = one
  const ref = { space, number }
  const step = nextStep(acts, ref, one, handed)
  const main: [] | [RowAct] = step ? [{ name: step.name, act: () => void step.act(), isMain: true, isBusy: state.doing.includes(`hand ${number}`) }] : []
  const base = { id: `feishu defect ${number}`, about: aboutDefect(number), acts: main, open: () => acts.show(ref) }
  const name = `${shortNumber(number)} ${title}`
  const waiting = handed?.boxId ? '框里备好了，还没发' : DAY_WORDS(days)
  if (isFatal(severity)) return { ...base, urgency: 'fatal', at: updatedAt, text: name, quote: [people[reporter] && `${people[reporter]} 提的`, waiting].filter(Boolean).join('，') || undefined }
  if (isBack) {
    return { ...base, urgency: 'returned', at: last?.at ?? updatedAt, ...(last && { who: { id: last.by.key, name: last.by.name } }), text: `${last ? '' : '有人'}退回了 ${name}`, quote: [last && quoted(last.text), waiting].filter(Boolean).join(' ') || undefined }
  }
  return { ...base, urgency: 'other', at: since, text: `新指给你：${name}`, quote: [severity, people[reporter] && `${people[reporter]} 提的`, waiting].filter(Boolean).join('，') || undefined }
}

const URGENCY: Partial<Record<News['change']['what'], Urgency>> = { reopen: 'returned', comment: 'colleague' }

/** The id says which session it is for: `in-session.ts` shows it on top of that. */
export const newsId = (agent: string, sessionId: string): string => `feishu news ${agent} ${sessionId} `
function newsRow(state: ProjectState, acts: ProjectActs, { change, subId, space, session, isUnsure }: News): Row {
  const { id, number, title, at, by } = change
  const known = () => void acts.takeNews(subId, id, false)
  return {
    id: `${session ? newsId(session.agent, session.sessionId) : 'feishu news '}${id}`, urgency: URGENCY[change.what] ?? 'other', about: aboutDefect(number), at, ...(by && { who: { id: by.key, name: by.name } }),
    text: `${by ? '' : '自动规则'}${whatHappened(change)}：${shortNumber(number)} ${title}`, ...(session && { quote: isUnsure ? `可能已经送进「${inShort(session.title, 20)}」了：送到一半断了。先去看一眼` : `「${inShort(session.title, 20)}」在跟这个迭代` }),
    acts: [{ name: session ? '在这里修' : '交给会话', isMain: true, act: () => void acts.takeNews(subId, id, true), isBusy: state.doing.includes(`hand ${number}`) }, { name: '知道了', act: known }],
    open: () => acts.show({ space, number })
  }
}

/** What waits without a hurry is no row of its own. */
export function projectTails({ todo }: ProjectState, acts: ProjectActs): Tail[] {
  const rest = todo.value?.rest ?? 0
  return rest > 0 ? [{ id: 'feishu rest', text: `另有 ${rest} 张缺陷等你，不急`, act: () => { acts.closeIteration(); acts.showPage('feishu', 'iterations') } }] : []
}
