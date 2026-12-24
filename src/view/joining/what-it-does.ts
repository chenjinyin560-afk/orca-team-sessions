/** Before this computer is connected: what the program in the background reads, sends and does here. One line, which a press opens. */
import { html, useState } from '../lib/preact-htm.mjs'

export function WhatItDoes() {
  const [isOpen, setOpen] = useState(false)
  return html`
    <button class="fold mt8" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}><span class="tri" aria-hidden="true">${isOpen ? '▾' : '▸'}</span><span>它会读什么、传什么、做什么</span></button>
    ${isOpen && html`
      <div class="card mt4">
        <div class="small">连接以后，这台电脑上的一个后台程序会：</div>
        <div class="kv mt8">
          <span>会读</span><span>这台电脑上你和各种 AI 工具（Claude、Codex、Gemini 等，Orca 认得的都算）的会话，和 Orca 说的它们是在运行、在等你，还是只是开着；还有这些工具记着的账号和密钥，只用来在上传前把它们去掉。都只给你自己看。</span>
          <span>会传</span><span><b>你点了“共享”的会话</b>，和管理员指定的仓库里的 Claude 会话（加入后在设置里看得到有没有指定）。上传前先去掉密钥和密码。没共享的会话，这台电脑上的一个字也不传；SSH 和 WSL 电脑上的，标题和最后一句要经服务器转给你自己的面板，不存在服务器上。</span>
          <span>会做</span><span>你选了“还能往里发话”的同事发来的话，会直接进那个会话，它的 AI 工具就在这台电脑上动手；是 Claude 的、又没开着，会先在这台电脑上打开它。</span>
        </div>
      </div>`}`
}
