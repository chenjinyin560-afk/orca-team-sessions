/** Before somebody answers in a group: whose place they take, how many people read it, who can see the session from then on, and how sure it is that they only answer. All of it is said before, never after. */
import type { Bot, Choice, Place, Who } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html, useEffect, useState } from '../../lib/preact-htm.mjs'
import { Choice as Choose, Dialog, Leave } from '../../parts/dialog'
import { Spin } from '../project/parts'
import type { BotActs, Choosing } from './acts'
import { BeginsIn } from './begin-in'
import { answererFrom, brief, isWrittenInto, offered, quoted, whoFrom, whose } from './parts'
import { nameOf } from './place'
import type { BotsState } from './state'

/** How it is kept that this one only answers, in words for its owner. */
const ONLY: Record<Choice['onlyAnswers'], (one: Choice) => string> = {
  tools: () => '从它复制一份只能看的来答，不打断正在做的',
  sandbox: () => '从它复制一份只能看的来答，不打断正在做的',
  asked: ({ agent }) => `${agent.name} 关不掉工具：每一句直接问这个会话，后面叮嘱它别动代码，不敢保证`
}
/** Nothing keeps a session that is only begun from doing more than answering. */
const NEW_CAN_ACT = '新开的会话是能动手的：群里你让他发话的人，能叫它改代码。只要它回答的话，先开好一个会话，再来接它。'

/** Who gets an answer. A session that only answers is there for all in the group: whoever connects it agrees to that here, once. */
export function WhoCanAsk({ one, hands, asksFirst, disabled, onPick }: { one: Choice; hands: boolean; asksFirst: boolean; disabled: boolean; onPick: (asksFirst: boolean) => void }) {
  if (one.kind === 'bot') return null // it says so itself
  if (hands || one.onlyAnswers === 'asked') return html`<div class="small mt8">${hands ? '能动手，所以' : `${one.agent.name} 关不掉工具，可能会动手，所以`}你没同意过的人来问，先问你一声。</div>`
  return html`
    <div class="row gap12 wrap mt8"><span>${asksFirst ? '你没同意过的人来问，先问你一声。' : '群里每个人都能问，直接答，用你的额度。'}</span>
      <label class="row gap4 small muted feishu-tick"><input type="checkbox" checked=${asksFirst} disabled=${disabled} onChange=${(event: Event) => onPick((event.target as HTMLInputElement).checked)} />改成先问我</label></div>`
}

/** What comes of it, of which nothing is about how it answers. */
export function WhatComes({ place, one, hands = false }: { place: Place; one: Choice; hands?: boolean }) {
  const before = place.answerer && place.answerer.key !== one.key ? place.answerer : null
  const from = one.answersIn && one.answersIn.id !== place.id ? one.answersIn : null
  const isWritten = isWrittenInto(one, hands)
  return html`
    ${before && html`<div class="note warn"><b>会顶掉${whose(before)}。</b>它以后不在这个群里答。</div>`}
    ${from && html`<div class="note warn mt8">${from.name} 会变成没有人答：一个会话只接一个群。</div>`}
    <div class="mt8">${place.people > 0 ? `${place.people} 个人都看得到它的回答。` : '群里的人都看得到它的回答。'}${isWritten && !one.isForTeam && '他们说的话会进这个会话，所以它会变成全团队能看。'}</div>
    ${one.isLocal && html`<div class="small muted mt4">${isWritten ? '它还只在你这台电脑上，接上的时候会先共享出去，去掉里面的密码，长的要一两分钟。' : '会话留在你这台电脑上，不上传，只有回答从这里回到群里。这台电脑要连着。'}</div>`}
    ${one.kind === 'bot' && html`
      <div class="small muted mt8">每个话题、每个私聊的人，是它单独的一段聊天，互不串。记忆和技能照旧，能做什么照它自己的设置。你的 Orca 要开着，关着时会说“没送进去”。</div>
      <div class="small muted mt8">群里只有你问了它就答；别人问，先问你一声：它可能会动手，这里拦不住。</div>
      <div class="small muted mt8">它在 Orca 里已经接过飞书的话，那是另一个飞书机器人，两个都能用。</div>`}`
}

/** What stands over the page once it is so. */
const connected = (bot: Bot, place: Place, one: Choice) => `接上了。${nameOf(place)} 里 @${bot.name}，就是${quoted(one, 10)}来答。`

