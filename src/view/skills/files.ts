/** The files of a skill as they are shown: all of them, or what is different in them. Nothing of it is run or opened. */
import type { FileChange, ShownFile } from '../../skills/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { sizeWords } from './words'

/** Reads what a list of files has left out of one of them, from that letter on. */
export type More = (path: string, from: number) => Promise<{ ok: true; value: { text: string; isEnd: boolean } } | { ok: false; text: string }>

/** All of it can be read here: somebody says yes to what runs on their computer. */
function Words({ file: { path, text, isCut, size }, more }: { file: ShownFile; more: More }) {
  const [rest, setRest] = useState({ text: '', isEnd: !isCut, isReading: false, trouble: '' })
  if (text === null) return html`<div class="code">${`不是文字，${sizeWords(size)}，这里看不了`}</div>`
  const go = async () => {
    setRest({ ...rest, isReading: true, trouble: '' })
    const answer = await more(path, text.length + rest.text.length)
    setRest(answer.ok ? { text: rest.text + answer.value.text, isEnd: answer.value.isEnd, isReading: false, trouble: '' } : { ...rest, isReading: false, trouble: answer.text })
  }
  return html`
    <div class="code">${text + rest.text}${!rest.isEnd && '\n…'}</div>
    ${!rest.isEnd && html`<button class="btn sm mt4" disabled=${rest.isReading} onClick=${() => void go()}>${rest.isReading ? '正在读…' : '后面还有，接着看'}</button>`}
    ${rest.trouble && html`<div class="small dangerfg" role="alert">${rest.trouble}</div>`}`
}

/** The files, each unfolded by a press: what runs stands first and says so. */
export function FileList({ files, more, isOpen = false }: { files: ShownFile[]; more: More; isOpen?: boolean }) {
  const [shown, setShown] = useState(isOpen ? 0 : -1)
  return html`
    <div class="skills-files">${files.map((file, nth) => { const { path, runs } = file; return html`
      <div key=${path}>
        <button class="skills-file" aria-expanded=${shown === nth} onClick=${() => setShown(shown === nth ? -1 : nth)}>
          <span class="tri">${shown === nth ? '▾' : '▸'}</span><span class="mono cut grow" title=${path}>${path}</span>${runs && html`<span class="chip warn">会运行</span>`}</button>
        ${shown === nth && html`<${Words} file=${file} more=${more} />`}
      </div>` })}</div>`
}

export function Changes({ changes }: { changes: FileChange[] }) {
  return html`${changes.map(({ path, how, runs, lines, isCut }) => html`
    <div key=${path} class="mt8">
      <div class="skills-checkline"><span class="mono cut grow" title=${path}>${path}</span><span class="small muted">${how}</span>${runs && html`<span class="chip warn">会运行</span>`}</div>
      ${lines.length > 0 && html`<div class="code skills-diff">${lines.map((line, nth) => html`<div key=${nth} class=${line[0] === '+' ? 'plus' : line[0] === '-' ? 'minus' : ''}>${line}</div>`)}${isCut && html`<div class="muted">…（还有更多）</div>`}</div>`}
    </div>`)}`
}
