/** The head of what is open beside a list: what it is, how it is, and what can be done with it. */
import { html, type Child } from '../lib/preact-htm.mjs'
import { Back, Cross } from '../parts/icons'

type Given = {
  title: string
  /** In front of the title: a face, or the mark of an agent. */
  lead?: Child
  /** Under it, in grey: whose it is, and where. */
  meta?: Child
  /** Before those words: a `Tag`, only where something is not as it should be. */
  tag?: Child
  /** The buttons, the main one first, and behind them the ⋯ (`MenuButton`). */
  acts?: Child
  /** The ⋯ where there are no buttons beside it: at the end of the title. */
  more?: Child
  /** Back to the list, where that is not on screen (narrow), or to what this was opened from (`isDeeper`). */
  back: () => void
  isDeeper?: boolean
  /** Closes it, where the list is beside it. */
  close?: () => void
  /** What stays under it while the rest scrolls. */
  children?: Child
}

export function DetailHead({ title, lead, meta, tag, acts, more, back, isDeeper = false, close, children }: Given) {
  return html`
    <header class="u-head">
      <div class="u-title">
        <button class=${`icon ${isDeeper ? '' : 'back'}`} title="返回" aria-label="返回" onClick=${back}><${Back} /></button>
        ${lead && html`<span class="u-lead">${lead}</span>`}
        <div class="grow"><h2 class="title lines2" title=${title}>${title}</h2>${(tag || meta) && html`<div class="u-meta">${tag}${meta}</div>`}</div>
        ${more}
        ${close && html`<button class="icon shut" title="关闭（Esc）" aria-label="关闭" onClick=${close}><${Cross} /></button>`}
      </div>
      ${acts && html`<div class="row gap6 wrap">${acts}</div>`}
      ${children}
    </header>`
}
