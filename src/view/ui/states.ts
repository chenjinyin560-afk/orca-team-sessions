/** What stands where there is nothing to list yet, or nothing at all, or where something is wrong; and the small signs. */
import { html, useLayoutEffect, useRef, useState, type Child } from '../lib/preact-htm.mjs'
import { Alarm, Check } from '../parts/icons'

export type Tone = 'ok' | 'warn' | 'info' | 'danger' | 'muted'

/** Nothing is there: what would be, in one sentence, and one thing that can be done about it. */
export function Nothing({ icon, title, children, act }: { icon?: Child; title: string; children?: Child; act?: Child }) {
  return html`
    <div class="u-nothing">${icon && html`<span class="u-pic" aria-hidden="true">${icon}</span>`}
      <b>${title}</b>${children && html`<div class="small muted">${children}</div>`}${act && html`<div class="row gap6 wrap mt4">${act}</div>`}</div>`
}

/** Rows that are being read, for the first time: their place. What was read before stays on screen while it is read again. `doing`: words for all to see, where it can take long. */
export function Waiting({ rows = 5, what = '', doing }: { rows?: number; what?: string; doing?: string }) {
  return html`
    <div class="u-waiting" role="status">${doing ? html`<div class="small muted">${doing}</div>` : html`<span class="u-heard">正在读取${what}……</span>`}
      ${Array.from({ length: rows }, (_, nth) => html`<div key=${nth} class="u-ghost" aria-hidden="true"><i></i><span><i></i><i></i></span></div>`)}
    </div>`
}

/** Something was not done, or not read: what, why, and what can be pressed now. */
export function Problem({ what, why, children }: { what: string; why?: Child; children?: Child }) {
  return html`
    <div class="u-problem" role="alert"><${Alarm} /><b>${what}</b>${why && html`<div class="small">${why}</div>`}${children && html`<div class="row gap6 wrap mt4">${children}</div>`}</div>`
}

/** Something to know before one goes on; `act`: one button. */
export const Hint = ({ tone = 'info', act, children }: { tone?: 'info' | 'warn'; act?: Child; children?: Child }) => html`
  <div class=${`u-hint ${tone}`}><div class="grow">${children}</div>${act}</div>`

/** A word that says how something is. Where all is as it should be there is none. */
export const Tag = ({ tone = 'muted', isGoingOn = false, icon, title, children }: { tone?: Tone; isGoingOn?: boolean; icon?: Child; title?: string; children?: Child }) => html`
  <span class=${`u-tag ${tone}`} title=${title}>${icon}${isGoingOn && html`<span class="spin" aria-hidden="true"></span>`}${children}</span>`

/** To choose a row with others. `why`: it cannot be chosen now, and why. */
export const TickBox = ({ isOn, name, why = '', onPress }: { isOn: boolean; name: string; why?: string; onPress: () => void }) => html`<button class=${`u-tick ${isOn ? 'on' : ''}`} role="checkbox" aria-checked=${isOn} aria-label=${name} title=${why || undefined} disabled=${why !== ''} onClick=${onPress}>${isOn && html`<${Check} />`}</button>`

/** What goes on now, at which step it is. */
export const Going = ({ children }: { children?: Child }) => html`<div class="u-going" role="status"><span class="spin quiet" aria-hidden="true"></span><span>${children}</span></div>`

/** For so long 已保存 stands there. */
const SAVED_FOR = 2_500
/** Says 已保存 for a moment, each time that `times` grows. */
export function Saved({ times }: { times: number }) {
  const [isShown, show] = useState(false)
  const before = useRef(times)
  useLayoutEffect(() => {
    if (times === before.current) return
    before.current = times
    show(true)
    const timer = setTimeout(() => show(false), SAVED_FOR)
    return () => clearTimeout(timer)
  }, [times])
  return html`<span class="u-saved" role="status">${isShown && html`<${Check} />已保存`}</span>`
}
