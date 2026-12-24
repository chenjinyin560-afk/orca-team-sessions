/** What stays in sight above everything: that the server cannot be reached, and what the last things done led to. */
import { html } from '../lib/preact-htm.mjs'
import type { Status } from '../../protocol'
import type { Notice } from '../store'
import { CopyPrompt } from './copy-prompt'

/** These stay for as long as they are true, and go by themselves. */
export function Bars({ status }: { status: Status }) {
  if (!status.me) return null
  return html`
    <div class="bars">
      ${!status.online && html`<div class="bar" role="status"><b>连不上团队服务器，正在重试。</b>看到的可能不是最新的。</div>`}
      ${status.problem && html`<div class="bar" role="status"><b>这台电脑上的会话没有连上团队服务器。</b>${status.problem}</div>`}
    </div>`
}

/** What went well goes by itself and lies over the page; the others keep a place of their own until they were read. One press on “知道了” takes them all away, whatever they say. */
export function Notices({ notices, onRead }: { notices: Notice[]; onRead: () => void }) {
  const line = ({ id, tone, text, prompt }: Notice, at: number) => html`
    <div key=${id} class=${`toast ${tone === 'ok' ? '' : tone}`} role=${tone === 'ok' ? 'status' : 'alert'}>
      <span>${text}${prompt && html` <${CopyPrompt} prompt=${prompt} />`}</span>
      ${at === 0 && html`<button onClick=${onRead}>知道了</button>`}
    </div>`
  const passing = notices.filter(({ tone }) => tone === 'ok')
  return html`${notices.filter(({ tone }) => tone !== 'ok').map(line)}${passing.length > 0 && html`<div class="passing">${passing.map(line)}</div>`}`
}
