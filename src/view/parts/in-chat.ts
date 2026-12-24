/** What there is to know of a session that was opened: that it went on somewhere else than was asked for, why, and what one can do. Nothing failed, so it does not look as if something had. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { continuing } from '../logic/offers'
import type { Rec } from '../logic/records'
import { AddFolder } from './add-folder'
import { OfferButton } from './offer-button'

export function InChatNote({ app, rec }: { app: App; rec: Rec }) {
  const found = app.state.inChats[rec.key]
  const offer = continuing(app, rec)
  return found?.said ? html`
    <div class="note plain mt8" role="status">
      <div>${found.said}</div>
      ${found.folder && html`<${AddFolder} app=${app} rec=${rec} folder=${found.folder} />`}
      ${offer && html`<div class="row gap6 wrap mt4"><${OfferButton} offer=${offer} /><span class="muted">接着聊的是一份副本，原来的聊天不变</span></div>`}
    </div>` : null
}
