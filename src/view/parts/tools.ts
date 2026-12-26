/** What stands behind the switch of a page, small: a search and a choice of which of them are listed. Each takes room only while it is used. */
import { html, useLayoutEffect, useRef, useState, type Child } from '../lib/preact-htm.mjs'
import { Check, Funnel, Search } from './icons'
import { Pop } from './pop'
import { SearchBox } from './search-box'
import { areListsHidden } from './sides'

/** A button, and the box in its place once it is pressed or there are words in it. Ctrl+F leads there as well, on a Mac Cmd+F, as to every box over a list. */
export function SearchTool({ name, hint, words, onType }: { name: string; hint: string; words: string; onType: (words: string) => void }) {
  const [isOpen, setOpen] = useState(false)
  const box = useRef<HTMLElement | null>(null)
  const isShown = isOpen || words !== ''
  useLayoutEffect(() => {
    if (isOpen) box.current?.querySelector('input')?.focus()
  }, [isOpen])
  useLayoutEffect(() => {
    if (isShown) return // the box hears it by itself then
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'f' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.defaultPrevented) return
      if (areListsHidden() || document.querySelector('[aria-modal=true], [role=menu]') || document.querySelector('.right')?.contains(document.activeElement)) return
      event.preventDefault()
      setOpen(true)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isShown])
  if (!isShown) return html`<button class="icon" title=${hint} aria-label=${name} onClick=${() => setOpen(true)}><${Search} /></button>`
  /** An empty one is closed when somebody goes elsewhere, or with Escape. */
  const leave = ({ relatedTarget }: FocusEvent) => { if (words === '' && !box.current?.contains(relatedTarget as Node | null)) setOpen(false) }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
    event.preventDefault()
    setOpen(false)
  }
  return html`<div class="search-tool" ref=${box} onFocusOut=${leave} onKeyDown=${onKey}><${SearchBox} name=${name} hint=${hint} words=${words} isSearching=${false} onType=${onType} onEnter=${() => {}} /></div>`
}

/** `value`: the one that is chosen; undefined: all of them. */
export type FilterChoices = { title: string; value: string | undefined; all: { id: string; name: string }[]; pick: (id: string | undefined) => void }

/** Which of them are listed: of each kind one, or all. A dot says that not all of them are. `clear`: what takes all of that back. */
export function FilterTool({ hint, choices, clear }: { hint: string; choices: FilterChoices[]; clear: Child }) {
  const [isOpen, setOpen] = useState(false)
  const count = choices.filter(({ value }) => value !== undefined).length
  return html`
    <span class="pick-anchor filter-tool">
      <button class=${`icon ${count > 0 ? 'on' : ''}`} title=${hint} aria-label=${count > 0 ? `筛选，选了 ${count} 样` : '筛选'} aria-haspopup="dialog" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}><${Funnel} />${count > 0 && html`<i class="unseen in-icon"></i>`}</button>
      ${isOpen && html`
        <${Pop} label="筛选" side="right" role="dialog" onClose=${() => setOpen(false)}>
          ${choices.filter(({ all }) => all.length > 0).map(({ title, value, all, pick }) => html`
            <div key=${title} role="group" aria-label=${title}><div class="pick-title tiny muted">${title}</div>
              ${all.map(({ id, name }) => html`
                <button key=${id} class="pick-one" aria-pressed=${value === id} title=${name} onClick=${() => pick(value === id ? undefined : id)}>
                  <span class="pick-tick">${value === id && html`<${Check} />`}</span><span class="cut grow">${name}</span></button>`)}
            </div>`)}
          ${count > 0 && html`<div class="pad">${clear}</div>`}
        <//>`}
    </span>`
}
