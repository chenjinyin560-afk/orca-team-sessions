/** Joining a team: the server's address, a name and a code; and, before anything is read, what joining lets this computer read, send and do. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { isUnencrypted } from '../logic/address'
import { CODE_FIELD } from '../parts/code'

export function Join({ app: { state, acts } }: { app: App }) {
  const { server, name, code, connect, busy, failure } = state.join
  const reason = state.status.value?.problem
  const isComplete = Boolean(server.trim() && name.trim() && code.trim())
  const field = (key: 'server' | 'name' | 'code') => ({ value: state.join[key], onInput: (event: Event) => acts.setJoin({ [key]: (event.target as HTMLInputElement).value }) })
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.isComposing && isComplete) void acts.join()
  }
  const choice = (value: boolean, title: string, about: unknown) => html`
    <button class=${`opt ${connect === value ? 'on' : ''}`} role="radio" aria-checked=${connect === value} onClick=${() => acts.setJoin({ connect: value })}>
      <span class="r"></span><span class="col"><b>${title}</b><span class="small muted">${about}</span></span>
    </button>`
  return html`
    <div class="pane"><div class="body"><div style="max-width:460px;margin:16px auto">
      <div class="strong" style="font-size:16px">团队会话</div>
      <div class="small muted">看同事共享的会话，一起操作，或者复制到自己的电脑上接着做。</div>
      ${reason && html`<div class="note warn mt12" role="alert">${reason}</div>`}

      <label class="lbl" for="join-server">服务器地址</label>
      <input id="join-server" class="input" placeholder="https://sessions.example.com" ...${field('server')} />
      ${isUnencrypted(server) && html`<div class="note warn mt8" role="alert"><b>这个地址没有加密。</b>会话内容在网络上可能被别人看到，最好用 https 开头的地址。</div>`}
      <label class="lbl" for="join-name">你的名字</label>
      <input id="join-name" class="input" placeholder="同事看到的名字" maxlength="40" ...${field('name')} />
      <label class="lbl" for="join-code">${CODE_FIELD}</label>
      <input id="join-code" class="input" placeholder="粘贴收到的那一串" aria-describedby="join-code-from" ...${field('code')} onKeyDown=${onKey} />
      <div id="join-code-from" class="kv mt4">
        <span>第一次加入</span><span>向管理员要邀请码。</span>
        <span>以前加入过</span><span>在你另一台登录着的电脑上生成登录码，或者向管理员要重新登录码。名字随便填，会沿用原来的。</span>
      </div>

      <div class="lbl">这台电脑</div>
      <div role="radiogroup" aria-label="这台电脑">
        ${choice(true, '连接这台电脑', '能共享自己的会话，能把同事的会话复制过来接着做。')}
        ${choice(false, '先不连电脑', '只看同事共享的。以后在“我的”里点“连接这台电脑”再连。')}
      </div>
      ${connect && html`
        <div class="card mt8">
          <div class="small">连接以后，这台电脑上的一个后台程序会：</div>
          <div class="kv mt8">
            <span>会读</span><span>这台电脑上你的 Claude 会话；其他 AI 工具的，只读 Orca 列出的标题、分支、时间、条数，和它是在运行、在等你，还是只是开着；还有你点“打开”时它原来在哪个文件夹；都只给你自己看，不上传。</span>
            <span>会传</span><span><b>你点了“共享”的会话</b>，和管理员指定的仓库里的会话（加入后在设置里看得到有没有指定）。上传前先去掉密钥和密码。没共享的会话，标题和最后一句只经服务器转给你自己的面板，不存在服务器上。</span>
            <span>会做</span><span>你允许“能发消息”的同事发来的话，会直接进你的 Claude；那个会话没开着时，会先在这台电脑上打开它。</span>
          </div>
        </div>`}

      ${failure && html`<div class="note danger mt12" role="alert">没有加入：${failure.text}</div>`}
      <div class="row mt12"><button class="btn pri" disabled=${!isComplete || busy} onClick=${() => acts.join()}>${busy ? '正在加入…' : '加入'}</button></div>
    </div></div></div>`
}
