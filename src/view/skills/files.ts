/** The files of a skill as they are shown: all of them, or what is different in them. Nothing of it is run or opened. */
import type { FileChange, ShownFile } from '../../skills/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { Down } from '../parts/icons'
import { Tag } from '../ui/states'
import { sizeWords } from './words'

/** Reads what a list of files has left out of one of them, from that letter on. */
export type More = (path: string, from: number) => Promise<{ ok: true; value: { text: string; isEnd: boolean } } | { ok: false; text: string }>
/** So many lines are there at once; most only want to know what it is about. */
const FIRST = 10

/** All of it can be read here: somebody says yes to what runs on their computer. */
function Words({ file: { path, text, isCut, size }, more }: { file: ShownFile; more: More }) {
  const [isWhole, setWhole] = useState(false)
  const [rest, setRest] = useState({ text: '', isEnd: !isCut, isReading: false, trouble: '' })
  if (text === null) return html`<div class="skills-words">${`不是文字，${sizeWords(size)}，这里看不了`}</div>`
  const all = text + rest.text
  const lines = all.split('\n')
  const isLong = lines.length > FIRST
  const go = async () => {
    setRest({ ...rest, isReading: true, trouble: '' })
    const answer = await more(path, all.length)
    setRest(answer.ok ? { text: rest.text + answer.value.text, isEnd: answer.value.isEnd, isReading: false, trouble: '' } : { ...rest, isReading: false, trouble: answer.text })
  }
  return html`
    <pre class="skills-words">${isWhole || !isLong ? all : lines.slice(0, FIRST).join('\n')}</pre>
    ${isLong && html`<button class="skills-end" onClick=${() => setWhole(!isWhole)}>${isWhole ? '收起' : rest.isEnd ? `展开到底（还有 ${lines.length - FIRST} 行）` : '展开'}</button>`}
    ${(isWhole || !isLong) && !rest.isEnd && html`<button class="skills-end" disabled=${rest.isReading} onClick=${() => void go()}>${rest.isReading ? '正在读…' : '后面还有，接着看'}</button>`}
    ${rest.trouble && html`<div class="small dangerfg inset" role="alert">${rest.trouble}</div>`}`
}

/** Each unfolded by a press. `opens`: which of them are open from the start. */
export function FileList({ files, more, opens = (nth) => nth === 0 }: { files: ShownFile[]; more: More; opens?: (nth: number, file: ShownFile) => boolean }) {
  return html`<div class="skills-files">${files.map((file, nth) => html`<${OneFile} key=${file.path} file=${file} more=${more} isFirstOpen=${opens(nth, file)} />`)}</div>`
}

function OneFile({ file, more, isFirstOpen }: { file: ShownFile; more: More; isFirstOpen: boolean }) {
  const { path, runs, size, text, isCut } = file
  const [isOpen, setOpen] = useState(isFirstOpen)
  return html`
    <div class="skills-file">
      <button class="skills-name" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>
        <span class="mono cut grow" title=${path}>${path}</span>${runs && html`<${Tag} tone="warn">会运行<//>`}<span class="tiny muted">${text === null || isCut ? sizeWords(size) : `${text.split('\n').length} 行`}</span><${Down} /></button>
      ${isOpen && html`<${Words} file=${file} more=${more} />`}
    </div>`
}

export function Changes({ changes }: { changes: FileChange[] }) {
  return html`<div class="skills-files">${changes.map(({ path, how, runs, lines, isCut }) => html`
    <div key=${path} class="skills-file">
      <div class="skills-name"><span class="mono cut grow" title=${path}>${path}</span>${runs && html`<${Tag} tone="warn">会运行<//>`}<span class="tiny muted">${how}</span></div>
      ${lines.length > 0 && html`<div class="skills-words skills-diff">${lines.map((line, nth) => html`<div key=${nth} class=${line[0] === '+' ? 'plus' : line[0] === '-' ? 'minus' : ''}>${line}</div>`)}${isCut && html`<div class="muted">…（还有更多，全文在下面）</div>`}</div>`}
    </div>`)}</div>`
}