/** What a copy knows less of on some computers. */
function NoFiles({ state, acts, one, who }: { state: BotsState; acts: BotActs; one: Choice; who: Who }) {
  useEffect(() => { void acts.readReach(one.key, who) }, [one.key])
  return state.reach?.key === one.key && state.reach.reads === false ? html`<div class="small mt8">在这台电脑上，它只照会话里说过的来答，不去翻文件。</div>` : null
}

export function TieDialog({ app, state, acts, about }: { app: App; state: BotsState; acts: BotActs; about: { bot: string; place: string; choice: Choosing; hands?: true; ask?: string } }) {
  const [isAllowed, setAllowed] = useState(about.hands ?? false)
  const [asksFirst, setAsksFirst] = useState(false)
  const open = state.open?.id === about.bot ? state.open.bot : null
  const bot = open?.value
  const place = bot?.groups.find(({ id }) => id === about.place)
  const [one, who] = [answererFrom(about.choice, state.choices.value), whoFrom(about.choice, state.choices.value)]
  // From the page of a session, the bot is only being read when this opens.
  if ((!open || open.reading || state.choices.reading) && (!bot || !place || !one)) return html`<${Dialog} title="接到群里" onClose=${acts.closeDialog}><div class="muted small" role="status">正在看这个群……</div><//>`
  if (!bot || !place || !one || !who) return html`<${Dialog} title="接到群里" onClose=${acts.closeDialog}><div class="note plain">${open?.failure?.text ?? state.choices.failure?.text ?? '这个群或者这个会话已经不在了。'}</div><//>`
  const isGoingOn = state.doing.includes(`tie ${place.id}`)
  const hands = one.kind === 'new' || isAllowed
  const mayAsk = (one.lets ?? []).filter((name) => name !== app.state.status.value?.me?.name)
  const go = async () => {
    if (one.kind === 'new' && !await acts.keepBeginIn()) return
    if (!await acts.tie(bot.id, { place }, who, connected(bot, place, one), { hands, asksFirst })) return
    acts.closeDialog()
    if (about.ask) void acts.again(about.ask, { isTied: true })
  }
  return html`
    <${Dialog} title=${`接到 ${nameOf(place)}`} onClose=${acts.closeDialog}
      foot=${html`<${Leave} isGoingOn=${isGoingOn} onClose=${acts.closeDialog} /><button class="btn pri" disabled=${isGoingOn || place.isExternal !== false || (one.kind === 'new' && !state.beginIn.value?.workspaceId)} onClick=${go}>${isGoingOn ? '正在接…' : place.answerer?.key === one.key ? '好' : place.answerer ? '换成它' : '接上'}</button>`}>
      <div class="small muted">群里 @${bot.name}，由${quoted(one)}来答${about.ask && '。刚才没送到的那一句，接上以后就送给它'}</div>
      ${place.isExternal !== false ? html`<div class=${`note mt8 ${place.isExternal ? 'danger' : 'plain'}`}>${place.isExternal ? '这个群里有公司外面的人，先不能接：回答会给他们看到。' : '正在问飞书，群里有没有公司外面的人。问到了才能接。'}</div>` : html`
        <div class="mt8"><${WhatComes} place=${place} one=${one} hands=${hands} /></div>
        ${one.kind === 'new' && html`<div class="note warn mt8">${NEW_CAN_ACT}</div><${BeginsIn} state=${state} acts=${acts} disabled=${isGoingOn} />`}
        ${one.kind === 'session' && html`
          <div class="mt8" role="radiogroup" aria-label="在群里能做什么">
            <${Choose} on=${!hands} title="只回答，不动代码" about=${ONLY[one.onlyAnswers](one)} disabled=${isGoingOn} onPick=${() => setAllowed(false)} />
            <${Choose} on=${hands} title="也能叫它动手" about=${`只有你让他发话的人能叫：${mayAsk.length > 0 ? mayAsk.join('、') : '现在一个也没有'}`} disabled=${isGoingOn} onPick=${() => setAllowed(true)} />
          </div>`}
        ${one.kind === 'session' && !isWrittenInto(one, hands) && html`<${NoFiles} state=${state} acts=${acts} one=${one} who=${who} />`}
        <${WhoCanAsk} one=${one} hands=${hands} asksFirst=${asksFirst} disabled=${isGoingOn} onPick=${setAsksFirst} />
        ${isGoingOn && one.isLocal && isWrittenInto(one, hands) && html`<div class="row gap6 small muted mt8" role="status"><${Spin} />正在先共享这个会话，长的要一两分钟</div>`}`}
    <//>`
}

