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
  /** More classes, of the list that it is in. */
  looks?: string
  /** In front: a face, or the mark of an agent. */
  lead?: Child
  title: string
  /** In the place of the title: the field in which it gets another one. */
  field?: Child
  /** Right behind the title: small buttons, each to what this belongs to. */
  marks?: Child
  /** On the right of the title, a few words: when. */
  at?: string
  /** Under the title, in grey, two lines at most: words that tell it from others. */
  sub?: Child
  /** One line only, and nothing under the title. */
  isLine?: boolean
  /** At the right, under when: how it is, in one word. */
  is?: Child
  /** Buttons that take the place of the time while it is pointed at, before its ⋯: what is done most with it, one or two. */
  quick?: Child
  /** Under all that: what is wrong with it, and what can be done about that. Where all is well there is nothing. */
  below?: Child
  /** For one with a word about what it is and a button or two: the title has all of the width, when it was stands beside `sub`, and `below` and `acts` are the last line. */
  isStacked?: boolean
  /** With `isStacked`: over that last line, what has to be read whole before its button is pressed. */
  whole?: Child
  /** There is something new in it: a dot before its title. */
  isNew?: boolean
  /** It counts less than the others. */
  isFaint?: boolean
  /** Its buttons, two at most. They stand on the right, and under the words where these would have too little room. */
  acts?: Child
  /** Its ⋯: either what the panel's own menu is about (`menuOn(…)`), which a right-click opens as well, or entries. */
  menu?: ReturnType<typeof menuOn>
  items?: () => (MenuItem | null | false)[]
}

export function Row({ id, open, isOn = false, looks: more, lead, title, field, marks, at, sub, isLine = false, is, quick, below, isStacked = false, whole, isNew = false, isFaint = false, acts, menu, items }: Given) {
  const looks = ['item u-row', isOn && 'cur', isLine && 'u-line', isStacked && 'u-stack', is !== undefined && 'u-two', isFaint && 'u-faint', more].filter(Boolean).join(' ')
  const when = at && html`<span class="u-at">${at}</span>`
  const dot = isNew && html`<i class="unseen" role="img" aria-label="有新的" title="有新的"></i>`
  const dots = menu ? html`<${More} />` : items && html`<${MenuButton} label="更多操作" look="icon more" items=${items} />`
  const top = (end: Child) => html`<div class="u-top">${field || html`${dot}<span class=${`t grow ${isLine ? 'cut' : 'lines2'}`} title=${title}>${title}</span>${marks}`}${end}</div>`
  return html`
    <div class=${looks} data-key=${id} aria-current=${isOn ? 'true' : undefined} ...${pressed(open)} ...${menu ?? {}}>
      ${lead && html`<span class="u-lead">${lead}</span>`}
      ${isStacked ? html`
        <div class="u-words">${top(null)}<div class="u-top"><div class="u-sub cut">${sub}</div>${when}</div>${whole && html`<div class="u-whole small words">${whole}</div>`}
          <div class="u-end"><div class="u-tags">${below}</div><div class="u-acts">${acts}${dots}</div></div></div>` : html`
        <div class="u-words">${top(is === undefined ? when : null)}${sub && html`<div class="u-sub lines2">${sub}</div>`}${below && html`<div class="u-below">${below}</div>`}</div>
        ${(is || (is !== undefined && at)) && html`<div class="u-far">${when}<span class="u-is">${is}</span></div>`}${quick && html`<div class="u-quick">${quick}</div>`}${acts && html`<div class="u-acts">${acts}</div>`}${dots}`}
    </div>`
}

/** Stands right before its rows, with nothing wrapped around them, and stays on top while they go by. `note`: small words that tell it from another one of the same name. `whole`: all of its name, for whoever points at it. `menu`: as of a row. `looks`: more classes, of the list that it is in; `more`: what else is said of it there. */
export function Group({ title, whole = title, note, count, isFolded, onToggle, menu, looks = '', more = {}, children }: { title: string; whole?: string; note?: Child; count?: number | string; isFolded?: boolean; onToggle?: () => void; menu?: ReturnType<typeof menuOn>; looks?: string; more?: Record<string, string>; children?: Child }) {
  const words = html`<span class="cut" title=${whole}>${title}</span>${note && html`<span class="u-note cut">${note}</span>`}<span class="grow"></span>${count !== undefined && html`<span class="u-count">${count}</span>`}`
  return onToggle
    ? html`<div class=${`u-group ${looks}`.trim()} ...${more} ...${menu ?? {}}><button class="u-fold" aria-expanded=${!isFolded} onClick=${onToggle}><${Chevron} />${words}</button>${children}${menu && html`<${More} />`}</div>`
    : html`<div class="u-group"><h3 class="u-fold">${words}</h3>${children}</div>`
}

/** The last line of a group of which only the first are drawn. */
export const Further = ({ count, onPress }: { count: number; onPress: () => void }) => html`<button class="u-further" onClick=${onPress}>再看 ${count} 个</button>`
