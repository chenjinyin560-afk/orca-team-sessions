/**
 * What an agent wrote, drawn as the little Markdown it is: paragraphs, headings, lists, tables, code, bold and links.
 * Every piece of it is put into the page as text. Also words as they were typed, in which only addresses are more than words.
 */
import type { Cut } from '../../protocol'
import type { Child } from '../lib/preact-htm.mjs'
import { html, useMemo } from '../lib/preact-htm.mjs'
import { markdown, marked, plainRuns, type Block, type Run } from '../logic/markdown'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'

export type OnLink = (address: string) => void

/** An address is opened by Orca, which asks first; the page itself never leaves for it. */
function run({ text, bold, code, href, hit }: Run, onLink: OnLink): Child {
  const words = hit ? html`<mark>${text}</mark>` : text
  const styled = code ? html`<code>${words}</code>` : bold ? html`<b>${words}</b>` : words
  if (!href) return styled
  const follow = (event: Event) => {
    event.preventDefault()
    onLink(href)
  }
  return html`<a class="link" href=${href} title=${href} onClick=${follow}>${styled}</a>`
}

function block(one: Block, onLink: OnLink): Child {
  const runs = (all: Run[]) => all.map((each) => run(each, onLink))
  if (one.kind === 'heading') return html`<div class=${`h h${one.level}`} role="heading" aria-level=${one.level}>${runs(one.runs)}</div>`
  if (one.kind === 'code') return html`<pre class="code"><${More} />${runs(one.runs)}</pre>`
  if (one.kind === 'list') {
    const items = one.items.map((item) => html`<li>${runs(item)}</li>`)
    return one.ordered ? html`<ol>${items}</ol>` : html`<ul>${items}</ul>`
  }
  if (one.kind === 'table') {
    return html`<div class="tablebox"><table>${one.rows.map((row, at) => html`<tr>${row.map((cell) => (at === 0 && one.rows.length > 1 ? html`<th>${runs(cell)}</th>` : html`<td>${runs(cell)}</td>`))}</tr>`)}</table></div>`
  }
  return html`<p>${runs(one.runs)}</p>`
}

/** `sought`: the words to mark. It is laid out anew only when the text or those words change. */
export function Markdown({ text, cut, sought, onLink }: { text: string; cut?: Cut; sought: string[]; onLink: OnLink }) {
  const blocks = useMemo(() => marked(markdown(text), sought), [text, sought])
  return html`<div class="md" ...${menuOn({ kind: 'words', text, isCut: Boolean(cut) })}><${More} />${blocks.map((one) => block(one, onLink))}</div>`
}

/** A text as it stands. An address in it can be followed, whoever wrote it. */
export const plain = (text: string, sought: string[], onLink: OnLink): Child => plainRuns(text, sought).map((one) => run(one, onLink))

/** Words as they were typed, line breaks and all. */
export function Words({ text, sought, onLink }: { text: string; sought: string[]; onLink: OnLink }) {
  return html`<div class="words">${plain(text, sought, onLink)}</div>`
}
