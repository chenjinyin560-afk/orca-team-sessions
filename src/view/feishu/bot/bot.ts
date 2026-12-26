/** One bot, beside the list: what is still to be done until it is in use, who answers for it, where people speak with it, and the bot itself. */
import type { Bot, BotBrief, Place } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html, useLayoutEffect, useState } from '../../lib/preact-htm.mjs'
import { LINE, MenuButton, type MenuItem } from '../../parts/pop'
import { Reading } from '../../parts/reading'
import { pressed } from '../../parts/rows'
import { BesideHead } from '../../shell/beside'
import { Section } from '../../ui/form'
import type { BotActs } from './acts'
import { KnownAs } from './known-as'
import { BotFace, BotStateWords, calledIn, isBare, isInUse, isReady, JustDone, mayWords, whomItAnswers } from './parts'
import { AboutAnswerer, PickForBot } from './pick'
import { Missing, SetUp, WhoPressed } from './setup'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs }

export function BotBeside({ app, state, acts, id }: Given & { id: string }) {
  useLayoutEffect(() => { if (state.open?.id !== id) void acts.readOne(id, id) }, [id])
  const read = state.open?.id === id ? state.open.bot : null
  const bot = read?.value ?? null
  return html`
    <${BesideHead} app=${app} title=${bot?.name ?? '机器人'} mark=${html`<${BotFace} of=${bot ?? { id }} size=${32} />`} sub=${bot && html`<${BotStateWords} of=${bot} />`}
      more=${bot && html`${bot.chatLink && isInUse(bot) && html`<button class="btn sm noshrink" onClick=${() => void acts.open(bot.chatLink!)}>私聊</button>`}<${MenuButton} label="更多操作" items=${() => aboutItself(state, acts, bot)} />`} />
    <div class="body">
      ${read && html`<${Reading} read=${read} what="这个机器人" retry=${() => void acts.readOne(id)}>${(one: Bot) => html`<${Body} key=${one.id} app=${app} state=${state} acts=${acts} bot=${one} />`}<//>`}
    </div>`
}

function Body(given: Given & { bot: Bot }) {
  const { app, state, acts, bot } = given
  return html`
    <${JustDone} state=${state} acts=${acts} bot=${bot.id} />
    <${WhoPressed} state=${state} acts=${acts} bot=${bot} />
    <${SetUp} app=${app} state=${state} acts=${acts} bot=${bot} />
    <${Missing} app=${app} state=${state} acts=${acts} bot=${bot} />
    <${Trouble} acts=${acts} bot=${bot} />
    ${isReady(bot) && html`
      ${bot.bound !== undefined && html`
        <${Section} title="默认由哪个会话回答">
          <${PickForBot} app=${app} state=${state} acts=${acts} bot=${bot} />
          <div class="small muted">${bot.bound && whomItAnswers(bot.bound) ? `${whomItAnswers(bot.bound)}，用你的额度。` : '能找到这个机器人的人都能问它，用你的额度。会话不会因此公开。'}${bot.bound && html` <button class="link inline" disabled=${state.doing.includes(`bind ${bot.id}`)} onClick=${() => void acts.unbind(bot.id, '不绑了。没有单独选会话的群和私聊，现在没有人答。十分钟以后，那里问过的和答过的也会删掉；点“撤销”就都留着。')}>不绑了</button>`}</div>
          <${AboutAnswerer} app=${app} state=${state} acts=${acts} of=${{ answerer: bot.bound }} where="飞书" />
        <//>`}
      <${Places} app=${app} state=${state} acts=${acts} bot=${bot} />`}`
}

/** What keeps it from hearing anybody, or from saying anything, once it is made. */
export function Trouble({ acts, bot: { id, state: { is, why, usedUp } } }: { acts: BotActs; bot: Pick<BotBrief, 'id' | 'state'> }) {
  if (is === 'stopped') return html`<div class="note warn mt8">停用了。群里 @ 它，它会说“现在停着”。设置都还在。<button class="link inline" onClick=${() => void acts.change(id, { isOn: true }, '又能用了。')}>重新开始</button></div>`
  if (is === 'refused' || is === 'locked') return html`<div class="note danger mt8" role="alert"><b>${why || '飞书不认它的密钥了'}。</b>现在收不到飞书里的话。<button class="link inline" onClick=${() => acts.openDialog('botSecret', { isNew: false })}>换密钥</button></div>`
  if (is === 'away') return html`<div class="note warn mt8" role="alert"><b>团队服务器连不上飞书，正在重试。</b>${why}断开时飞书里说的话，连上以后不一定补得回来。</div>`
  return usedUp ? html`<div class="note danger mt8" role="alert"><b>现在发不到飞书。</b>${usedUp}</div>` : null
}

/** With whom somebody speaks there is chosen on a page of its own; here is which of them go their own way. */
function Places({ app, state, acts, bot }: Given & { bot: Bot }) {
  const places = [...bot.groups, ...bot.people]
  const says = (place: Place) => (place.waitsForOk ? '等你说能不能答' : isBare(place) ? '还没选会话' : place.follows ? '跟着默认' : place.answerer ? (place.answerer.isHidden ? `${place.answerer.owner} 自己的会话` : place.answerer.title) : '只说迭代的变化')
  return html`
    <${Section} title="群和私聊" about=${places.length > 0 ? undefined : '还没有。拉它进群，或者在飞书里私聊它，这里就会多一行。'}>
      ${places.length > 0 && html`<div class="feishu-places">${places.map((place) => html`
        <div key=${place.id} class="item u-row u-two" ...${pressed(() => acts.showPlace(place.id))}>
          <div class="u-words"><div class="u-top"><span class="t cut" title=${calledIn(place)}>${calledIn(place)}</span>${place.kind === 'group' && place.people > 0 && html`<span class="small muted noshrink">${place.people} 人</span>`}</div><div class=${`u-sub cut ${isBare(place) ? 'warnfg' : ''}`} title=${says(place)}>${says(place)}</div></div>
          <span class="small muted noshrink">${mayWords(place)}</span></div>`)}</div>`}
      <${KnownAs} app=${app} state=${state} acts=${acts} bot=${bot} />
      <${AddGroup} name=${bot.name} />
    <//>`
}

/** Only people can put it into a group, and only in Feishu. */
function AddGroup({ name }: { name: string }) {
  const [isOpen, setOpen] = useState(false)
  return html`<div class="small muted"><button class="link" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>怎么拉进群</button>${isOpen && html`<div class="mt4">在飞书里打开那个群，点右上角“设置 → 群机器人 → 添加机器人”，搜「${name}」加进去。加好以后，这里自己会多一行。</div>`}</div>`
}

/** What is seldom done with the bot itself: in the ⋯ of its head. */
function aboutItself(state: BotsState, acts: BotActs, bot: Bot): (MenuItem | null | false)[] {
  const isBusy = state.doing.includes(`change ${bot.id}`)
  return [
    Boolean(bot.makersLink) && { label: '去飞书后台改名字、头像', act: () => void acts.open(bot.makersLink!) },
    { label: '换密钥', act: () => acts.openDialog('botSecret', { isNew: false }) },
    isInUse(bot) && bot.state.is !== 'stopped' && !isBusy && { label: '停用', act: () => void acts.change(bot.id, { isOn: false }) },
    LINE, { label: '断开', danger: true, act: () => acts.openDialog('botRemove', {}) }
  ]
}
