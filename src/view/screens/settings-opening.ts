/** How this person uses sessions: what their own are opened in, and which key sends, there and in a colleague's. Once for all of them, and kept on this computer. For one session, the other way to open it is in its menu. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import type { SendsWith } from '../logic/composer'
import type { Way } from '../../protocol'

/** 聊天 first, as Orca's own choice has it. */
const WAYS: { way: Way; name: string; note: string }[] = [
  { way: 'chat', name: '聊天', note: 'Orca 开不成聊天的（在 SSH 电脑或 WSL 里的，或者文件夹没有加到 Orca 里的），还是开在终端里。' },
  { way: 'terminal', name: '终端', note: '已经在聊天里的会话，还是到那个聊天去。' }
]

/** Enter first, as Orca has it for whoever never chose. */
const KEYS: { sendsWith: SendsWith; name: string; note: string }[] = [
  { sendsWith: 'enter', name: '回车', note: 'Shift+回车换行。' },
  { sendsWith: 'mod-enter', name: 'Ctrl+回车', note: '回车换行。' }
]

export function Opening({ app: { state, acts } }: { app: App }) {
  const sending = KEYS.find(({ sendsWith }) => sendsWith === state.sendsWith)!
  const chosen = WAYS.find(({ way }) => way === state.opensIn)!
  return html`
    <div class="card">
      <div class="row gap6 wrap" role="radiogroup" aria-label="打开会话用">
        <span class="small">打开会话用</span>
        ${WAYS.map(({ way, name }) => html`<button key=${way} class=${`chip big ${way === state.opensIn ? 'on' : ''}`} role="radio" aria-checked=${way === state.opensIn} onClick=${() => acts.openIn(way)}>${name}</button>`)}
      </div>
      <div class="tiny muted mt4">${chosen.note}</div>
      <div class="row gap6 wrap mt12" role="radiogroup" aria-label="发话用">
        <span class="small">发话用</span>
        ${KEYS.map(({ sendsWith, name }) => html`<button key=${sendsWith} class=${`chip big ${sendsWith === state.sendsWith ? 'on' : ''}`} role="radio" aria-checked=${sendsWith === state.sendsWith} onClick=${() => acts.sendWith(sendsWith)}>${name}</button>`)}
      </div>
      <div class="tiny muted mt4">${sending.note}Orca 自己的聊天也有这一项，它不告诉插件你选的是哪个，所以在这里再选一次。给自己的会话、给同事的会话都按它。</div>
    </div>`
}
