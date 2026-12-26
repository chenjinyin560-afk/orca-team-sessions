/**
 * One thing to choose out of many that can have long names: a field that says what is chosen, and under it, once it is
 * pressed, all of them, one below the other, in groups and with a search. Each has its whole name, and under that what
 * tells it from others that are called alike. One that cannot be chosen now says why.
 */
import { html, useLayoutEffect, useRef, useState, type Child } from '../lib/preact-htm.mjs'
import { Check, Down } from './icons'
import { Pop } from './pop'

/** `more`: under its name. `mark`: before it. `why`: it cannot be chosen now, and why. `words`: what it is found by, beside what can be read on it. */
export type Option = { id: string; name: string; more?: Child; mark?: Child; why?: string; words?: string }
/** `title`: what those in it have in common; '' for what belongs to nothing. */
export type Options = { title: string; options: Option[] }

type Props = {
  /** What is chosen here, for whoever cannot see the field. */
  label: string
  value: string | null
  groups: Options[]
  pick: (id: string) => void
  /** What the field says while nothing is chosen. */
  hint?: string
  /** What is chosen, where it is none of those that can be chosen now. */
  now?: Pick<Option, 'name' | 'more' | 'mark'>
  /** What the search says; with it, it is there however few there are. */
  find?: string
  /** What stands there in the place of them: that they are being read, or why there are none. */
  none?: string
  /** One thing more that can be done, under all of them. `Fill`: what it wants to know first, in the same place. */
  last?: { name: string; act?: () => void; Fill?: (given: { back: () => void; close: () => void }) => Child }
  disabled?: boolean
  /** In a line with buttons: these words and a small arrow, and no field around them. */
  quiet?: string
}

/** With more than so many there is a search; and so many are drawn at most, the others are found by it. */
const [SEARCHED_FROM, MOST_DRAWN] = [8, 60]

