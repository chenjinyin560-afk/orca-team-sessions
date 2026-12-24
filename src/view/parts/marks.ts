/**
 * The small signs on a session's row: what it is at, what goes on in it or was said last, and the facts about it. What
 * may be cut short is there in full for whoever points at it, and so is what a sign means and what can be done.
 */
import { firstOf, MAX_PREVIEW } from '../../../host/gist.mjs'
import { signatureOf } from '../../../host/message.mjs'
import type { Preview } from '../../protocol'
import { html } from '../lib/preact-htm.mjs'
import { excerpt as around, markedText, plainLine } from '../logic/markdown'
import { isToldByOrca, type Rec } from '../logic/records'
import { whyNotInShort } from '../logic/no-answer'
import { isAtWork, isRunning, lastSeen } from '../logic/states'
import { ago, inFull } from '../logic/time'
import { waitsFor, waitsHint, waitsSince, waitsWords } from '../logic/waiting'
import { activity } from '../logic/work'
import { AgentMark } from './agent-marks'

/** A person's words in a list take about two lines of a narrow panel at most. */
const PREVIEW = 64

/** What stands at the end of a session's title: nothing unless something goes on, or nobody knows. */
export function StateMark({ rec }: { rec: Rec }) {
  if (rec.ownerLeft) return html`<span class="chip" title=${`${rec.owner} 已经离开团队，这个会话停在这里了。看得到的人还能看，也能接着做。`}>已离开团队</span>`
  if (rec.lastState) return html`<span class="chip" title=${`${rec.mine ? '会话所在的' : `${rec.owner} 的`}电脑关机、睡眠或者断网了，连上以后会自己更新。`}>电脑没连上</span>`
  if (rec.state === 'waiting') return html`<span class="chip warn" title=${waitsHint(rec)}>${waitsWords(rec)}</span>`
  return isAtWork(rec) ? html`<span class="spin" role="img" aria-label="正在运行" title="正在运行"></span>` : null
}

/**
 * Who said it, and the words without the name that a colleague's message carries. An agent's are drawn as one line, without
 * the signs of its Markdown. Where they are as long as a list is told, or longer, their end may have been left out.
 */
export const saidBy = (rec: Rec, { from, text, failed }: Preview): { name: string; words: string } => (
  from === 'agent' ? { name: rec.agent.name, words: failed ? whyNotInShort(text) : plainLine(text, text.length >= MAX_PREVIEW - 1) } : signatureOf(text) ?? { name: rec.mine ? '我' : rec.owner, words: text }
)

/**
 * The step a session is at while something goes on in it, or what it was at when its computer went away; otherwise what
 * was said last. Before all that: where it was found, with the words that were `sought` marked, or what this person
 * wrote for it and did not send.
 */
export function NowOrLast({ rec, excerpt, sought = [], draft = '' }: { rec: Rec; excerpt?: string; sought?: string[]; draft?: string }) {
  if (excerpt) {
    const found = markedText(around(excerpt, sought), sought).map(({ text, hit }) => (hit ? html`<mark>${text}</mark>` : text))
    return html`<div class="small muted lines2 anywhere" title=${excerpt}>${found}</div>`
  }
  if (draft.trim()) return html`<div class="small cut" title=${draft}><span class="draft">[草稿]</span> ${draft}</div>`
  if (rec.lastState) {
    const words = `没连上，${lastSeen(rec.lastState)}`
    return html`<div class="small muted cut" title=${words}>${words}</div>`
  }
  if (rec.doing && (rec.state === 'waiting' || isRunning(rec.state))) {
    const words = rec.state === 'waiting' ? waitsFor(rec.doing) : activity(rec.doing, false)
    return html`<div class="small cut" title=${words}>${words}</div>`
  }
  if (!rec.preview) return null
  const { name, words } = saidBy(rec, rec.preview)
  const short = words.length > PREVIEW ? `${firstOf(words, PREVIEW)}…` : words
  return html`<div class="small muted cut" title=${`${name}：${words}`}><span>${name}：</span>${short}</div>`
}

/** Whose it is, where, when and how much, in one line; `more` are chips at its end. `who` false: in a list of one's own, where the agents differ and the owner does not; there it says as well on which branch it is, and that it is open. */
export function Facts({ rec, now, who = true, more }: { rec: Rec; now: number; who?: boolean; more?: unknown }) {
  const since = rec.state === 'waiting' && waitsSince(rec)
  const words = (time: (at: number) => string) => [
    who ? (rec.mine ? '我' : rec.owner) : rec.agent.name, rec.project, !who && rec.branch && `分支 ${rec.branch}`, since ? `${time(since)}开始等` : time(rec.updatedAt),
    rec.messages && `${rec.messages} 条`, !who && rec.state === 'idle' && (isToldByOrca(rec) ? '在 Orca 里开着' : '开着')
  ].filter(Boolean).join(' · ')
  return html`
    <div class="facts tiny muted">
      ${who && html`<span class="tool"><${AgentMark} agent=${rec.agent} />${rec.agent.name}</span>`}
      <span class="cut" title=${words(inFull)}>${words((at) => ago(at, now))}</span>
      ${more}
    </div>`
}
