/** Before anything else, when a code gave the login of somebody whose name is not the one that was given: whether that is them. */
import type { UnsureLogin } from '../../protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { placeOf } from './come-back'

export function Whose({ app: { state, acts }, unsure: { name, server, connect } }: { app: App; unsure: UnsureLogin }) {
  const { busy, failure } = state.join
  return html`
    <div class="pane"><div class="body"><div style="max-width:460px;margin:16px auto">
      <div class="strong" style="font-size:16px">这是 ${name} 的登录</div>
      <div class="mt8">刚才那个码是给 ${name} 的（${placeOf(server)}），和填的名字不一样。你是 ${name} 吗？</div>
      <div class="small muted mt8">现在还什么都没做：点“我是 ${name}”以后，才${connect ? '连接这台电脑、读上面的会话' : '用这个身份打开团队的会话'}。不是你的话，点“不是我”就退出，再告诉发码的人贴错了。</div>
      ${failure && html`<div class="note danger mt12" role="alert">没有成功：${failure.text}</div>`}
      <div class="row gap6 mt12 wrap">
        <button class="btn pri" disabled=${busy} onClick=${() => void acts.settleLogin(true)}>我是 ${name}</button>
        <button class="btn" disabled=${busy} onClick=${() => void acts.settleLogin(false)}>不是我</button>
      </div>
    </div></div></div>`
}
