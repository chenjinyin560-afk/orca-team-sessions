/** Before this computer is connected: what the program in the background reads, sends and does here. One line, which a press opens. */
import { html, useState } from '../lib/preact-htm.mjs'

export function WhatItDoes() {
  const [isOpen, setOpen] = useState(false)
  return html`
    <button class="fold mt8" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}><span class="tri" aria-hidden="true">${isOpen ? '▾' : '▸'}</span><span>它会读什么、传什么、做什么</span></button>
    ${isOpen && html`
      <div class="card mt4">
        <div class="small">连接只是让你自己在这里看得到这台电脑上的会话。你不点“共享”，哪个会话都不会上传。连接以后，这台电脑上的一个后台程序会：</div>
        <div class="kv mt8">
          <span>会读</span><span>这台电脑上你和各种 AI 工具（Claude、Codex、Gemini 等，Orca 认得的都算）的会话，和 Orca 说的它们是在运行、在等你，还是只是开着。你把会话接到飞书机器人以后，还会读项目里的 .env 文件、这些工具记着的账号和密钥：只用来把它们从发到飞书的话里去掉，本身不上传。</span>
          <span>会传</span><span><b>只有你点了“共享”的会话</b>，原样传：对话里出现过的密码，看得到它的同事也看得到。没共享的会话不会存到服务器：只有你在一台电脑上看另一台（SSH、WSL，或者另外装了 Orca 的）的会话时，标题、文件夹、分支这些才经过服务器转给你自己的面板，说了什么，你点开才转，都不保存。只有一种会留下：你把会话接到自己的飞书机器人以后，在飞书里问的和答的，服务器留 30 天，在面板里只有你看得到。服务器还知道这台电脑叫什么、连着没有，装了哪些团队的技能；插件出错时，哪一步出错、为什么、各是哪一版。</span>
          <span>会做</span><span>你选了“还能往里发话”的同事发来的话，会直接进那个会话，它的 AI 工具就在这台电脑上动手；是 Claude 或 Codex 的、又没开着，会先在这台电脑上打开它。他们也能看那个会话文件夹里的文件，放密钥的除外。</span>
        </div>
      </div>`}`
}
