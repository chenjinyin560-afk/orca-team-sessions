/**
 * The one card of 账号: signed in to Feishu, somebody reads and changes defects as themselves, and the bots know who they
 * are. The bots find them by the address that Feishu has of them. Where that does not work, which is so with all addresses
 * of Feishu's own mail, they agree once more, to the app of a bot: the square for that comes by itself in the same place,
 * and says that one step is left, not that something went wrong.
 */
import type { BotBrief, WhyUnknown } from '../../feishu/bot/protocol'
import type { Account } from '../../feishu/project/protocol'
import type { App } from '../acts'
import { html, useEffect, useState, type Child } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { Avatar } from '../parts/avatar'
import { NotRead } from '../parts/reading'
import type { Own } from '../shell/page'
import type { BotActs } from './bot/acts'
import { isReady, whoIsAskedAbout } from './bot/parts'
import { WhoPressed } from './bot/setup'
import type { BotsState } from './bot/state'
import type { ProjectActs } from './project/acts'
import { NotReadLine, NotYet } from './project/not-read'
import { Check, MenuButton, Spin, type MenuItem } from './project/parts'
import type { ProjectState } from './project/state'
import { ScanToAgree } from './scan'

type OfProject = Own<ProjectState, ProjectActs>
type OfBots = Own<BotsState, BotActs>

/** `bots`: left out where only the defects are waited for. `isOnward`: with the ways to what somebody can do now. */
export function AccountCard({ app, project, bots, isOnward = true }: { app: App; project: OfProject; bots?: OfBots; isOnward?: boolean }) {
  const [isLeaving, setLeaving] = useState(false)
  const { value, failure, reading } = project.state.account
  const all = bots?.state.all.value ?? null
  const ready = all?.bots.filter(isReady) ?? []
  // Of a bot of which it is asked whether it was them who pressed for it, nothing else is to be done.
  const [knowing, asking, others] = [ready.filter(({ knowsMe }) => knowsMe), ready.filter((bot) => !bot.knowsMe && whoIsAskedAbout(bot)), ready.filter((bot) => !bot.knowsMe && !whoIsAskedAbout(bot))]
  const isIn = value?.is === 'in'
  // Of several bots, the first one goes on by itself, their own before those of others; the rest is there to be pressed.
  const next = isIn && knowing.length === 0 ? others.find(({ by }) => by.id === app.state.status.value?.me?.id) ?? others[0] : undefined
  const isScanning = value?.is === 'asked' || value?.is === 'getting' || Boolean(all?.signIn)
  const items = (): MenuItem[] => [
    ...(isIn ? [{ label: '换一个账号', act: () => void project.acts.signIn() }, { isLine: true as const }] : []),
    { label: '退出登录', danger: true, act: () => setLeaving(true) }
  ]
  return html`
    <div class="card">
      <div class="row gap6 said">
        <div class="col grow"><b>飞书</b>${value !== null && !isIn && html`<span class="small muted">${value.is === 'over' ? '登录过期了，再同意一次就好。没发出去的评论还在。' : knowing.length > 0 ? '机器人已经认得出你。看迭代、改单子，还要登录一次。' : '登录一次，三样都好：看迭代和缺陷，改单子，机器人认得出你。'}</span>`}</div>
        ${(isIn || knowing.length > 0) && !isScanning && html`<${MenuButton} label="飞书的更多操作" items=${items} />`}
      </div>
      ${value === null
        ? failure ? html`<${NotRead} what="登录状态" failure=${failure} reading=${reading} retry=${() => project.acts.readAccount(true)} />` : html`<div class="muted small mt8" role="status">正在看有没有登录……</div>`
        : html`
          ${value.is === 'in' && html`<${SignedIn} account=${value} isKnown=${knowing.length > 0} now=${app.state.now} />`}
          ${bots && !isLeaving && asking.map((bot) => html`<${WhoPressed} key=${bot.id} state=${bots.state} acts=${bots.acts} bot=${bot} isNamed />`)}
          ${bots && (isIn || all?.signIn) && !isLeaving && others.map((bot) => html`<${NotKnown} key=${bot.id} app=${app} bots=${bots} bot=${bot} isIn=${isIn} isOnly=${ready.length === 1} isNext=${bot === next} />`)}
          ${isLeaving ? html`<${Leaving} isIn=${isIn} onStay=${() => setLeaving(false)} onLeave=${() => {
              setLeaving(false)
              // Both end together: the worker tells the bots when the login of 飞书项目 has ended.
              void (isIn ? project.acts.signOut() : bots?.acts.signOut())
            }} />`
            : all?.signIn && !isIn && value.is !== 'asked' ? null // the square for the bot has its place
            : isIn ? isOnward && html`<${Onward} project=${project} knowing=${knowing} open=${bots?.acts.open} />`
              : html`<${ToSignIn} app=${app} account=${value} project=${project} only=${all?.signIn ? undefined : others[0]} bots=${bots} />`}`}
    </div>`
}

