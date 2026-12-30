/**
 * Behind the title of a session, in either list: that this person wrote something into it here which has not arrived, or
 * which they have not sent. The words are in the panel alone, and the row leads into Orca: so the mark leads to them.
 */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { draftIn } from '../logic/composer'
import { isLeftHere } from '../logic/outgoing'
import type { Rec } from '../logic/records'

export function DraftMark({ app: { state, acts }, rec }: { app: App; rec: Rec }) {
  const isLeft = isLeftHere(state, rec)
  return (isLeft || draftIn(state.drafts, rec).trim() !== '') && html`<button class=${`u-draft ${isLeft ? 'lost' : ''}`} onClick=${() => acts.openHere(rec.key)}>${isLeft ? '没送到' : '草稿'}</button>`
}
