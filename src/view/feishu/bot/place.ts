/** What holds in one group, or for one person in private: who answers there, what people may have it do, and how it looks in Feishu. Each press holds at once. */
import type { Bot, Place } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html, useLayoutEffect } from '../../lib/preact-htm.mjs'
import { Reading } from '../../parts/reading'
import { BesideHead } from '../../shell/beside'
import { Section } from '../../ui/form'
import type { BotActs } from './acts'
import { Allowed } from './allowed'
import { Trouble } from './bot'
import { Exchange, Pictured, REPLIES } from './look'
import { calledIn, JustDone, PlaceFace } from './parts'
import { AboutAnswerer, PickForPlace } from './pick'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs }

export function PlaceBeside({ app, state, acts, id }: Given & { id: string }) {
  const chat = state.all.value?.chats?.find((one) => one.id === id)
  const botId = chat?.bot ?? state.open?.id
  // Opened from elsewhere, the list may still be on its way.
  useLayoutEffect(() => { if (!chat && !state.all.reading) void acts.readAll() }, [])
  useLayoutEffect(() => { if (botId) void acts.readOne(botId, id) }, [botId, id])
  const read = botId && state.open?.id === botId ? state.open.bot : null
  const bot = read?.value ?? null
  const place = [...bot?.groups ?? [], ...bot?.people ?? []].find((one) => one.id === id)
  const known = place ?? chat
  return html`
    <${BesideHead} app=${app} title=${known ? calledIn(known) : '群设置'} mark=${known && html`<${PlaceFace} place=${known} size=${32} />`} sub=${bot && [bot.name, known?.kind === 'group' && known.people > 0 && `${known.people} 人`].filter(Boolean).join(' · ')} />
    <div class="body">
      ${read && html`<${Reading} read=${read} what="这里的设置" retry=${() => void acts.readOne(botId!)}>${(one: Bot) => (place ? html`<${Settings} app=${app} state=${state} acts=${acts} bot=${one} place=${place} />` : html`<div class="note plain mt8">机器人已经不在这里了。</div>`)}<//>`}
    </div>`
}

function Settings({ app, state, acts, bot, place }: Given & { bot: Bot; place: Place }) {
  const [isGroup, isMine] = [place.kind === 'group', Boolean(place.who?.isMe)]
  const isBusy = state.doing.includes(`look ${place.id}`)
  return html`
    <${JustDone} state=${state} acts=${acts} bot=${bot.id} />
    <${Trouble} acts=${acts} bot=${bot} />
    <${Section} title="由哪个会话回答" about=${isGroup ? '这里改的会话和权限只对这个群有效。' : isMine ? '这里改的只对你和它的私聊有效。你说的话直接进这个会话。' : '这里改的会话和权限只对他的私聊有效。'}>
      <${PickForPlace} app=${app} state=${state} acts=${acts} bot=${bot} place=${place} />
      <${AboutAnswerer} app=${app} state=${state} acts=${acts} of=${place} where=${isGroup ? '群里' : '这个私聊里'} />
      ${isGroup && html`<${Outside} state=${state} acts=${acts} place=${place} />`}
      ${bot.bound !== undefined && html`<div class="small"><button class="link" onClick=${() => void acts.show(bot.id)}>去改「${bot.name}」的默认会话</button></div>`}
    <//>
    ${place.canAct !== undefined && !isMine && place.answerer && html`<${Section} title="权限"><${Allowed} state=${state} acts=${acts} place=${place} /><//>`}
    <${Section} title="在飞书里怎么显示">
      <div class="feishu-pics two" role="radiogroup" aria-label="在飞书里怎么显示">${(['thread', 'quote'] as const).map((one) => html`
        <${Pictured} key=${one} isOn=${place.reply === one} name=${REPLIES[one].name} about=${isGroup ? REPLIES[one].about : REPLIES[one].inOwn} disabled=${isBusy} onPick=${() => void acts.look(place, { reply: one })}><${Exchange} of=${bot} isGroup=${isGroup} reply=${one} /><//>`)}</div>
      <div><button class="btn sm" onClick=${() => acts.openDialog('botLook', { place: place.id })}>消息头样式</button></div>
    <//>`
}

/** People of other companies in a group read what is answered there: that is said for as long as it is so, with the way to have it answer there or not. */
export function Outside({ state, acts, place }: { state: BotsState; acts: BotActs; place: Pick<Place, 'id' | 'isExternal' | 'waitsForOk' | 'answerer'> }) {
  const { id, isExternal, waitsForOk, answerer } = place
  if (isExternal === false) return null
  if (isExternal === null) return html`<div class="small muted">没查到这个群里有没有公司外面的人。有的话，他们也看得到回答。</div>`
  const put = (outsideOk: boolean) => () => void acts.look(place, { outsideOk })
  return html`<div class="small warnfg">${waitsForOk ? '这个群里有公司外面的人，他们也看得到回答，所以还没有在这里答。' : '这个群里有公司外面的人，他们也看得到回答。'}
    ${(answerer || waitsForOk) && html`<button class="link inline" disabled=${state.doing.includes(`look ${id}`)} onClick=${put(Boolean(waitsForOk))}>${waitsForOk ? '仍然接' : '不在这里答'}</button>`}</div>`
}
