/** How an answer looks in Feishu, drawn small, for choosing between the ways it can. The words in it are made up. */
import type { Bot, Color, Look, Place, Reply, Style } from '../../../feishu/bot/protocol'
import { html, useState, type Child } from '../../lib/preact-htm.mjs'
import { Avatar } from '../../parts/avatar'
import { Dialog } from '../../parts/dialog'
import type { BotActs } from './acts'
import { BotFace, calledIn, headOf } from './parts'
import type { BotsState } from './state'

export const STYLES: Record<Style, { name: string; about: string }> = {
  plain: { name: '简洁文本', about: '答完发一条' }, steps: { name: '分步折叠', about: '答案在上，步骤折起来' }, stream: { name: '流式卡片', about: '一段一段长出来。最费飞书的调用次数，免费版别用' }
}
export const REPLIES: Record<Reply, { name: string; about: string; inOwn: string }> = {
  thread: { name: '在独立话题里回答', about: '回答收进原消息下面的话题，群里的主聊天不被打断。', inOwn: '回答收进原消息下面的话题，每个话题各接各的会话。' }, quote: { name: '引用原消息回答', about: '回答直接发在群里，顶部带一小段原消息。', inOwn: '回答直接发在私聊里，引用哪一条，就对哪个会话说。' }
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
const sameLook = (one: Look, other: Look): boolean => one.reply === other.reply && one.style === other.style && one.head === other.head && one.color === other.color

/** What can stand over an answer, beside whose agent it is. */
const TITLE = '{会话名}'
const TOKENS = [TITLE, '{项目}', '{AI}']
const MOST_HEAD = 40

/** How the answers look in one place, with a picture of it. Each press holds at once. */
export function LookDialog({ state, acts, about }: { state: BotsState; acts: BotActs; about: { place: string } }) {
  const bot = state.open?.bot.value
  const place = [...bot?.groups ?? [], ...bot?.people ?? []].find(({ id }) => id === about.place)
  if (!bot || !place) return html`<${Dialog} title="消息头样式" isDrawer onClose=${acts.closeDialog}><div class="note plain">机器人已经不在这里了。</div><//>`
  return html`<${Dialog} title="消息头样式" sub=${`${bot.name}在「${calledIn(place)}」里的回答`} isDrawer onClose=${acts.closeDialog}><${Looks} state=${state} acts=${acts} bot=${bot} place=${place} /><//>`
}

function Looks({ state, acts, bot, place }: { state: BotsState; acts: BotActs; bot: Bot; place: Place }) {
  const [head, setHead] = useState(place.head)
  const { style, color, answerer: at } = place
  const isBusy = state.doing.includes(`look ${place.id}`)
  const put = (part: Partial<Look>) => void acts.look(place, part)
  /** While it is written, only the picture changes; it holds as soon as the field is left. */
  const keep = (words: string) => { if (words.trim() !== place.head) put({ head: words }) }
  const add = (token: string) => {
    const words = `${head}${head ? ' · ' : ''}${token}`
    setHead(words)
    keep(words)
  }
  const others = bot.groups.filter((one) => one.id !== place.id && !sameLook(one, place)).length
  const cannotStream = bot.setup?.lacks?.some((one) => one.includes('流式'))
  const owner = `${at?.owner ?? bot.by.name} 的 AI`
  return html`
    <div class="feishu-look"><${BotSays} of=${bot} style=${style} head=${at ? headOf(head, at) : owner} color=${color} answer="改好了，测试过了。" /></div>
    <div class="lbl">样子</div>
    <div class="feishu-pics three" role="radiogroup" aria-label="样子">${(Object.keys(STYLES) as Style[]).map((one) => html`
      <${Pictured} key=${one} isOn=${style === one} name=${STYLES[one].name} about=${STYLES[one].about} disabled=${isBusy} onPick=${() => put({ style: one })}><${BotSays} of=${bot} style=${one} head=${owner} color=${color} answer="改好了。" isWorking=${one === 'stream'} isStill /><//>`)}</div>
    ${style === 'stream' && cannotStream && html`<div class="small warnfg mt4">还少一项权限，先按“分步折叠”发。补一次授权就有了。</div>`}
    <div class="lbl">消息头里写什么</div>
    <div class="feishu-headbox"><span class="chip">${owner}</span><input class="input" aria-label="消息头里写什么" maxlength=${MOST_HEAD} value=${head} placeholder="后面写什么" onInput=${(event: Event) => setHead((event.target as HTMLInputElement).value)} onChange=${(event: Event) => keep((event.target as HTMLInputElement).value)} /></div>
    <div class="row gap6 mt4 wrap">
      ${TOKENS.map((token) => html`<button key=${token} class="chip" disabled=${head.includes(token) || isBusy} onClick=${() => add(token)}>+ ${token.slice(1, -1)}</button>`)}
      ${style !== 'plain' && COLORS.map(({ id, name }) => html`<button key=${id} class=${`feishu-swatch ${id} ${color === id ? 'on' : ''}`} title=${name} aria-label=${`颜色：${name}`} aria-pressed=${color === id} disabled=${isBusy} onClick=${() => put({ color: id })}></button>`)}
    </div>
    ${head.includes(TITLE) && (at?.here ? html`<div class="small muted mt4">这个会话没有共享，团队服务器不知道它叫什么，所以还是只写“${owner}”。</div>`
      : !place.who?.isMe && html`<div class="small warnfg mt4">${place.kind === 'group' ? '群里每个人都看得到这个名字。' : '他看得到这个名字。'}</div>`)}
    ${place.kind === 'group' && bot.groups.length > 1 && html`<div class="mt12"><button class="btn sm" disabled=${isBusy || others === 0} onClick=${() => void acts.likeThis(bot.id, place, bot.groups.length)}>${others === 0 ? '所有群都是这个样子' : '所有群都用这个样子'}</button></div>`}`
}
