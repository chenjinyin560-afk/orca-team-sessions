/** Finding something in the open conversation: a small bar over it with the words, which of how many this is, and the ways to the others. Its keys and its looks are those of Orca's chat. */
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { findIn, sameOrNext, spotOf, stepFrom, type Spot } from '../logic/find'
import { Cross } from '../parts/icons'

/** What the page around it can have the bar do. */
export type FindBarHandle = { focus(): void; close(): void }

type Props = {
  /** The conversation, and something that is another one after each time it was drawn anew. */
  box: { current: HTMLElement | null }
  drawn: unknown
  words: string
  /** There is more of the conversation than what was read. */
  hasOlder: boolean
  handle: { current: FindBarHandle | null }
  onType: (words: string) => void
  /** @param open the names of what is folded around the one that was looked at: it stays open, or it would be gone from sight */
  onClose: (open: string[]) => void
  bringUp: (range: Range, under: number) => void
}

const [ALL, THIS] = ['found', 'found-now']

/** Marks them without changing the page. A page that cannot do that still counts them, and goes from one to the next. */
function mark(name: string, ranges: Range[]): void {
  if (typeof Highlight !== 'function') return
  const marks = new Highlight()
  for (const range of ranges) marks.add(range)
  CSS.highlights.set(name, marks)
}

export function FindBar({ box, drawn, words, hasOlder, handle, onType, onClose, bringUp }: Props) {
  const [bar, input] = [useRef<HTMLElement | null>(null), useRef<HTMLInputElement | null>(null)]
  /** What had the focus before gets it back. */
  const [before] = useState(() => document.activeElement as HTMLElement | null)
  const found = useRef<Range[]>([])
  const spot = useRef<Spot | null>(null)
  const searched = useRef<string | null>(null)
  const [{ at, count }, setShown] = useState({ at: -1, count: 0 })

  const under = () => (bar.current ? bar.current.offsetTop + bar.current.offsetHeight : 0)
  const show = (next: number) => {
    const range = found.current[next]
    spot.current = range ? spotOf(range) : null
    mark(THIS, range ? [range] : [])
    setShown({ at: next, count: found.current.length })
  }
  const step = (by: 1 | -1) => {
    if (found.current.length === 0) return
    const next = stepFrom(at, found.current.length, by)
    show(next)
    bringUp(found.current[next], under())
  }
  handle.current = {
    focus() {
      input.current?.focus()
      input.current?.select()
    },
    close() {
      const range = found.current[at]
      const around: string[] = []
      for (let fold = range?.startContainer.parentElement?.closest<HTMLElement>('[data-fold]'); fold; fold = fold.parentElement?.closest<HTMLElement>('[data-fold]')) around.push(fold.dataset.fold!)
      onClose(around.filter(Boolean))
      if (range?.startContainer.isConnected) bringUp(range, 0)
      const back = before?.isConnected && box.current?.closest('.pane')?.contains(before) ? before : box.current
      back?.focus({ preventScroll: true })
    }
  }

  useLayoutEffect(() => {
    handle.current!.focus()
    return () => {
      handle.current = null
      mark(ALL, [])
      mark(THIS, [])
    }
  }, [])
  // After each time the words or the conversation changed. New words begin at what is on screen; otherwise one stays at the one that was looked at.
  useLayoutEffect(() => {
    const body = box.current!
    found.current = findIn(body, words)
    mark(ALL, found.current)
    const isNew = searched.current !== words
    searched.current = words
    const kept = !isNew && spot.current ? sameOrNext(found.current, spot.current) : -1
    const top = body.getBoundingClientRect().top
    const next = kept !== -1 ? kept : found.current.findIndex((range) => range.getBoundingClientRect().bottom >= top)
    show(next === -1 ? found.current.length - 1 : next)
    if (isNew && found.current.length > 0) bringUp(found.current[next === -1 ? found.current.length - 1 : next], under())
  }, [words, drawn])

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    step(event.shiftKey ? -1 : 1)
  }
  const isBlank = words.trim() === ''
  const button = (name: string, sign: string, by: 1 | -1) => html`<button class="icon" title=${name} aria-label=${name} disabled=${count === 0} onMouseDown=${(event: Event) => event.preventDefault()} onClick=${() => step(by)}>${sign}</button>`
  return html`
    <div class="findbar" role="search" ref=${bar}>
      <div class="row gap4">
        <input type="text" class="grow" aria-label="在对话里找" placeholder="在对话里找" value=${words} ref=${input}
          onInput=${(event: Event) => onType((event.currentTarget as HTMLInputElement).value)} onKeyDown=${onKey} />
        <span class="tiny muted" role="status">${isBlank ? '' : count === 0 ? '没有找到' : `${at + 1}/${count}`}</span>
        ${button('上一处（Shift+Enter）', '↑', -1)}${button('下一处（Enter）', '↓', 1)}
        <button class="icon" title="关掉查找（Esc）" aria-label="关掉查找" onClick=${() => handle.current!.close()}><${Cross} /></button>
      </div>
      ${hasOlder && !isBlank && html`<div class="tiny muted">只找了读出来的部分，往上翻会接着读。</div>`}
    </div>`
}
