/** For 待办: what an agent wrote down and this person has not sent. */
import type { AgentDraft } from '../../cli/protocol'
import type { App } from '../acts'
import { inSentences } from '../logic/sentences'
import { keyOfBeside } from '../shell/page'
import type { TodoRow } from '../todo/rows'
import { DRAFT_PAGE } from './acts'
import { JUST_CHANGED } from './card'
import { isOpen, wordsBefore, wordsIn } from './state'

/** All that is sent has to stand in the row for a press to send it from there, with where it goes ahead of it; more than that is looked at first. */
const MOST = 180

export function agentDraftRows(app: App): TodoRow[] {
  const { state: { agentDrafts }, acts } = app
  const waiting = agentDrafts.drafts.filter((one) => isOpen(one) && one.state !== 'sending')
  return waiting.toSorted((one, other) => Number(other.isUrgent) - Number(one.isUrgent)).map((draft): TodoRow => {
    const { id, at, title, who, to, press, isUrgent, files } = draft
    const words = wordsIn(agentDrafts, draft)
    const [trouble, whole] = [troubleOf(draft), wholeOf(draft, words)]
    const isWhole = trouble === null && files.length === 0 && wordsBefore(agentDrafts, draft) === null && whole.length <= MOST && !whole.includes('\n')
    const open = () => acts.openAgentDraft(id)
    const send = { name: press, act: () => acts.sendAgentDraft(draft), isMain: true, isBusy: agentDrafts.doing.includes(`draft ${id}`), rests: words === draft.text ? JUST_CHANGED : '刚改过' }
    return {
      id: keyOfBeside({ page: 'todo', kind: DRAFT_PAGE, id: String(id) }), title, sub: isWhole ? who : `${who} · 发到${to}`, at, ...(isWhole && { words: whole }), note: trouble ?? (isUrgent ? '致命的单子' : undefined),
      act: isWhole ? send : { name: trouble ? '去看一眼' : '先看一眼', act: open }, more: [{ label: '打开', act: open }, { label: '不要了', danger: true, act: () => void acts.dropAgentDraft(draft, '') }], open
    }
  })
}

function troubleOf({ state, why, unread }: AgentDraft): string | null {
  if (state === 'unsure') return '不确定发出去没有'
  if (unread !== undefined) return `现在核对不了，先不能发：${unread}`
  return state === 'failed' && why ? `没有发出去：${why}` : null
}

/** Where it goes stands first: the line above it is cut where it is too long, and two groups can begin alike. */
const wholeOf = ({ to, facts, effects }: AgentDraft, words: string): string => inSentences([`发到${to}${words && `：“${words}”`}`, ...facts.map(({ name, value }) => `${name}：${value}`), ...effects])
