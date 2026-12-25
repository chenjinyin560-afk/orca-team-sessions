/** Beside 待办: the whole of 要看的, so that whoever comes upon it there can decide about it there. */
import { html } from '../lib/preact-htm.mjs'
import { BesideHead } from '../shell/beside'
import type { Given } from './parts'
import { ReviewFoot, ToReview } from './review'
import { foundIn } from './rows'

export function FoundBeside({ app, own }: Given) {
  const { value } = own.state.page
  return html`
    <${BesideHead} app=${app} title=${(value && foundIn(value, app.state.now)) || '整理出来的'} />
    <div class="body"><${ToReview} app=${app} own=${own} /></div>
    <${ReviewFoot} app=${app} own=${own} />`
}