/** The same without a dialog, for a bot that is only being made: a group, and one of three kinds of whoever answers. */
export function PickAnswer({ state, acts, bot }: { state: BotsState; acts: BotActs; bot: Bot }) {
  const free = bot.groups.filter(({ answerer, isExternal }) => !answerer && isExternal === false)
  const { value: choices, reading } = state.choices
  const own = offered(choices?.sessions ?? []).filter(({ isMine }) => isMine)
  // Made for one of their Orca Bots, which answers in their own chat already: the same one is proposed here.
  const mine = bot.people.find(({ who }) => who?.isMe)?.answerer
  const [picked, pick] = useState('')
  const [kind, setKind] = useState<'session' | 'bot' | 'new'>(mine?.kind === 'bot' ? 'bot' : 'session')
  const [session, setSession] = useState('')
  const [asksFirst, setAsksFirst] = useState(false)
  const [orcaBot, setOrcaBot] = useState(mine?.kind === 'bot' ? mine.key.replace(/^orca-bot:/, '') : '')
  const place = free.find(({ id }) => id === picked) ?? free[0]
  if (!place) return null
  const isBusy = state.doing.includes(`tie ${place.id}`)
  const chosen: Choosing = kind === 'new' ? { isNew: true } : kind === 'bot' ? { orcaBot: orcaBot || (choices?.bots?.[0]?.id ?? '') } : { session: session || ((own.find(({ answersIn }) => !answersIn) ?? own[0])?.key ?? '') }
  const [one, who] = [answererFrom(chosen, choices), whoFrom(chosen, choices)]
  const go = async () => {
    if (!one || !who || (one.kind === 'new' && !await acts.keepBeginIn())) return
    await acts.tie(bot.id, { place }, who, connected(bot, place, one), { hands: one.kind === 'new', asksFirst })
  }
  const select = (label: string, value: string, options: [id: string, name: string][], change: (id: string) => void) => html`
    <select class="input wide" aria-label=${label} value=${value} disabled=${isBusy} onChange=${(event: Event) => change((event.target as HTMLSelectElement).value)}>${options.map(([id, name]) => html`<option key=${id} value=${id} selected=${id === value}>${name}</option>`)}</select>`
  return html`
    <div class="feishu-pick">
      ${select('哪个群', place.id, free.map((group) => [group.id, `${nameOf(group)}${group.people > 0 ? `（${group.people} 人）` : ''}`]), pick)}
      <div class="mt8" role="radiogroup" aria-label="谁来答">
        <${Choose} on=${kind === 'session'} title="一个会话" about="群里问的，它照自己做过的答" onPick=${() => setKind('session')} />
        ${kind === 'session' && html`<div class="feishu-indent">${own.length > 0 ? select('哪个会话', one?.key ?? '', own.map(({ key, title }) => [key, brief(title, 18)]), setSession) : html`<span class="small muted">${reading ? '正在看你有哪些会话……' : '你还没有会话，选“新开一个会话”'}</span>`}</div>`}
        ${choices?.bots && choices.bots.length > 0 && html`
          <${Choose} on=${kind === 'bot'} title=${choices.bots.length === 1 ? `我的 Orca Bot「${choices.bots[0].name}」` : '我的一个 Orca Bot'} about="每个话题是它单独的一段聊天，互不串。你的 Orca 要开着" onPick=${() => setKind('bot')} />
          ${kind === 'bot' && choices.bots.length > 1 && html`<div class="feishu-indent">${select('哪个 Orca Bot', 'orcaBot' in chosen ? chosen.orcaBot : '', choices.bots.map(({ id, name }) => [id, name]), setOrcaBot)}</div>`}`}
        <${Choose} on=${kind === 'new'} title="新开一个会话" about="专门答这个群，也能动手" onPick=${() => setKind('new')} />
      </div>
      ${one && html`<div class="small mt8"><${WhatComes} place=${place} one=${one} /></div>${one.kind === 'new' ? html`<div class="note warn mt4">${NEW_CAN_ACT}</div><${BeginsIn} state=${state} acts=${acts} disabled=${isBusy} />` : one.kind === 'session' && html`<div class="small muted mt4">只回答，不动代码，以后能改。${one.onlyAnswers === 'asked' && `${ONLY.asked(one)}。`}</div>`}
        <${WhoCanAsk} one=${one} hands=${one.kind === 'new'} asksFirst=${asksFirst} disabled=${isBusy} onPick=${setAsksFirst} />`}
      <button class="btn sm pri mt8" disabled=${!one || !who || isBusy || (one.kind === 'new' && !state.beginIn.value?.workspaceId)} onClick=${go}>${isBusy ? '正在接…' : `接到 ${nameOf(place)}`}</button>
    </div>`
}