const Fine = ({ children }: { children?: Child }) => html`<span class="row gap4"><span class="okfg"><${Check} /></span>${children}</span>`
function SignedIn({ account, isKnown, now }: { account: Extract<Account, { is: 'in' }>; isKnown: boolean; now: number }) {
  return html`
    <div class="row gap6 mt8"><${Avatar} id=${account.me.key} name=${account.me.name} size=${22} /><span class="grow">${account.me.name}${account.since !== undefined && html`<span class="tiny muted"> · ${atTime(account.since, now)} 登录的</span>`}</span></div>
    <div class="row wrap small mt8 feishu-all"><${Fine}>迭代和缺陷<//><${Fine}>改单子<//>${isKnown && html`<${Fine}>机器人认得出你<//>`}</div>`
}

function Onward({ project: { acts }, knowing, open }: { project: OfProject; knowing: BotBrief[]; open?: (link: string) => void }) {
  const bot = knowing.find(({ chatLink }) => chatLink)
  return html`
    <div class="row gap6 mt12 wrap"><button class="btn sm" onClick=${() => acts.showPage('feishu', 'iterations')}>去看迭代</button>
      ${bot && open && html`<button class="btn sm" onClick=${() => open(bot.chatLink!)}>和机器人私聊</button>`}</div>`
}

/** What ends with it, before it ends. */
function Leaving({ isIn, onLeave, onStay }: { isIn: boolean; onLeave: () => void; onStay: () => void }) {
  return html`
    <div class="note warn mt8"><b>退出以后：</b>
      ${isIn && html`<div>看不到迭代和缺陷，也改不了单子。</div>`}
      <div>在飞书里问机器人，它认不出你。群里照常答别人。</div>
      <div class="row gap6 mt8"><button class="btn sm danger" onClick=${onLeave}>退出</button><button class="btn sm ghost" onClick=${onStay}>不退了</button></div>
    </div>`
}

/** `only`: a bot that does not know them: whoever does not use 飞书项目 can still have it know them. */
function ToSignIn({ app, account, project: { state, acts }, only, bots }: { app: App; account: Account; project: OfProject; only?: BotBrief; bots?: OfBots }) {
  const isBusy = state.doing.includes('sign in')
  if (account.is === 'asked') {
    return html`
      <${ScanToAgree} app=${app} link=${account.address} until=${account.until} state=${account.until > app.state.now ? 'waits' : 'expired'} isBusy=${isBusy} openLink=${acts.openLink} copied=${acts.copied} onAgain=${() => void acts.signIn()} onCancel=${() => void acts.stopSignIn()} />
      ${account.code && html`<div class="tiny muted mt4">网页上的码应该是 <span class="mono">${account.code}</span>。</div>`}`
  }
  if (account.is === 'getting') return html`<div class="row gap6 small muted mt8" role="status"><${Spin} /><span class="grow">正在下载飞书项目的官方命令行工具，大约 30 MB。下完接着登录</span></div>`
  if (account.is === 'unreachable') return html`<${NotReadLine} state=${state} acts=${acts} now=${app.state.now} /><${NotYet} state=${state} acts=${acts} what="登录还在不在" reading=${state.account.reading} />`
  if (account.is === 'in') return null
  return html`
    ${account.why && html`<div class="note danger mt8" role="alert">${account.is === 'none' ? `没有装上：${account.why}` : account.why}</div>`}
    <div class="row gap12 mt8 wrap"><button class="btn pri" disabled=${isBusy} onClick=${() => void acts.signIn()}>${isBusy ? '正在拿二维码…' : '登录飞书'}</button>
      ${only && bots && html`<button class="link small" disabled=${bots.state.doing.includes('sign in')} onClick=${() => void bots.acts.signIn(only.id)}>只用机器人，不看迭代</button>`}</div>
    ${account.is === 'none' && html`<div class="tiny muted mt4">这台电脑上还没有飞书项目的官方命令行工具，点了会先下载一份，只放在插件自己的文件夹里。</div>`}
    <${WhatIsKept} />`
}

