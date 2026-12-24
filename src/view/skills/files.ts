/** The files of a skill as they are shown: all of them, or what is different in them. Nothing of it is run or opened. */
import type { FileChange, ShownFile } from '../../skills/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { sizeWords } from './words'

/** The files, each unfolded by a press: what runs stands first and says so. */
export function FileList({ files, isOpen = false }: { files: ShownFile[]; isOpen?: boolean }) {
  const [shown, setShown] = useState(isOpen ? 0 : -1)
  return html`
    <div class="skills-files">${files.map(({ path, text, runs, size, isCut }, nth) => html`
      <div key=${path}>
        <button class="skills-file" aria-expanded=${shown === nth} onClick=${() => setShown(shown === nth ? -1 : nth)}>
          <span class="tri">${shown === nth ? '▾' : '▸'}</span><span class="mono cut grow" title=${path}>${path}</span>${runs && html`<span class="chip warn">会运行</span>`}</button>
        ${shown === nth && html`<div class="code">${text ?? `不是文字，${sizeWords(size)}，这里看不了`}${isCut ? '\n…（后面还有，这里只显示开头）' : ''}</div>`}
      </div>`)}</div>`
}

export function Changes({ changes }: { changes: FileChange[] }) {
  return html`${changes.map(({ path, how, runs, lines, isCut }) => html`
    <div key=${path} class="mt8">
      <div class="skills-checkline"><span class="mono cut grow" title=${path}>${path}</span><span class="small muted">${how}</span>${runs && html`<span class="chip warn">会运行</span>`}</div>
      ${lines.length > 0 && html`<div class="code skills-diff">${lines.map((line, nth) => html`<div key=${nth} class=${line[0] === '+' ? 'plus' : line[0] === '-' ? 'minus' : ''}>${line}</div>`)}${isCut && html`<div class="muted">…（还有更多）</div>`}</div>`}
    </div>`)}`
}
