/** Why something did not work, in the place where it was begun; it stays there until that is tried again. */
import { html } from '../lib/preact-htm.mjs'
import type { Failure } from '../../protocol'

/** `what`: what did not happen, as in “没有断开”. */
export function NotDone({ what, failure }: { what: string; failure: Failure | undefined }) {
  return failure ? html`<div class="note danger mt8" role="alert">${what}：${failure.text}</div>` : null
}
