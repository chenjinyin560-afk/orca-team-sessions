/** What a bot may do in one group, or for one person in private, and in a group for whom. Each press holds at once; only its owner can say so. */
import type { InGroup, Place } from '../../../feishu/bot/protocol'
import { html, useEffect } from '../../lib/preact-htm.mjs'
import { Choice as Choose } from '../../parts/dialog'
import { Reading } from '../../parts/reading'
import { Hint } from '../../ui/states'
import type { BotActs } from './acts'
import type { BotsState } from './state'

/** Whether nothing keeps whoever answers there from doing more than that: then it is not offered that it only answers, but whom it answers at all. */
const cannotOnlyAnswer = ({ answerer }: Place) => answerer?.onlyAnswers === 'asked'

export function Allowed({ state, acts, place }: { state: BotsState; acts: BotActs; place: Place }) {
  const { id, kind, canAct = false, actAll = false, mayHands } = place
  const isBusy = !mayHands || state.doing.includes(`look ${id}`)
  const isGroup = kind === 'group'
  const isBound = cannotOnlyAnswer(place)
  const turn = (isOn: boolean) => () => { if (isOn !== canAct) void acts.look(place, { canAct: isOn }) }
  const who = isBound ? '谁能问它' : '谁能叫它动手'
  const unnamed = html`<${Unnamed} acts=${acts} place=${place} isBusy=${isBusy} />`
  return html`
    ${!isGroup && !canAct && unnamed}
    ${(!isBound || !isGroup) && html`
      <div role="radiogroup" aria-label="权限">
        <${Choose} on=${!canAct} title=${isBound ? '不答他' : '只回答'} about=${isBound ? '他问了，它说现在只答主人允许的人' : '照会话里的内容回答，不改文件、不运行命令'} disabled=${isBusy} onPick=${turn(false)} />
        <${Choose} on=${canAct} title="能动手" about="能写代码、改代码、运行命令，用你的额度。话直接进你的会话，会话不会因此公开" disabled=${isBusy} onPick=${turn(true)} />
      </div>`}
    ${isBound && html`<div class="small muted">这种 AI 关不掉动手的能力，所以${isGroup ? '只答你和你点名的人' : '没点名的不答'}。要谁都能问，换一个 Claude 或 Codex 的会话。</div>`}
    ${isGroup && (canAct || isBound) && html`
      <div class="u-label">${who}</div>
      ${!actAll && unnamed}
      <div role="radiogroup" aria-label=${who}>
        <${Choose} on=${!actAll} title="我点名的人" about=${isBound ? '没点名的人问，它说现在只答主人允许的人' : '没点名的人问，照样只回答'} disabled=${isBusy} onPick=${() => actAll && void acts.look(place, { canAct: true, actAll: false })} />
        ${!actAll && html`<${Named} state=${state} acts=${acts} place=${place} isBusy=${isBusy} />`}
        <${Choose} on=${actAll} title="群里所有人" about="都能叫它动手，以后进群的人也算；公司外面的人不算" disabled=${isBusy} onPick=${() => !actAll && void acts.look(place, { canAct: true, actAll: true })} />
      </div>`}
    ${!isGroup && html`<div class="small muted">只对他的私聊有效。他在群里能不能动手，看那个群。</div>`}`
}

/** Somebody was removed from the team, and with them went all of whom the server could not say that they are somebody else. Each is named again by a press of its own: one of them can be who was removed. */
function Unnamed({ acts, place, isBusy }: { acts: BotActs; place: Place; isBusy: boolean }) {
  if (!place.unnamed) return null
  const { removed, people } = place.unnamed
  const [gone, called] = [removed.join('、'), (name: string) => name || '没有名字的人']
  const buttons = place.kind === 'own'
    ? html`<button class="link" disabled=${isBusy} onClick=${() => void acts.look(place, { canAct: true })}>重新开</button>`
    : people.map((one) => html`<button key=${one.openId} class="link" disabled=${isBusy} onClick=${() => void acts.name(place, one, true)}>重新点${people.length > 1 ? ` ${called(one.name)}` : ''}</button>`)
  return html`
    <${Hint} act=${html`<span class="row gap8 wrap">${buttons}<button class="link" disabled=${isBusy} onClick=${() => void acts.look(place, { isUnnamedRead: true })}>关掉</button></span>`}>
      ${place.kind === 'own' ? `移除 ${gone} 时，认不出他是谁，他的“能动手”也关掉了。要的话重新开。` : `移除 ${gone} 时，认不出是谁的 ${people.length} 个人的点名也去掉了：${people.map(({ name }) => called(name)).join('、')}。要的话重新点。`}
    <//>`
}

/** Each of them can be named, and be taken back again, by one press. */
function Named({ state, acts, place, isBusy }: { state: BotsState; acts: BotActs; place: Place; isBusy: boolean }) {
  useEffect(() => { void acts.readPeople(place.id) }, [place.id])
  const read = state.people?.place === place.id ? state.people.read : null
  if (!read) return html`<div class="small muted feishu-indent" role="status">正在看群里有谁……</div>`
  return html`<div class="feishu-indent"><${Reading} read=${read} what="群里有谁" retry=${() => void acts.readPeople(place.id)}>${(all: InGroup[]) => {
    const others = all.filter(({ openId }) => openId !== place.mine)
    return others.length === 0 ? html`<div class="small muted">群里只有你。</div>` : html`
      <div class="row wrap gap12">${others.map((one) => html`<label key=${one.openId} class="row gap4 small feishu-tick"><input type="checkbox" checked=${one.isNamed} disabled=${isBusy || one.isOutside} onChange=${() => void acts.name(place, one, !one.isNamed)} />${one.name || '没有名字的人'}${one.isOutside && html`<span class="tiny muted">公司外面的，不能点名</span>`}</label>`)}</div>
      ${!others.some(({ isNamed }) => isNamed) && html`<div class="tiny muted">还没有点名：只有你能${cannotOnlyAnswer(place) ? '问它' : '叫它动手'}。</div>`}`
  }}<//></div>`
}
