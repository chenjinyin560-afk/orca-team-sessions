/** In the box: whoever may open the session that a defect goes into reads what the defect says, though they may not see it in Feishu. That is this person's to decide, and they are told before they send it. */
import { sourceOf } from '../../../agents'
import type { Ready } from '../../../hand-to-session'
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import type { Rec } from '../../logic/records'

export function WhoReads({ app: { state }, ready: { along, goes } }: { app: App; ready: Ready }) {
  if (!along.some(({ kind }) => kind === 'defect') || goes.to !== 'place' || !('session' in goes.place)) return null
  const { sessionId } = goes.place.session
  const rec = Object.values(state.records).find(({ mine, own }) => mine && own && sourceOf(own.id).id === sessionId)
  const readers = rec ? readersOf(rec, state.people.length - 1) : ''
  return readers && html`<div class="note warn mt8" role="note">这个会话共享给了${readers}，他们也会看到这张单的内容。</div>`
}

/** `others`: how many there are in the team besides oneself; not known before its list was read. */
function readersOf({ visibility, grants = [] }: Rec, others: number): string {
  if (visibility === 'team') return others > 0 ? `全团队 ${others} 个人` : '全团队'
  return visibility === 'people' && grants.length > 0 ? ` ${grants.length} 个人` : ''
}
