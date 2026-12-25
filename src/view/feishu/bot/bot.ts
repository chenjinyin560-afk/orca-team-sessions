/** One bot, beside the list: what is still to be done until it is in use, where people speak with it and who answers there, and what they asked last. */
import type { Bot, Choice, Place } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html, useLayoutEffect, useState } from '../../lib/preact-htm.mjs'
import { copy } from '../../parts/code'
import { Reading } from '../../parts/reading'
import { SearchBox } from '../../parts/search-box'
import { BesideHead } from '../../shell/beside'
import { Chat, Down, LINE, MenuButton, Toggle, type MenuItem } from '../project/parts'
import type { BotActs } from './acts'
import { AskedRow, WaitingRow } from './asked'
import { BotFace, BotStateWords, brief, Fold, isInUse, isReady, notForOutsiders, Plus, sessionItem, whoIsAskedAbout } from './parts'
import { nameOf, NOT_YET, PlaceRow } from './place'
import { forAdmin, Missing, SetUp, WhoPressed } from './setup'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs }
/** With more places than this, there is a box to look for one. */
const MANY = 5

export function BotBeside({ app, state, acts, id }: Given & { id: string }) {
  useLayoutEffect(() => {
    if (state.open?.id !== id) void acts.readOne(id)
    void acts.readChoices()
  }, [id])
  const read = state.open?.id === id ? state.open.bot : null
  const bot = read?.value ?? null
  return html`
    <${BesideHead} app=${app} title=${bot?.name ?? '机器人'} mark=${html`<${BotFace} of=${bot ?? { id }} size=${32} />`} sub=${bot && html`<${BotStateWords} of=${bot} /><span>${bot.by.name} 建的</span>`}
      actions=${bot && html`${bot.chatLink && isInUse(bot) && html`<button class="btn sm" onClick=${() => void acts.open(bot.chatLink!)}>和它私聊</button>`}<${MenuButton} label="更多操作" items=${() => menuFor(acts, bot)} />`} />
    <div class="body">
      ${read && html`<${Reading} read=${read} what="这个机器人" retry=${() => void acts.readOne(id)}>${(one: Bot) => html`<${Body} key=${one.id} app=${app} state=${state} acts=${acts} bot=${one} />`}<//>`}
    </div>`
}

function menuFor(acts: BotActs, bot: Bot): MenuItem[] {
  const why = bot.may ? undefined : '只有建它的人和管理员能改'
  const adminLink = bot.step === 'admin' ? bot.setup?.adminLink : undefined
  return [
    ...(adminLink ? [{ label: '复制审批链接', act: () => acts.copied(copy(forAdmin(bot, adminLink)), '审批链接，发给公司的飞书管理员') }, LINE] : []),
    // To begin again stands on the page itself, where it says that it is stopped.
    ...(bot.state.is !== 'stopped' && isInUse(bot) ? [{ label: '停一下', why, act: () => void acts.change(bot.id, { isOn: false }, '停了。群里 @ 它，它会说“现在停着”。') }] : []),
    { label: '换密钥', why, act: () => acts.openDialog('botSecret', { isNew: false }) }, LINE,
    { label: '删掉…', why, danger: true, act: () => acts.openDialog('botRemove', {}) }
  ]
}

function Body(given: Given & { bot: Bot }) {
  const { app, state, acts, bot } = given
  const { groups, people, waiting, log } = bot
  const justDone = state.justDone?.bot === bot.id ? state.justDone : null
  const [sought, seek] = useState('')
  const fits = (place: Place) => !sought || [nameOf(place), place.answerer?.title ?? '', place.answerer?.owner ?? ''].some((words) => words.includes(sought.trim()))
  // Whoever wrote once and was not answered has no session: they are among those that wait, or in the last messages.
  const others = people.filter(({ who, answerer }) => !who?.isMe && answerer)
  const own = people.find(({ who }) => who?.isMe) ?? null
  return html`
    ${justDone && html`<div class="note ok row gap6" role="status"><span class="grow">${justDone.words}</span>${justDone.undo && html`<button class="link" disabled=${state.doing.includes('undo')} onClick=${() => void acts.takeBack()}>撤销</button>`}<button class="link muted" onClick=${acts.forgetDone}>知道了</button></div>`}
    <${WhoPressed} state=${state} acts=${acts} bot=${bot} />
    <${SetUp} app=${app} state=${state} acts=${acts} bot=${bot} />
    ${bot.may && html`<${Missing} app=${app} state=${state} acts=${acts} bot=${bot} />`}
    <${Trouble} acts=${acts} bot=${bot} />
    ${isReady(bot) && html`
      <div class="sec">在哪里、谁来答</div>
      ${groups.length + people.length > MANY && html`<div class="row mt4"><${SearchBox} name="搜群、人、会话" hint="搜群、人、会话" words=${sought} isSearching=${false} onType=${(words: string) => seek(words)} onEnter=${() => {}} /></div>`}
      ${waiting.map((ask) => html`<${WaitingRow} key=${ask.id} ...${given} ask=${ask} />`)}
      ${groups.filter(fits).map((place) => html`<${PlaceRow} key=${place.id} ...${given} place=${place} />`)}
      ${!sought && html`<${AddGroup} bot=${bot} />`}
      <div class="sec">私聊<span class="n">${others.length + 1}</span></div>
      ${(!own || fits(own)) && html`<${PlaceRow} key=${own?.id ?? NOT_YET} ...${given} place=${own} />`}
      ${!bot.knowsMe && !whoIsAskedAbout(bot) && html`<div class="tiny muted inset">它还认不出你的飞书号。<button class="link tiny" onClick=${() => acts.showPage('feishu', 'account')}>去“账号”登录飞书</button></div>`}
      ${others.filter(fits).map((place) => html`<${PlaceRow} key=${place.id} ...${given} place=${place} />`)}
      ${!sought && html`<${Others} app=${app} state=${state} acts=${acts} bot=${bot} />`}
      <div class="sec">最近的消息</div>
      ${log.length === 0 ? html`<div class="small muted inset">还没有人跟它说过话。</div>` : log.map((ask) => html`<${AskedRow} key=${ask.id} ...${given} ask=${ask} />`)}
      <${Fold} title="细调"><div class="row gap6 inset"><span class="grow">主人的电脑关着，告诉他没送进去</span>
        <${Toggle} on=${bot.tellsOff} label="电脑关着时告诉他" isBusy=${state.doing.includes(`change ${bot.id}`)} disabled=${!bot.may} onChange=${(tellsOff: boolean) => void acts.change(bot.id, { tellsOff })} /></div><//>`}`
}

/** What keeps it from hearing anybody, once it is made. */
function Trouble({ acts, bot: { id, may, by, state: { is, why } } }: { acts: BotActs; bot: Bot }) {
  if (is === 'stopped') return html`<div class="note warn mt8">停着。收到的话不送进会话。${may && html`<button class="link" onClick=${() => void acts.change(id, { isOn: true }, '又在线了。')}>重新开始</button>`}</div>`
  if (is === 'refused' || is === 'locked') return html`<div class="note danger mt8" role="alert"><b>${why || '飞书不认它的密钥了'}。</b>现在收不到飞书里的话。${may ? html`<button class="link" onClick=${() => acts.openDialog('botSecret', { isNew: false })}>换密钥</button>` : `要 ${by.name} 换一次密钥。`}</div>`
  if (is === 'away') return html`<div class="note warn mt8" role="alert"><b>团队服务器连不上飞书，正在重试。</b>${why}断开时飞书里说的话，连上以后不一定补得回来。</div>`
  return null
}

/** Only people can put it into a group, and only in Feishu. */
function AddGroup({ bot: { name } }: { bot: Bot }) {
  const [isOpen, setOpen] = useState(false)
  return html`
    <div class="item plain feishu-add"><span class="tool big"><${Plus} /></span>
      <div class="col grow"><button class="feishu-pull" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}><span class="t">拉进一个群</span><${Down} /></button>
        ${isOpen && html`<div class="small muted mt4">在飞书里打开那个群，点右上角“设置 → 群机器人 → 添加机器人”，搜「${name}」加进去。加好以后，这里自己会多一行，再选谁来答。</div>`}</div></div>`
}

/** What becomes of people whom nobody has let in, in their private chats. */
function Others({ app, state, acts, bot }: { app: App; state: BotsState; acts: BotActs; bot: Bot }) {
  const { others, may, by } = bot
  const put = (value: string, words: string) => void acts.change(bot.id, { others: value }, words)
  // A session that nobody else may see cannot answer strangers.
  const own = (state.choices.value?.sessions ?? []).filter(({ isMine, isLocal }) => isMine && !isLocal)
  const items = (): MenuItem[] => [
    { label: '先问一声再答', act: () => put('ask', '以后先问一声再答。') }, { label: '不答', act: () => put('no', '以后不答没进团队的人，它会请他们去群里问。') }, ...(own.length > 0 ? [LINE] : []),
    ...own.map((one: Choice): MenuItem => ({ ...sessionItem(one, app.state.now), label: one.title, why: notForOutsiders(one), act: () => put(one.key, `没进团队的人私聊它，都从「${brief(one.title, 12)}」复制一份只能看的来答，不再先问。`) }))
  ]
  const now = others === 'ask' ? '先问一声再答' : others === 'no' ? '不答' : others.isHidden ? `接到 ${others.owner} 的一个会话` : `接到「${brief(others.title, 8)}」`
  return html`
    <div class="item plain feishu-add"><span class="tool big"><${Chat} /></span>
      <div class="col grow">
        <div class="row gap6"><span>其他人</span>${may ? html`<${MenuButton} label="其他人私聊它时" look="feishu-pull" side="left" items=${items} disabled=${state.doing.includes(`change ${bot.id}`)}><span class="t cut">${now}</span><${Down} /><//>` : html`<span class="muted">${now}</span>`}</div>
        ${others === 'ask' ? html`<div class="tiny muted">没进团队的人私聊它，先问 ${by.name}</div>` : others !== 'no' && html`<div class="tiny muted">从它复制一份只能看的来答，他们问的不进会话</div>`}
      </div></div>`
}

