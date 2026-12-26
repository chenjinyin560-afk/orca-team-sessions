/** Something that takes much room: closed, or only its beginning, until someone wants to see it. */
import type { Child } from '../lib/preact-htm.mjs'
import { html } from '../lib/preact-htm.mjs'

/** What is open and what is closed in a session, as its reader left it, by the name of each. Whatever nobody has touched is not in it. */
export type Folds = Record<string, boolean>
/** `onFold`: the reader opens or closes something; `whole` is all of it on the page. */
export type Folding = { folds: Folds; onFold: (name: string, isOpen: boolean, whole: HTMLElement) => void }

/** Whether something is open, and what a press on its button does. The button is somewhere in the element that has `data-fold`, which is all of it. */
export function opening(name: string, { folds, onFold }: Folding): [isOpen: boolean, toggle: (event: Event) => void] {
  const isOpen = folds[name] ?? false
  return [isOpen, (event) => onFold(name, !isOpen, (event.currentTarget as HTMLElement).closest<HTMLElement>('[data-fold]')!)]
}

/** Closed until its head is pressed; what is in it is drawn only then. `isWanted`: it is open for as long as this is so, because something in it is looked for. */
export function Folded({ name, head, isWanted = false, folding, children }: { name: string; head: Child; isWanted?: boolean; folding: Folding; children?: Child }) {
  const [isOpened, toggle] = opening(name, folding)
  const isOpen = isOpened || isWanted
  return html`
    <div class="folded" data-fold=${name}>
      <button class="fold" aria-expanded=${isOpen ? 'true' : 'false'} onClick=${toggle}><span class="tri">${isOpen ? '▾' : '▸'}</span>${head}</button>
      ${isOpen && html`<div class="inner">${children}</div>`}
    </div>`
}
