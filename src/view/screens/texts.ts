/**
 * The long texts of a conversation: a step's command and what came of it, and what a person pasted. Each shows its
 * beginning, and all of it when that is wanted; what a page did not bring is asked for then.
 */
import type { Cut, TextPlace } from '../../protocol'
import type { Child } from '../lib/preact-htm.mjs'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { nameOf, type Wholes } from '../logic/conversation'
import { opening, type Folding } from '../parts/folded'
import { plain, type OnLink } from '../parts/markdown'

/** What the texts of a session are drawn with. `finding`: what is looked for in them, which opens what has it. */
export type Texts = Folding & { sought: string[]; finding: string; onLink: OnLink; wholes: Wholes; onWhole: (of: TextPlace) => void }

/** Whether something that is closed has what is looked for in it. */
export const has = (text: string, finding: string): boolean => finding.trim() !== '' && text.toLowerCase().includes(finding.toLowerCase())

/** Under a text that is not all there: how to get the rest, how that goes, or why nobody has it. */
export function Rest({ cut, texts }: { cut?: Cut; texts: Texts }) {
  if (!cut) return null
  const { left, lost, of } = cut
  const asked = texts.wholes[nameOf(of)]
  const more = left > 0 && !asked && html`<button class="btn sm ghost" onClick=${() => texts.onWhole(of)}>显示全部（还有 ${left} 个字）</button>`
  const failed = asked?.failure && html`<span class="dangerfg" role="alert">没读到后面的：${asked.failure.text}</span> <button class="link" onClick=${() => texts.onWhole(of)}>重试</button>`
  const gone = lost > 0 && (left === 0 || asked?.value) && html`<span class="muted">后面还有 ${lost} 个字，它的电脑没有传上来</span>`
  const tooLong = left > 0 && asked?.value && html`<span class="muted">太长了，这里只放得下开头；后面还有 ${left} 个字</span>`
  return html`<div class="rest tiny">${more}${asked?.reading ? html`<span class="muted" role="status">正在读取后面的…</span>` : failed}${tooLong}${gone}</div>`
}

/** Whether a box shows less than there is in it, also after the panel became wider or narrower. null: not known, as nothing has a height yet. */
function useIsCutOff(box: { current: HTMLElement | null }, isOpen: boolean, text: string): boolean | null {
  const [isCutOff, setCutOff] = useState<boolean | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (!element || isOpen) return
    const measure = () => {
      if (element.clientHeight > 0) setCutOff(element.scrollHeight > element.clientHeight + 1)
    }
    measure()
    const watcher = new (element.ownerDocument.defaultView!.ResizeObserver)(measure)
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [isOpen, text])
  return isCutOff
}

/** A press on “all of it”: also what the page did not bring is read then. */
function openingAll(name: string, cut: Cut | undefined, texts: Texts): [isOpen: boolean, toggle: (event: Event) => void] {
  const [isOpen, toggle] = opening(name, texts)
  return [isOpen, (event) => {
    if (!isOpen && cut && cut.left > 0 && !texts.wholes[nameOf(cut.of)]) texts.onWhole(cut.of)
    toggle(event)
  }]
}

const allOrLess = (isOpen: boolean, cut?: Cut) => (isOpen ? '收起' : `展开全部${cut && cut.left > 0 ? `（还有 ${cut.left} 个字）` : ''}`)

/** What a step was given, or what came of it: a few lines high until all of it is wanted. */
export function Code({ name, text, cut, failed = false, texts }: { name: string; text: string; cut?: Cut; failed?: boolean; texts: Texts }) {
  const box = useRef<HTMLElement | null>(null)
  const [isOpen, toggle] = openingAll(name, cut, texts)
  const isCutOff = useIsCutOff(box, isOpen, text)
  return html`
    <div class="codepiece" data-fold="">
      <pre class=${`code ${failed ? 'failed' : ''} ${isOpen ? 'all' : ''}`} ref=${box}>${plain(text, texts.sought, texts.onLink)}</pre>
      ${isOpen && html`<${Rest} cut=${cut} texts=${texts} />`}
      ${(isOpen || isCutOff || (cut && cut.left > 0)) && html`<button class="btn sm ghost" aria-expanded=${isOpen ? 'true' : 'false'} onClick=${toggle}>${allOrLess(isOpen, cut)}</button>`}
      ${!isOpen && cut && cut.left === 0 && html`<${Rest} cut=${cut} texts=${texts} />`}
    </div>`
}

/** Many words of a person: the first few lines, as in Orca's chat, so that nobody has to scroll past the rest. */
export function LongWords({ name, text, cut, texts, children }: { name: string; text: string; cut?: Cut; texts: Texts; children?: Child }) {
  const box = useRef<HTMLElement | null>(null)
  const [isOpened, toggle] = openingAll(name, cut, texts)
  const isOpen = isOpened || has(text, texts.finding)
  const isCutOff = useIsCutOff(box, isOpen, text)
  // Many letters may still fit where the panel is wide.
  const fits = !isOpen && isCutOff === false && !(cut && cut.left > 0)
  return html`
    <div data-fold=${name}>
      <div class=${isOpen ? '' : fits ? 'clipped' : 'clipped faded'} ref=${box}>${children}</div>
      ${isOpen && html`<${Rest} cut=${cut} texts=${texts} />`}
      ${!fits && html`<div class="unfold"><button class="btn sm ghost" aria-expanded=${isOpen ? 'true' : 'false'} onClick=${toggle}>${allOrLess(isOpen, cut)}</button></div>`}
    </div>`
}
