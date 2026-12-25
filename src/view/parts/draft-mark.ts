/** Behind the title of a session, in either list: that this person wrote something into its box and has not sent it. The words themselves are in the box. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { draftIn } from '../logic/composer'
import type { Rec } from '../logic/records'

export const DraftMark = ({ app: { state }, rec }: { app: App; rec: Rec }) => draftIn(state.drafts, rec).trim() !== '' && html`<span class="u-draft">草稿</span>`
