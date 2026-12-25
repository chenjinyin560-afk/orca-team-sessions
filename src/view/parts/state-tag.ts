/** How a session is, in one word: nothing where it only rests, as most do. */
import { html } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import { isAtWork } from '../logic/states'
import { waitsHint, waitsWords } from '../logic/waiting'
import { Tag } from '../ui/states'

export function StateTag({ rec }: { rec: Rec }) {
  if (rec.ownerLeft) return html`<${Tag} title=${`${rec.owner} 已经离开团队，这个会话停在这里了。看得到的人还能看，也能接管。`}>已离开团队<//>`
  if (rec.lastState) return html`<${Tag} title=${`${rec.mine ? '会话所在的' : `${rec.owner} 的`}电脑关机、睡眠或者断网了，连上以后会自己更新。`}>电脑没连上<//>`
  if (rec.state === 'waiting') return html`<${Tag} tone="warn" title=${waitsHint(rec)}>${waitsWords(rec)}<//>`
  return isAtWork(rec) ? html`<${Tag} tone="info" isGoingOn>正在运行<//>` : null
}
