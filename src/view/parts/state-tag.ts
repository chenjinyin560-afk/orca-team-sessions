/** How a session is, in one word. */
import { html } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import { isAtWork, isResting } from '../logic/states'
import { waitsHint, waitsWords } from '../logic/waiting'
import { Tag } from '../ui/states'
import { AtWork, Offline, Paused } from './icons'

const whose = ({ mine, owner }: Rec) => (mine ? '会话所在的' : `${owner} 的`)

/** Nothing where it only rests, as most do. */
export function StateTag({ rec }: { rec: Rec }) {
  if (rec.lastState) return html`<${Tag} title=${awayWords(rec)}>电脑没连上<//>`
  if (rec.state === 'waiting') return html`<${Tag} tone="warn" title=${waitsHint(rec)}>${waitsWords(rec)}<//>`
  return isAtWork(rec) ? html`<${Tag} tone="info" isGoingOn>正在运行<//>` : null
}
const awayWords = (rec: Rec) => `${whose(rec)}电脑关机、睡眠或者断网了，连上以后会自己更新。`

/** The same for a list in which each one says it, also one that rests; nothing only where nobody can tell. */
export function HowItIs({ rec }: { rec: Rec }) {
  if (rec.lastState) return html`<${Tag} icon=${html`<${Offline} />`} title=${awayWords(rec)}>电脑没连上<//>`
  if (rec.disconnected) return html`<${Tag} icon=${html`<${Offline} />`} title=${`${whose(rec)}电脑断开了，要重新连接才会更新。`}>电脑没连上<//>`
  if (rec.state === 'waiting') return html`<${StateTag} rec=${rec} />`
  if (isAtWork(rec)) return html`<${Tag} tone="info" icon=${html`<${AtWork} />`}>正在运行<//>`
  return isResting(rec) && html`<${Tag} icon=${html`<${Paused} />`}>停着<//>`
}
