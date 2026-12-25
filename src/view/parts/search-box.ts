/** The box over a list that it is searched with, with the keys that lead into it and out of it. */
import { html, useLayoutEffect, useRef } from '../lib/preact-htm.mjs'
import { Cross, Search } from './icons'
import { toFirstRow } from './rows'
import { areListsHidden } from './sides'

/**
 * Ctrl+F, on a Mac Cmd+F, leads to the search box with its words selected, as in Orca's lists: while the box is in sight,
 * nothing lies over it, and the reader is not in the session beside it, where finding something is another matter.
 */
function useFindKey(box: { current: HTMLInputElement | null }): void {
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'f' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.defaultPrevented) return
      if (areListsHidden() || document.querySelector('[aria-modal=true], [role=menu]') || document.querySelector('.right')?.contains(document.activeElement)) return
      event.preventDefault()
      box.current?.focus()
      box.current?.select()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
}

/**
 * `onType` is told of every change, and whether a word is being put together, as from pinyin, and is none yet; `onEnter`:
 * the words are not to be waited for any longer. `hint`: what they are looked for in.
 */
export function SearchBox({ name, hint, words, isSearching, onType, onEnter }: { name: string; hint: string; words: string; isSearching: boolean; onType: (words: string, isComposing?: boolean) => void; onEnter: () => void }) {
  const box = useRef<HTMLInputElement | null>(null)
  useFindKey(box)
  const empty = () => {
    onType('')
    box.current?.focus()
  }
  /** While the box has words, Escape is for them, as in Orca's Session History; and what was found is a key away. */
  const onKey = (event: KeyboardEvent) => {
    if (event.isComposing) return
    if (event.key === 'Enter') onEnter()
    else if (event.key === 'Escape' && words) empty()
    else if (event.key !== 'ArrowDown' || !toFirstRow()) return
    event.preventDefault()
  }
  return html`
    <div class="searchbox grow">
      <span class="muted"><${Search} /></span>
      <input type="search" ref=${box} aria-label=${name} placeholder=${hint} value=${words}
        onInput=${(event: InputEvent) => onType((event.target as HTMLInputElement).value, event.isComposing)}
        onCompositionEnd=${(event: Event) => onType((event.target as HTMLInputElement).value)} onKeyDown=${onKey} />
      ${isSearching && html`<span class="spin quiet" role="img" aria-label="正在搜索"></span>`}
      ${words && html`<button class="icon" title="清空搜索" aria-label="清空搜索" onClick=${empty}><${Cross} /></button>`}
    </div>`
}
