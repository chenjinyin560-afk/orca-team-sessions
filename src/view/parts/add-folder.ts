/** The way to a chat for a session whose folder Orca does not know: this person adds that folder, which is named, and nothing does it by itself. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { addingFolder } from '../logic/offers'
import type { Rec } from '../logic/records'
import { NotDone } from './not-done'
import { OfferButton } from './offer-button'

export function AddFolder({ app, rec, folder }: { app: App; rec: Rec; folder: string }) {
  return html`
    <div class="row gap6 wrap mt4"><${OfferButton} offer=${addingFolder(app, rec, folder)} /><span class="muted">它会出现在 Orca 左边栏的项目里</span></div>
    <${NotDone} what="没有加上" failure=${app.state.notAdded[rec.key]} />`
}
