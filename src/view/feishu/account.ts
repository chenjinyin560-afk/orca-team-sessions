/**
 * 账号: signed in to Feishu, somebody reads and changes defects as themselves, and the bots know who they are. The bots
 * find them by the address that Feishu has of them. Where that does not work, which is so with all addresses of Feishu's
 * own mail, they agree once more, to the app of a bot: the square for that comes by itself in the same place, and says
 * that one step is left, not that something went wrong.
 */
import type { BotBrief, WhyUnknown } from '../../feishu/bot/protocol'
import type { Account } from '../../feishu/project/protocol'
import type { App } from '../acts'
import { html, useEffect, useState, type Child } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { Avatar } from '../parts/avatar'
import { copy } from '../parts/code'
import { Dialog } from '../parts/dialog'
import { MenuButton } from '../parts/pop'
import { NotRead } from '../parts/reading'
import type { Own } from '../shell/page'
import { Section } from '../ui/form'
import { Waiting } from '../ui/states'
import type { BotActs } from './bot/acts'
import { isReady, whoIsAskedAbout } from './bot/parts'
import { WhoPressed } from './bot/setup'
import type { BotsState } from './bot/state'
import type { ProjectActs } from './project/acts'
import { Missed, NotReadLine } from './project/not-read'
import { Check, Spin } from './project/parts'
import type { ProjectState } from './project/state'
import { ScanToAgree } from './scan'

type OfProject = Own<ProjectState, ProjectActs>
type OfBots = Own<BotsState, BotActs>
type Here = { app: App; project: OfProject; bots: OfBots }

const OVER = '登录过期了，再同意一次就好。没发出去的评论还在。'
const TOO_OLD = '你装的命令行工具太旧，读不全单子，也改不动。换成新的就好。'
/** The version of the tool that is here, where that is too old; '' otherwise. */
const oldIn = (account: Account): string => (account.is === 'none' ? account.old ?? '' : '')

/** In the place of what nobody can read before they are signed in. */
export function SignInHere({ app, project }: Omit<Here, 'bots'>) {
  const { value, failure, reading } = project.state.account
  if (value === null) return failure ? html`<${NotRead} what="登录状态" failure=${failure} reading=${reading} retry=${() => project.acts.readAccount(true)} />` : html`<${Waiting} rows=${2} what="登录状态" />`
  return html`<${Section} title=${oldIn(value) ? '飞书项目的工具要换新' : '登录飞书'} about=${oldIn(value) ? TOO_OLD : value.is === 'over' ? OVER : '登录一次，就能在这里看迭代和缺陷、改单子。'}><${ToSignIn} app=${app} account=${value} project=${project} /><//>`
}

export function AccountPage({ app, project, bots }: Here) {
  const { value } = project.state.account
  const all = bots.state.all.value
  const ready = all?.bots.filter(isReady) ?? []
  // Of a bot of which it is asked whether it was them who pressed for it, nothing else is to be done.
  const [knowing, asking, others] = [ready.filter(({ knowsMe }) => knowsMe), ready.filter((bot) => !bot.knowsMe && whoIsAskedAbout(bot)), ready.filter((bot) => !bot.knowsMe && !whoIsAskedAbout(bot))]
  if (value === null) return html`<${SignInHere} app=${app} project=${project} />`
  const [isIn, isAway] = [value.is === 'in', value.is === 'unreachable']
  // Of several bots, the first one goes on by itself, their own before those of others; the rest is there to be pressed.
  const next = isIn && knowing.length === 0 ? others.find(({ by }) => by.id === app.state.status.value?.me?.id) ?? others[0] : undefined
  // Whoever wants only the bots to know them agrees to an app of these: its square has the place of the other one.
  const isForBot = !isIn && value.is !== 'asked' && Boolean(all?.signIn)
  const isKnown = knowing.length > 0
  return html`
    <${Section} title=${isIn || isAway ? '飞书账号' : oldIn(value) ? '飞书项目的工具要换新' : '登录飞书'} about=${isIn || isAway ? undefined : oldIn(value) ? TOO_OLD : value.is === 'over' ? OVER : isKnown ? '机器人已经认得出你。看迭代、改单子，还要登录一次。' : '用飞书扫一下二维码，或者打开登录链接，在飞书里点同意就好。'}>
      ${value.is === 'in' && html`<${Me} account=${value} acts=${project.acts} now=${app.state.now} />`}
      ${asking.map((bot) => html`<${WhoPressed} key=${bot.id} state=${bots.state} acts=${bots.acts} bot=${bot} isNamed />`)}
      ${(isIn || all?.signIn) && others.map((bot) => html`<${NotKnown} key=${bot.id} app=${app} bots=${bots} bot=${bot} isIn=${isIn} isOnly=${ready.length === 1} isNext=${bot === next} />`)}
      ${!isIn && !isForBot && html`<${ToSignIn} app=${app} account=${value} project=${project} only=${others[0]} bots=${bots} />`}
    <//>
    ${!isIn && !isAway && html`<${Section} title="登录飞书以后能做的事">
      <${Can} is=${isIn} title="看迭代和缺陷">“项目”里的迭代、缺陷和评论，都是用你的账号读的。<//>
      <${Can} is=${isIn} title="改单子">改状态、写评论，飞书里显示是你改的。<//>
      <${Can} is=${isKnown} title="机器人认得出你">你私聊它、在群里 @ 它时，它知道是你。${!isIn && isKnown && html` <button class="link inline" onClick=${project.acts.askToLeave}>不让它认得了</button>`}<//>
    <//>`}`
}

