/** What this person's sessions are opened in: once for all of them, and kept on this computer. For one session, the other way is in its menu. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import type { Way } from '../../protocol'

/** 聊天 first, as Orca's own choice has it. */
const WAYS: { way: Way; name: string; note: string }[] = [
  { way: 'chat', name: '聊天', note: 'Orca 开不成聊天的（在 SSH 电脑或 WSL 里的，或者文件夹没有加到 Orca 里的），还是开在终端里。' },
  { way: 'terminal', name: '终端', note: '已经在聊天里的会话，还是到那个聊天去。' }
]

export function Opening({ app: { state, acts } }: { app: App }) {
  const chosen = WAYS.find(({ way }) => way === state.opensIn)!
  return html`
    <div class="card">
      <div class="row gap6 wrap" role="radiogroup" aria-label="打开会话用">
        <span class="small">打开会话用</span>
        ${WAYS.map(({ way, name }) => html`<button key=${way} class=${`chip big ${way === state.opensIn ? 'on' : ''}`} role="radio" aria-checked=${way === state.opensIn} onClick=${() => acts.openIn(way)}>${name}</button>`)}
      </div>
      <div class="tiny muted mt4">${chosen.note}</div>
    </div>`
}
