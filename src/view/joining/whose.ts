/** Before a code is used that gives the login of somebody whose name is not the one that was given: whether that is them. */
import type { UnsureLogin } from '../../protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { Problem } from '../ui/states'
import { placeOf } from './come-back'

export function Whose({ app: { state, acts }, unsure: { name, server, connect } }: { app: App; unsure: UnsureLogin }) {
  const { busy, failure } = state.join
  return html`
    <div class="pane"><div class="body"><div class="join">
      <h1>这是 ${name} 的登录</h1>
      <div>刚才那个码是给 ${name} 的（${placeOf(server)}），和填的名字不一样。你是 ${name} 吗？</div>
      <div class="small muted">现在还什么都没做：点“我是 ${name}”以后，才${connect ? '连接这台电脑、读上面的会话' : '用这个身份打开团队的会话'}。不是你的话，点“不是我”，再告诉发码的人贴错了。</div>
      ${failure && html`<${Problem} what="没有成功" why=${failure.text} />`}
      <div class="row gap6 wrap">
        <button class="btn pri" disabled=${busy} onClick=${() => void acts.settleLogin(true)}>我是 ${name}</button>
        <button class="btn" disabled=${busy} onClick=${() => void acts.settleLogin(false)}>不是我</button>
      </div>
    </div></div></div>`
}
