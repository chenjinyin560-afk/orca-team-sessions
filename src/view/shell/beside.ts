/** The head of what a page has open beside the lists: the way back to them, or to what it was opened from, and what it is about. */
import type { App } from '../acts'
import { html, type Child } from '../lib/preact-htm.mjs'
import { Cross } from '../parts/icons'

/** `actions`: buttons beside the way out. `over`: small words above the title: what kind of thing it is, and where it belongs. `mark`: a picture or a sign in front of the title. `children`: what stays under it while the rest scrolls. */
export function BesideHead({ app: { state, acts }, title, over, sub, mark, actions, children }: { app: App; title: string; over?: Child; sub?: Child; mark?: Child; actions?: Child; children?: Child }) {
  return html`
    <div class="head page">
      <div class="row gap6">
        <button class=${`btn sm ghost ${state.beside.length > 1 ? '' : 'back'}`} onClick=${acts.closeBeside}>← 返回</button><span class="grow"></span>
        ${actions}
        <button class="icon shut" title="关闭（Esc）" aria-label="关闭" onClick=${acts.closeAllBeside}><${Cross} /></button>
      </div>
      <div class="row mt8 said">${mark}<div class="col grow">${over && html`<div class="tiny muted">${over}</div>`}<div class="strong title">${title}</div>${sub && html`<div class="facts tiny muted">${sub}</div>`}</div></div>
      ${children}
    </div>`
}