/** What the team server gets to know once somebody is signed in, and what of it stays: server/feishu/project/tables.mjs, and server/feishu/bot/people.mjs for the bots and the address. */
function WhatIsKept() {
  const [isOpen, setOpen] = useState(false)
  return html`
    <div class="tiny muted mt4">登录只在这台电脑上，团队服务器拿不到。 <button class="link" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>服务器会存什么</button></div>
    ${isOpen && html`
      <div class="tiny muted mt4">你在飞书里的名字和编号：用来知道哪张单轮到你，让机器人认出你。退出登录，看单子用的当场删掉；机器人那边的编号和名字还留着，只是不再连着你的账号。</div>
      <div class="tiny muted mt4">团队在盯的迭代（有人设了提醒，或者从这里开过单）里，你看得到的单：标题、状态、轮到谁、谁什么时候改的。备注不存。</div>
      <div class="tiny muted mt4">邮箱只用来对一次人，不存。</div>`}`
}

/** With these nothing is wrong: the address was not enough, and agreeing once more is. */
const ONE_MORE: WhyUnknown[] = ['notFound', 'notReached', 'scope']
/** Why a bot does not know somebody who is signed in. Agreeing once more helps with all of them. */
const WHY: Record<Exclude<WhyUnknown, ''>, (one: BotBrief) => string> = {
  notFound: () => '按邮箱没有对上你，再扫一次就好。',
  notReached: () => '它在飞书里还私聊不到你，再扫一次就好。',
  taken: ({ unknown }) => `你的飞书号已经连到 Orca 里的 ${unknown.by}。连错了的话，你自己同意一次，就换成你。`,
  refused: () => '那个飞书号的人说他不是你，断开了。',
  scope: () => '它不能按邮箱找人，再扫一次就好。',
  away: () => '刚才连不上飞书，没有查成。'
}
/** `isNext`: what is left to be done after signing in, and so it begins without a press; not again once they called it off. */
function NotKnown({ app, bots: { state, acts }, bot, isIn, isOnly, isNext }: { app: App; bots: OfBots; bot: BotBrief; isIn: boolean; isOnly: boolean; isNext: boolean }) {
  const asked = state.all.value?.signIn
  const { id, name, unknown: { why } } = bot
  const isBusy = state.doing.includes('sign in')
  const isOneMore = ONE_MORE.includes(why)
  const begins = isNext && !asked && isOneMore && !state.declined.includes(id)
  useEffect(() => { if (begins) void acts.signIn(id) }, [begins])
  const left = html`<b>还差一步：让机器人${isOnly ? '' : `「${name}」`}认得出你</b>`
  if (asked?.bot === id) {
    return html`${isIn && html`<div class="mt12">${left}<div class="small muted">看迭代和跟机器人说话，是飞书里的两个应用，各要你同意一次。</div></div>`}<${ScanToAgree} app=${app} link=${asked.link} until=${asked.until} state=${asked.state} isBusy=${isBusy} openLink=${(link: string) => void acts.open(link)} copied=${acts.copied} onAgain=${() => void acts.signIn(id)} onCancel=${() => void acts.stopSignIn(id)} />`
  }
  // It is found within a moment after signing in: until then there is nothing to do about it.
  if (!isIn || asked || why === '') return null
  return html`<div class=${`note mt8 ${isOneMore ? 'plain' : 'warn'}`}>${isOneMore ? html`${left}<div>${WHY[why](bot)}</div>` : html`<b>机器人${isOnly ? '' : `「${name}」`}还认不出你。</b>${WHY[why](bot)}`}<div class="mt4"><button class="btn sm pri" disabled=${isBusy} onClick=${() => void acts.signIn(id)}>${isBusy ? '正在拿二维码…' : '再同意一次'}</button></div></div>`
}
