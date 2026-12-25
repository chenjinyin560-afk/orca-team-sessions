/** What the lists of every page are made of: a row, and the head of a group of them. How they are used, README.md beside this file says. */
import { html, type Child } from '../lib/preact-htm.mjs'
import type { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { Chevron } from '../parts/icons'
import { MenuButton, type MenuItem } from '../parts/pop'
import { pressed } from '../parts/rows'

type Given = {
  /** What it opens, by the name that it has beside the lists (`keyOfBeside`, the key of a session): the focus is back at it when that is closed. */
  id: string
  /** A press on it, wherever on it no button stands. */
  open: () => void
  /** What it opens is open now. */
  isOn?: boolean
  /** In front: a face, or the mark of an agent. */
  lead?: Child
  title: string
  /** On the right of the title, a few words: when. */
  at?: string
  /** Under the title, in grey, two lines at most: words that tell it from others. */
  sub?: Child
  /** One line only, and nothing under the title. */
  isLine?: boolean
  /** Under all that: what is wrong with it, and what can be done about that. Where all is well there is nothing. */
  below?: Child
  /** For one with a word about what it is and a button or two: the title has all of the width, when it was stands beside `sub`, and `below` and `acts` are the last line. */
  isStacked?: boolean
  /** There is something new in it. */
  isNew?: boolean
  /** It counts less than the others. */
  isFaint?: boolean
  /** Its buttons, two at most. They stand on the right, and under the words where these would have too little room. */
  acts?: Child
  /** Its ⋯: either what the panel's own menu is about (`menuOn(…)`), which a right-click opens as well, or entries. */
  menu?: ReturnType<typeof menuOn>
  items?: () => (MenuItem | null | false)[]
}

export function Row({ id, open, isOn = false, lead, title, at, sub, isLine = false, below, isStacked = false, isNew = false, isFaint = false, acts, menu, items }: Given) {
  const looks = ['item u-row', isOn && 'cur', isLine && 'u-line', isStacked && 'u-stack', isNew && 'new', isFaint && 'u-faint'].filter(Boolean).join(' ')
  const when = at && html`<span class="u-at">${at}</span>`
  const dot = isNew && html`<i class="unseen" role="img" aria-label="有新的" title="有新的"></i>`
  const dots = menu ? html`<${More} />` : items && html`<${MenuButton} label="更多操作" look="icon more" items=${items} />`
  const top = (end: Child) => html`<div class="u-top"><span class=${`t grow ${isLine ? 'cut' : 'lines2'}`} title=${title}>${title}</span>${dot}${end}</div>`
  return html`
    <div class=${looks} data-key=${id} aria-current=${isOn ? 'true' : undefined} ...${pressed(open)} ...${menu ?? {}}>
      ${lead && html`<span class="u-lead">${lead}</span>`}
      ${isStacked ? html`
        <div class="u-words">${top(null)}<div class="u-top"><div class="u-sub cut">${sub}</div>${when}</div>
          <div class="u-end"><div class="u-tags">${below}</div><div class="u-acts">${acts}${dots}</div></div></div>` : html`
        <div class="u-words">${top(when)}${sub && html`<div class="u-sub lines2">${sub}</div>`}${below && html`<div class="u-below">${below}</div>`}</div>
        ${acts && html`<div class="u-acts">${acts}</div>`}${dots}`}
    </div>`
}

/** Stands right before its rows, with nothing wrapped around them, and stays on top while they go by. `note`: small words that tell it from another one of the same name. `whole`: all of its name, for whoever points at it. */
export function Group({ title, whole = title, note, count, isFolded, onToggle, children }: { title: string; whole?: string; note?: Child; count?: number | string; isFolded?: boolean; onToggle?: () => void; children?: Child }) {
  const words = html`<span class="cut" title=${whole}>${title}</span>${note && html`<span class="u-note cut">${note}</span>`}<span class="grow"></span>${count !== undefined && html`<span class="u-count">${count}</span>`}`
  return onToggle
    ? html`<div class="u-group"><button class="u-fold" aria-expanded=${!isFolded} onClick=${onToggle}><${Chevron} />${words}</button>${children}</div>`
    : html`<div class="u-group"><h3 class="u-fold">${words}</h3>${children}</div>`
}

/** The last line of a group of which only the first are drawn. */
export const Further = ({ count, onPress }: { count: number; onPress: () => void }) => html`<button class="u-further" onClick=${onPress}>再看 ${count} 个</button>`