const Me = ({ account: { me, since }, acts, now }: { account: Extract<Account, { is: 'in' }>; acts: ProjectActs; now: number }) => html`
  <div class="row gap12 feishu-me"><${Avatar} id=${me.key} name=${me.name} size=${28} />
    <div class="grow"><div class="feishu-name" title=${since === undefined ? undefined : `${atTime(since, now)} 登录的`}>${me.name}</div><div class="small muted">看迭代、改单子用它，机器人也靠它认出你</div></div>
    <${MenuButton} label="换账号、退出登录" items=${() => [{ label: '换一个账号', why: acts.isDoing('sign in') ? '正在登录' : undefined, act: () => void acts.signIn() }, { label: '退出登录', danger: true, act: acts.askToLeave }]} /></div>`

const Can = ({ is, title, children }: { is: boolean; title: string; children?: Child }) => html`
  <div class="row feishu-can"><span class=${is ? 'okfg' : 'feishu-not-yet'} role="img" aria-label=${is ? '现在就能' : '现在还不能'}><${Check} /></span><div class="grow"><div>${title}</div><div class="small muted">${children}</div></div></div>`

/** What ends with it, before it ends: that of the bots as well, as the worker tells them when the login of 飞书项目 has ended. */
export function LeaveDialog({ project, bots }: Here) {
  const isIn = project.state.account.value?.is === 'in'
  const { closeDialog, signOut } = project.acts
  const leave = () => {
    closeDialog()
    void (isIn ? signOut() : bots.acts.signOut())
  }
  return html`
    <${Dialog} title="退出飞书登录？" onClose=${closeDialog} foot=${html`<button class="btn" data-first onClick=${closeDialog}>取消</button><button class="btn danger" onClick=${leave}>退出登录</button>`}>
      <div>${isIn && '退出后“项目”里读不到迭代和缺陷，也改不了单子。'}在飞书里问机器人，它认不出你；群里照常答别人。</div><//>`
}

/** `only`: a bot that does not know them: whoever does not use 飞书项目 can still have it know them. */
function ToSignIn({ app, account, project: { state, acts }, only, bots }: { app: App; account: Account; project: OfProject; only?: BotBrief; bots?: OfBots }) {
  const isBusy = state.doing.includes('sign in')
  if (account.is === 'asked') {
    return html`
      <${ScanToAgree} app=${app} link=${account.address} until=${account.until} state=${account.until > app.state.now ? 'waits' : 'expired'} isBusy=${isBusy} openLink=${acts.openLink} copied=${acts.copied} onAgain=${() => void acts.signIn()} onCancel=${() => void acts.stopSignIn()} />
      ${account.code && html`<div class="tiny muted mt4">网页上的码应该是 <span class="mono">${account.code}</span>。</div>`}`
  }
  if (account.is === 'getting') return html`<div class="row gap6 small muted" role="status"><${Spin} /><span class="grow">正在下载飞书项目的官方命令行工具，大约 30 MB。下完自己接着，不用等在这里</span></div>`
  if (account.is === 'unreachable') return html`<${NotReadLine} state=${state} acts=${acts} now=${app.state.now} /><${Missed} state=${state} acts=${acts} read=${{ value: null, reading: state.account.reading, failure: account.failure }} what="登录还在不在" retry=${acts.tryAgain} />`
  if (account.is === 'in') return null
  const old = oldIn(account)
  return html`
    ${account.why && (account.is === 'none' ? html`<${NotFetched} acts=${acts} why=${account.why} />` : html`<div class="note danger" role="alert">${account.why}</div>`)}
    <div class="row gap12 wrap"><button class="btn pri" disabled=${isBusy} onClick=${() => void acts.signIn()}>${isBusy ? (old ? '正在换…' : '正在拿二维码…') : old ? '换成新的' : '登录飞书'}</button>
      ${only && bots && html`<button class="link small" disabled=${bots.state.doing.includes('sign in')} onClick=${() => void bots.acts.signIn(only.id)}>只用机器人，不看迭代</button>`}</div>
    ${account.is === 'none' && html`<div class="small muted">${old ? `现在的是 meegle ${old}。点了会下载一份新的，大约 30 MB，只放在插件自己的文件夹里，你装的那份不动。登录还在的，不用再登录。` : '这台电脑上还没有飞书项目的官方命令行工具，点了会先下载一份，只放在插件自己的文件夹里。'}</div>`}
    <${WhatIsKept} />`
}

