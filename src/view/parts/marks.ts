/** The small signs on a session's row: what it is at, what goes on in it or was said last, and the facts about it. */
import { signatureOf } from '../../../host/message.mjs'
import { html } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import { isRunning, lastSeen } from '../logic/states'
import { ago } from '../logic/time'
import { activity } from '../logic/work'
import { AgentMark } from './agent-marks'

/** A person's words in a list take about two lines of a narrow panel at most. */
const PREVIEW = 64

/** What stands at the end of a session's title: nothing unless something goes on, or nobody knows. */
export function StateMark({ rec }: { rec: Rec }) {
  const who = rec.mine ? '你' : rec.owner
  if (rec.ownerLeft) return html`<span class="chip">已离开团队</span>`
  if (rec.lastState) return html`<span class="chip">电脑没连上</span>`
  if (rec.state === 'waiting') return html`<span class="chip warn">要${who}本人批准</span>`
  return isRunning(rec.state) ? html`<span class="spin" role="img" aria-label="正在运行" title="正在运行"></span>` : null
}

/** The step a session is at while something goes on in it, or what it was at when its computer went away; otherwise what was said last. */
export function NowOrLast({ rec, excerpt }: { rec: Rec; excerpt?: string }) {
  if (excerpt) return html`<div class="small muted cut" title=${excerpt}>${excerpt}</div>`
  if (rec.lastState) return html`<div class="small muted cut">没连上，${lastSeen(rec.lastState)}</div>`
  if (rec.doing && (rec.state === 'waiting' || isRunning(rec.state))) {
    const words = activity(rec.doing, rec.state === 'waiting')
    return html`<div class="small cut" title=${words}>${words}</div>`
  }
  if (!rec.preview) return null
  const { from, text } = rec.preview
  const { name, words } = from === 'agent' ? { name: rec.agent.name, words: text } : signatureOf(text) ?? { name: rec.mine ? '我' : rec.owner, words: text }
  const short = words.length > PREVIEW ? `${words.slice(0, PREVIEW)}…` : words
  return html`<div class="small muted cut"><span>${name}：</span>${short}</div>`
}

/** Whose it is, where, when and how much, in one line; `more` are chips at its end. `who` false: in a list of one's own, where the agents differ and the owner does not. */
export function Facts({ rec, now, who = true, more }: { rec: Rec; now: number; who?: boolean; more?: unknown }) {
  const parts = [who ? (rec.mine ? '我' : rec.owner) : rec.agent.name, rec.project, ago(rec.updatedAt, now), rec.messages ? `${rec.messages} 条` : ''].filter(Boolean)
  return html`
    <div class="facts tiny muted">
      ${who && html`<span class="tool"><${AgentMark} agent=${rec.agent} />${rec.agent.name}</span>`}
      <span class="cut">${parts.join(' · ')}</span>
      ${more}
    </div>`
}
