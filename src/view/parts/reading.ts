/**
 * The one way the panel says that something is being read, was not read, or could not be brought up to date. What was
 * read before stays on screen; a failure stays where it is until reading works, whatever is closed elsewhere.
 */
import type { Child } from '../lib/preact-htm.mjs'
import { html } from '../lib/preact-htm.mjs'
import type { Failure } from '../../protocol'
import type { Read } from '../store'

/** Why it was not read and the way to try again, in the place where the content would be. `reading`: it is being tried again. `why`: what the failure says, where that leads somewhere. */
export function NotRead({ what, failure, why = failure.text, reading = false, retry }: { what: string; failure: Failure; why?: Child; reading?: boolean; retry: () => void }) {
  return html`
    <div class="note danger mt8" role="alert">
      <div>没读到${what}：${why}</div>
      <button class="link mt4" disabled=${reading} onClick=${retry}>${reading ? '正在读取…' : '重试'}</button>
    </div>`
}

/** `doing`: what is said while nothing of it is there yet. `what`: what is read, as in “没读到会话列表”. `children` draws what was read. */
export function Reading<T>({ read, what, retry, doing = '正在读取……', children }: { read: Read<T>; what: string; retry: () => void; doing?: string; children: (value: T) => Child }) {
  const { value, reading, failure } = read
  const draw = Array.isArray(children) ? children[0] as (value: T) => Child : children
  if (value === null) return failure ? html`<${NotRead} what=${what} failure=${failure} reading=${reading} retry=${retry} />` : html`<div class="muted small mt8" role="status">${reading ? doing : ''}</div>`
  return html`
    ${failure && html`<button class="link small" title=${failure.text} disabled=${reading} onClick=${retry}>${what}没更新到，${reading ? '正在读取…' : '点这里重试'}</button>`}
    ${draw(value)}`
}

/** Nothing to show: why not, and what to press next. */
export function Empty({ title, children }: { title: string; children?: Child }) {
  return html`<div class="empty"><b>${title}</b>${children}</div>`
}
