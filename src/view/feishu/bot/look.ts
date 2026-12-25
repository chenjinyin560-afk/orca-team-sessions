/** How an answer looks in Feishu, drawn small, for choosing between the ways it can. The words in it are made up. */
import type { Color, Look, Reply, Style } from '../../../feishu/bot/protocol'
import { html, useState, type Child } from '../../lib/preact-htm.mjs'
import { Avatar } from '../../parts/avatar'
import { BotFace } from './parts'

export const STYLES: Record<Style, { name: string; about: string }> = {
  plain: { name: '简洁文本', about: '答完发一条' }, steps: { name: '分步折叠', about: '答案在上，步骤折起来' }, stream: { name: '流式卡片', about: '一段一段长出来' }
}
export const REPLIES: Record<Reply, { name: string; about: string; inOwn: string }> = {
  thread: { name: '独立话题', about: '收在那句下面，不刷屏', inOwn: '每个话题各接各的会话' }, quote: { name: '直接引用', about: '发在群里，带着那句', inOwn: '引用哪一条，就对哪个会话说' }
}
export const COLORS: { id: Color; name: string }[] = [{ id: 'blue', name: '蓝色' }, { id: 'green', name: '绿色' }, { id: 'orange', name: '橙色' }, { id: 'purple', name: '紫色' }]

type Of = { id: string; name: string; picture?: string | null }
const STEPS = ['看了 3 个文件', '改了 2 个文件', '跑了 2 次测试', '核对了三种账号']

/** One answer. `isWorking`: it is not whole yet. `isStill`: it is only looked at, nothing in it unfolds. */
export function BotSays({ of, style, head, color, asked, answer, isWorking = false, isStill = false }: { of: Of; style: Style; head: string; color: Color; asked?: string; answer: string; isWorking?: boolean; isStill?: boolean }) {
  const [isOpen, setOpen] = useState(false)
  const quote = asked && html`<div class="feishu-look-quote">回复 小王：${asked}</div>`
  const steps = isStill ? html`<div class="feishu-look-fold">▸ 做了 9 步</div>`
    : html`<button class="feishu-look-fold" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '▾' : '▸'} 做了 9 步</button>${isOpen && html`<div class="feishu-look-steps">${STEPS.map((one) => html`<div key=${one}>${one}</div>`)}</div>`}`
  const inCard: Child = style === 'stream' ? html`<div>${answer}${isWorking && html`<span class="feishu-look-caret"></span>`}</div>`
    : html`${isWorking ? html`<div class="feishu-look-dim">正在运行测试……</div>` : html`<div>${answer}</div>`}${steps}`
  return html`
    <div class="feishu-look-msg"><${BotFace} of=${of} size=${26} />
      <div class="feishu-look-col"><div class="feishu-look-name">${of.name}<i>机器人</i></div>
        ${style === 'plain' ? html`<div class="feishu-look-bubble">${quote}${head && html`<b>${head}</b>`}<div>${answer}</div></div>`
          : html`${quote}<div class=${`feishu-look-card ${color}`}><div class="feishu-look-title">${head}${isWorking && style === 'steps' ? ' · 正在做' : ''}</div><div class="feishu-look-body">${inCard}</div></div>`}
      </div></div>`
}

/** A question and its answer. */
export function Exchange({ of, isGroup, reply }: { of: Of; isGroup: boolean; reply: Reply }) {
  const says = html`<${BotSays} of=${of} style="plain" head="" color="blue" asked=${reply === 'quote' ? '好了吗？' : undefined} answer="改好了。" isStill />`
  return html`
    <div class="feishu-look-msg"><${Avatar} id="wang" name="小王" size=${26} /><div class="feishu-look-col"><div class="feishu-look-name">小王</div><div class="feishu-look-bubble">${isGroup && html`<span class="feishu-look-at">@${of.name}</span> `}好了吗？</div></div></div>
    ${reply === 'thread' ? html`<div class="feishu-look-thread"><div class="feishu-look-dim">1 条回复</div>${says}</div>` : says}`
}

/** One to choose, with its picture. */
export function Pictured({ isOn, name, about, disabled, onPick, children }: { isOn: boolean; name: string; about: string; disabled: boolean; onPick: () => void; children?: Child }) {
  return html`
    <button class=${`opt feishu-pic ${isOn ? 'on' : ''}`} role="radio" aria-checked=${isOn} disabled=${disabled} onClick=${onPick}>
      <span class="feishu-look mini">${children}</span><span class="col"><b>${name}</b><span class="tiny muted">${about}</span></span>
    </button>`
}
export const sameLook = (one: Look, other: Look): boolean => one.reply === other.reply && one.style === other.style && one.head === other.head && one.color === other.color