const BY_HAND = 'npm install -g @lark-project/meegle@latest'
/** Where the plugin cannot fetch it, they can: whichever is new enough is used as soon as it is there. */
const NotFetched = ({ acts, why }: { acts: OfProject['acts']; why: string }) => html`
  <div class="note danger" role="alert"><b>没有装上：</b>${why}。再点一次，或者自己装：在终端里运行下面这一句，再回到这里。
    <div class="row gap6 mt4"><code class="grow mono small anywhere">${BY_HAND}</code><button class="link noshrink" onClick=${() => acts.copied(copy(BY_HAND), '命令')}>复制</button></div></div>`

/** What the team server gets to know once somebody is signed in, and what of it stays: server/feishu/project/tables.mjs, and server/feishu/bot/people.mjs for the bots and the address. */
function WhatIsKept() {
  const [isOpen, setOpen] = useState(false)
  return html`
    <div class="small muted">登录和你看过的单子只存在这台电脑上，团队服务器拿不到；退出登录就删掉。 <button class="link" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>服务器会存什么</button></div>
    ${isOpen && html`
      <div class="small muted">你在飞书里的名字和编号：用来知道哪张单轮到你，让机器人认出你。退出登录，看单子用的当场删掉；机器人那边的编号和名字还留着，只是不再连着你的账号。</div>
      <div class="small muted">你订阅了的迭代里，你看得到的单：标题、状态、轮到谁、谁什么时候改的。备注不存。</div>
      <div class="small muted">邮箱只用来对一次人，不存。</div>`}`
}

/** With these nothing is wrong: the address was not enough, and agreeing once more is. */
const ONE_MORE: WhyUnknown[] = ['notFound', 'notReached', 'scope']
/** Why a bot does not know somebody who is signed in. Agreeing once more helps with all of them. */
const WHY: Record<Exclude<WhyUnknown, ''>, (one: BotBrief) => string> = {
  notFound: () => '按邮箱没有对上你，再扫一次就好。',
  notReached: () => '它在飞书里还私聊不到你，再扫一次就好。',
  taken: ({ unknown }) => `你的飞书号已经连到 Orca 里的 ${unknown.by}。连错了的话，你自己同意一次，就换成你。`,
  refused: () => '原来连着的那个飞书号不是你的，断开了。',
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
    return html`${isIn && html`<div>${left}<div class="small muted">看迭代和跟机器人说话，是飞书里的两个应用，各要你同意一次。</div></div>`}<${ScanToAgree} app=${app} link=${asked.link} until=${asked.until} state=${asked.state} isBusy=${isBusy} openLink=${(link: string) => void acts.open(link)} copied=${acts.copied} onAgain=${() => void acts.signIn(id)} onCancel=${() => void acts.stopSignIn(id)} />`
  }
  // It is found within a moment after signing in: until then there is nothing to do about it.
  if (!isIn || asked || why === '') return null
  return html`<div class=${`note ${isOneMore ? 'plain' : 'warn'}`}>${isOneMore ? html`${left}<div>${WHY[why](bot)}</div>` : html`<b>机器人${isOnly ? '' : `「${name}」`}还认不出你。</b>${WHY[why](bot)}`}<div class="mt4"><button class="btn sm pri" disabled=${isBusy} onClick=${() => void acts.signIn(id)}>${isBusy ? '正在拿二维码…' : '再同意一次'}</button></div></div>`
}