export function Picker(props: Props) {
  const { label, value, groups, hint = '选一个', now, disabled = false, quiet } = props
  const [isOpen, setOpen] = useState(false)
  const chosen = groups.flatMap(({ options }) => options).find(({ id }) => id === value) ?? now
  return html`
    <span class="pick-anchor">
      <button class=${quiet ? 'btn sm ghost pick-quiet' : 'input wide pick'} aria-haspopup="dialog" aria-expanded=${isOpen} aria-label=${`${label}：${chosen?.name ?? hint}`} title=${chosen?.name} disabled=${disabled} onClick=${() => setOpen(!isOpen)}>
        ${quiet ? html`<span class="cut">${quiet}</span>` : chosen ? html`<${Said} one=${chosen} />` : html`<span class="grow muted">${hint}</span>`}<${Down} /></button>
      ${isOpen && html`<${Pop} label=${label} role="dialog" isWide onClose=${() => setOpen(false)}><${Inside} ...${props} close=${() => setOpen(false)} /><//>`}
    </span>`
}

const Said = ({ one: { name, more, mark } }: { one: Pick<Option, 'name' | 'more' | 'mark'> }) => html`
  ${mark && html`<span class="tool pick-mark">${mark}</span>`}<span class="col grow"><span class="lines2 anywhere">${name}</span>${more && html`<span class="tiny muted">${more}</span>`}</span>`

function Inside({ label, value, groups, pick, find, none, last, close }: Props & { close: () => void }) {
  const [words, setWords] = useState('')
  const [isFilling, setFilling] = useState(false)
  const box = useRef<HTMLElement | null>(null)
  const all = groups.flatMap(({ options }) => options)
  const { shown, left } = narrowed(groups, words)
  const isSearched = all.length > 0 && (find !== undefined || all.length > SEARCHED_FROM)
  const Fill = last?.Fill
  /** What the arrow keys go through. One that cannot be chosen is among them: why, has to be read by whoever has no pointer, too. */
  const lines = () => [...box.current!.querySelectorAll<HTMLElement>('.pick-one')]
  // What it wants to know takes the place of the list, and the other way round: the focus goes with it.
  const wasFilling = useRef(false)
  useLayoutEffect(() => {
    if (wasFilling.current !== isFilling) box.current!.querySelector<HTMLElement>('input, select, button')?.focus()
    wasFilling.current = isFilling
  }, [isFilling])

  const take = ({ id, why }: Option) => {
    if (why) return
    close()
    if (id !== value) pick(id)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.isComposing || isFilling) return
    const search = box.current!.querySelector('input')
    const [all, at] = [lines(), lines().indexOf(event.target as HTMLElement)]
    if (event.key === 'Enter' && event.target === search) {
      event.preventDefault()
      return all.find((one) => one.getAttribute('aria-disabled') !== 'true' && one.getAttribute('role') === 'option')?.click()
    }
    if (event.key === 'ArrowUp' && at === 0 && search) {
      event.preventDefault()
      return search.focus()
    }
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, ...(at >= 0 && { Home: 0, End: all.length - 1 }) }[event.key]
    if (to !== undefined) {
      event.preventDefault()
      event.stopPropagation() // what lies under it has arrow keys of its own
      return all[Math.max(0, Math.min(to, all.length - 1))]?.focus()
    }
    // Whoever goes on typing looks for something: the letter goes into the search.
    if (at >= 0 && search && event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) search.focus()
  }

  // Called, and no element of its own: whoever gives it writes it anew with each drawing, and as an element it would be a new one each time, which
  // begins from the start, reads what it needs, and with the answer is drawn anew, for ever.
  if (isFilling && Fill) return html`<div key="fill" class="pick-fill" ref=${box}>${Fill({ back: () => setFilling(false), close })}</div>`
  return html`
    <div key="all" ref=${box} onKeyDown=${onKey}>
      ${isSearched && html`<input class="input pick-find" type="search" aria-label=${`${label}：搜索`} placeholder=${find ?? '搜索'} value=${words} onInput=${(event: Event) => setWords((event.target as HTMLInputElement).value)} />`}
      ${all.length === 0 ? html`<div class="pick-none small muted" role="status">${none ?? '现在没有可以选的'}</div>` : html`
        <div role="listbox" aria-label=${label}>${shown.map(({ title, options }) => html`
          <div key=${title} role="group" aria-label=${title || undefined}>
            ${title && html`<div class="pick-title tiny muted" aria-hidden="true">${title}</div>`}
            ${options.map((one) => html`
              <button key=${one.id} class="pick-one" role="option" aria-selected=${one.id === value} aria-disabled=${Boolean(one.why)} data-first=${one.id === value && !isSearched} title=${one.name} onClick=${() => take(one)}>
                <span class="pick-tick">${one.id === value && html`<${Check} />`}</span><${Said} one=${one.why ? { ...one, more: one.why } : one} /></button>`)}
          </div>`)}</div>`}
      ${words && shown.length === 0 ? html`<div class="pick-none small muted" role="status">没有找到</div>` : left > 0 && html`<div class="pick-none tiny muted">还有 ${left} 个，搜名字就能找到</div>`}
      ${last && html`<div class="line"></div><button class="pick-one pick-last" onClick=${() => { if (Fill) return setFilling(true); close(); last.act?.() }}>${last.name}</button>`}
    </div>`
}

const spoken = (part: Child) => (typeof part === 'string' ? part : '')
/** Those that have all of the words somewhere in them, by their groups. */
function narrowed(groups: Options[], typed: string): { shown: Options[]; left: number } {
  const words = typed.trim().toLowerCase().split(/\s+/)
  const isFound = (title: string, { name, more, words: others = '' }: Option) => {
    const text = `${title} ${name} ${spoken(more)} ${others}`.toLowerCase()
    return words.every((word) => text.includes(word))
  }
  const found = groups.map(({ title, options }) => ({ title, options: options.filter((one) => isFound(title, one)) })).filter(({ options }) => options.length > 0)
  let room = MOST_DRAWN
  const shown = found.flatMap(({ title, options }) => {
    const drawn = options.slice(0, room)
    room -= drawn.length
    return drawn.length > 0 ? [{ title, options: drawn }] : []
  })
  const count = (some: Options[]) => some.reduce((sum, { options }) => sum + options.length, 0)
  return { shown, left: count(found) - count(shown) }
}
