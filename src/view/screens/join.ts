/**
 * Joining a team: the one string that somebody was sent, and a name; and, before anything is read, what joining lets this computer
 * read, send and do. The button, and why the last try did not work, stay in sight while the rest scrolls.
 */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { isUnencrypted } from '../logic/address'
import { ComeBack } from '../joining/back'
import { placeOf } from '../joining/come-back'
import { Whose } from '../joining/whose'
import { CODE_FIELD, invitationIn, LINK_FIELD, missing, NAME_FIELD, SERVER_FIELD } from '../logic/invitation'

export function Join({ app }: { app: App }) {
  const { state, acts } = app
  const { server, connect, busy, failure, pasted, isApart, whose, code } = state.join
  const { problem: reason, before, unsure } = state.status.value!
  if (unsure) return html`<${Whose} app=${app} unsure=${unsure} />`
  const lacking = missing(state.join)
  const isUnderstood = code !== '' && !isApart
  /** The address did not come with the code: it is where they were before. */
  const isGuessed = isUnderstood && !invitationIn(pasted)
  /** What was sent to them is one piece: pasted anywhere, each part of it goes to its own field, and only the name is left to write. */
  const onPaste = (event: ClipboardEvent) => {
    const found = invitationIn(event.clipboardData?.getData('text') ?? '')
    if (!found) return
    event.preventDefault()
    if (isApart) acts.setJoin(found)
    else acts.takeLink(event.clipboardData!.getData('text').trim())
    document.getElementById('join-name')?.focus()
  }
  /** Enter in any of them joins, or leads to the first one that is empty still. */
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.isComposing) return
    if (lacking.length > 0) document.getElementById(`join-${lacking[0].key}`)?.focus()
    else void acts.join()
  }
  const field = (key: 'server' | 'name' | 'code') => ({
    id: `join-${key}`, class: 'input', value: state.join[key], onPaste, onKeyDown: onKey,
    onInput: (event: Event) => acts.setJoin({ [key]: (event.target as HTMLInputElement).value })
  })
  const choice = (value: boolean, title: string, about: unknown) => html`
    <button class=${`opt ${connect === value ? 'on' : ''}`} role="radio" aria-checked=${connect === value} onClick=${() => acts.setJoin({ connect: value })}>
      <span class="r"></span><span class="col"><b>${title}</b><span class="small muted">${about}</span></span>
    </button>`
  return html`
    <div class="pane"><div class="body"><div style="max-width:460px;margin:16px auto">
      <div class="strong" style="font-size:16px">团队会话</div>
      <div class="small muted">看同事共享的会话，一起操作，或者复制到自己的电脑上接着做。</div>
      ${reason && html`<div class="note warn mt12" role="alert">${reason}</div>`}

      ${before && html`<${ComeBack} app=${app} before=${before} />`}

      ${isApart ? html`
        <label class="lbl" for="join-server">${SERVER_FIELD}</label>
        <input placeholder="https://sessions.example.com" ...${field('server')} />` : html`
        <label class="lbl" for="join-link">${LINK_FIELD}</label>
        <input id="join-link" class="input" placeholder="把收到的链接或者整段话贴在这里" aria-describedby="join-link-from" value=${pasted} onPaste=${onPaste} onKeyDown=${onKey}
          onInput=${(event: Event) => acts.takeLink((event.target as HTMLInputElement).value)} />
        <div id="join-link-from" class="small muted mt4">
          ${isGuessed ? html`这一串里没有服务器地址，会用在你以前在的 <b>${placeOf(server)}</b>。点“加入”才发过去；不是那里的码，就点“分开填”写上地址。`
            : isUnderstood ? html`<span style="color:var(--p-ok)">✓ ${placeOf(server)}</span>${whose && html`<div class="note plain mt8"><b>这是 ${whose.name} 的登录。</b>你是 ${whose.name} 就接着点下面，名字沿用原来的。不是的话先别点：码贴错了，请告诉发给你的人。</div>`}`
            : pasted.trim() ? html`<span class="warnfg">没看懂这一串。要整段复制：是一个带 /join# 的链接，或者写着“${SERVER_FIELD}”和“邀请码”的几行字。</span>`
              : before ? '' : '第一次加入，向管理员要。以前加入过的，在你另一台登录着的电脑上点“设置 → 我的电脑 → 添加电脑”，或者向管理员要“重新登录码”。'}
          ${(!isUnderstood || isGuessed) && html` <button class="link" onClick=${() => acts.fillApart(true)}>分开填</button>`}
        </div>`}
      ${isUnencrypted(server) && html`<div class="note warn mt8" role="alert"><b>这个地址没有加密。</b>会话内容在网络上可能被别人看到，最好用 https 开头的地址。</div>`}
      ${!whose && html`
        <label class="lbl" for="join-name">${NAME_FIELD}</label>
        <input placeholder="同事看到的名字" maxlength="40" ...${field('name')} />`}
      ${isApart && html`
        <label class="lbl" for="join-code">${CODE_FIELD}</label>
        <input placeholder="粘贴收到的码，整段也行" aria-describedby="join-code-from" ...${field('code')} />
        <div id="join-code-from" class="small muted mt4">用登录码、重新登录码的，填你原来的名字。 <button class="link" onClick=${() => acts.fillApart(false)}>只贴一串</button></div>`}

      <div class="lbl">这台电脑</div>
      <div role="radiogroup" aria-label="这台电脑">
        ${choice(true, '连接这台电脑', '能共享自己的会话，能把同事的会话复制过来接着做。')}
        ${choice(false, '先不连电脑', '只看同事共享的。以后在“我的”里点“连接这台电脑”再连。')}
      </div>
      ${connect && html`
        <div class="card mt8">
          <div class="small">连接以后，这台电脑上的一个后台程序会：</div>
          <div class="kv mt8">
            <span>会读</span><span>这台电脑上你和各种 AI 工具（Claude、Codex、Gemini 等，Orca 认得的都算）的会话，和 Orca 说的它们是在运行、在等你，还是只是开着；还有这些工具记着的账号和密钥，只用来在上传前把它们去掉。都只给你自己看。</span>
            <span>会传</span><span><b>你点了“共享”的会话</b>，和管理员指定的仓库里的 Claude 会话（加入后在设置里看得到有没有指定）。上传前先去掉密钥和密码。没共享的会话，在这台电脑上看，一个字也不传；看你别的电脑上的（SSH、WSL 和另外装了 Orca 的），标题会经过团队服务器转一下，不保存；内容点开才转。</span>
            <span>会做</span><span>你选了“还能往里发话”的同事发来的话，会直接进那个会话，它的 AI 工具就在这台电脑上动手；是 Claude 的、又没开着，会先在这台电脑上打开它。</span>
          </div>
        </div>`}
    </div></div>
    <div class="foot"><div style="max-width:460px;margin:0 auto">
      ${failure && html`<div class="note danger" role="alert">没有加入：${failure.text}</div>`}
      <div class="row mt4">
        <button class="btn pri" disabled=${lacking.length > 0 || busy} onClick=${() => acts.join()}>${busy ? '正在加入…' : whose ? `我是 ${whose.name}，登录` : '加入'}</button>
        ${lacking.length > 0 && html`<span class="small muted">还没填：${lacking.map((one) => one.label).join('、')}</span>`}
      </div>
    </div></div></div>`
}
