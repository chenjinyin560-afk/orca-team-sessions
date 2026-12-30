/** How a session is, in one word. */
import { html } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import { isAtWork } from '../logic/states'
import { waitsHint, waitsWords } from '../logic/waiting'
import { Tag } from '../ui/states'

const whose = ({ mine, owner }: Rec) => (mine ? '会话所在的' : `${owner} 的`)

/** Nothing where it only rests, as most do. */
export function StateTag({ rec }: { rec: Rec }) {
  if (rec.lastState) return html`<${Tag} title=${awayWords(rec)}>离线<//>`
  if (rec.state === 'waiting') return html`<${Tag} tone="warn" title=${waitsHint(rec)}>${waitsWords(rec)}<//>`
  return isAtWork(rec) ? html`<${Tag} tone="info" isGoingOn>忙碌<//>` : null
}
const awayWords = (rec: Rec) => `${whose(rec)}电脑关机、睡眠或者断网了，连上以后会自己更新。`

/** The computer that it is on is not there now, or was disconnected. */
export const isAway = (rec: Rec): boolean => Boolean(rec.lastState) || Boolean(rec.disconnected)

/**
 * For the list of the team, three words and no more: 忙碌, 在线, 离线. One that waits for its owner's yes is at work for
 * everybody else, and what it waits for is read there.
 */
export function HowItIs({ rec }: { rec: Rec }) {
  if (rec.lastState) return html`<span title=${awayWords(rec)}>离线</span>`
  if (rec.disconnected) return html`<span title=${`${whose(rec)}电脑断开了，要重新连接才会更新。`}>离线</span>`
  if (rec.state === 'waiting') return html`<span class="u-busy" title=${waitsHint(rec)}>忙碌</span>`
  return isAtWork(rec) ? html`<span class="u-busy">忙碌</span>` : '在线'
}
