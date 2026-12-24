/** For 待办: what an agent wrote down and this person has not sent, and what was sent. */
import type { AgentDraft } from '../../cli/protocol'
import type { App } from '../acts'
import type { Row, RowAct } from '../shell/todo'
import { JUST_CHANGED } from './card'
import { isOpen, wordsBefore, wordsIn } from './state'

/** All that is sent has to stand in the row for a press to send it from there, with where it goes ahead of it; more than that is looked at first. */
const MOST = 180

export function agentDraftRows(app: App): Row[] {
  const { state: { agentDrafts }, acts } = app
  const waiting = agentDrafts.drafts.filter((one) => isOpen(one) && one.state !== 'sending')
  const rows = waiting.map((draft, nth): Row => {
    const { id, about, agent, at, title, who, isUrgent, state, unread, files } = draft
    const words = wordsIn(agentDrafts, draft)
    const [trouble, whole] = [troubleOf(draft), wholeOf(draft, words)]
    const isWhole = trouble === null && !draft.isAway && files.length === 0 && wordsBefore(agentDrafts, draft) === null && whole.length <= MOST && !whole.includes('\n')
    const send: RowAct = { name: draft.press, act: () => acts.sendAgentDraft(draft), isMain: true, isBusy: agentDrafts.doing.includes(`draft ${id}`), rests: words === draft.text ? JUST_CHANGED : '刚改过' }
    const look: RowAct = { name: '打开', act: () => acts.openAgentDraft(id), isMain: !isWhole }
    return {
      id: `agent-draft ${id}`, urgency: isUrgent ? 'fatal' : 'approve', at, text: state === 'waiting' && unread === undefined ? `${who} 写好了：${title}` : title, quote: trouble ?? (isWhole ? whole : cut(whole)), acts: isWhole ? [send, look] : [look], open: () => acts.openAgentDraft(id),
      // Of two about the same thing, neither is to hide the other.
      ...(agent && { agent }), ...(waiting.findIndex((one) => one.about === about) === nth && { about })
    }
  })
  const sent = agentDrafts.drafts.filter(({ state, isKnown }) => state === 'sent' && !isKnown).map((draft): Row => ({
    id: `agent-draft sent ${draft.id}`, urgency: 'result', at: draft.endedAt, text: `以你的名义发了：${draft.title}。${draft.said ?? ''}`, acts: [], isNews: true, known: () => acts.knowAgentDrafts([draft.id])
  }))
  return [...rows, ...sent]
}

const cut = (text: string): string => {
  const signs = [...text]
  return signs.length > MOST ? `${signs.slice(0, MOST).join('')}…` : text
}

function troubleOf({ state, why, unread }: AgentDraft): string | null {
  if (state === 'unsure') return '不确定发出去没有。去看一眼，再打开点是哪一种'
  if (unread !== undefined) return `现在核对不了，先不能发：${unread}`
  return state === 'failed' && why ? `没有发出去：${why}` : null
}

/** Where it goes stands first: that of all things nobody is to take for another. */
const wholeOf = ({ to, facts, effects }: AgentDraft, words: string): string => [`发到：${to}`, words && `“${words}”`, ...facts.map(({ name, value }) => `${name}：${value}`), ...effects].filter(Boolean).join('。')
