/** Asked before something is done: what follows, and the button that does it. Without one it cannot be done now, and there stands why. `stay`: on the button that leaves it as it is, where 取消 could be taken for the deed itself. `isWaiting`: not all of what follows is known yet. */
import type { Failure } from '../../protocol'
import { html, type Child } from '../lib/preact-htm.mjs'
import { Dialog, Leave } from '../parts/dialog'
import { NotDone } from '../parts/not-done'

type Given = { title: string; button?: string; doing?: string; isDanger?: boolean; isBusy?: boolean; isWaiting?: boolean; stay?: string; failure?: Failure; onDo?: () => void; onClose: () => void; children?: Child }

export const Question = ({ title, button, doing, isDanger = false, isBusy = false, isWaiting = false, stay, failure, onDo, onClose, children }: Given) => html`
  <${Dialog} title=${title} onClose=${onClose} foot=${html`
    ${stay && !isBusy ? html`<button class="btn" onClick=${onClose}>${stay}</button>` : html`<${Leave} isGoingOn=${isBusy} onClose=${onClose} />`}
    ${button && html`<button class=${`btn pri ${isDanger ? 'danger' : ''}`} disabled=${isBusy || isWaiting} onClick=${onDo}>${isBusy ? doing : button}</button>`}`}>
    <div class="anywhere">${children}</div>
    <${NotDone} what="没有做成" failure=${failure} />
  <//>`
