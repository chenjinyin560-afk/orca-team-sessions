/** 待办 as it is drawn: the first few rows, the rest behind a press, and what is only told folded away under them. */
import type { App } from '../acts'
import type { Clock } from '../clock'
import { html, useState } from '../lib/preact-htm.mjs'
import { ago, inFull } from '../logic/time'
import { AgentMark } from '../parts/agent-marks'
import { Avatar } from '../parts/avatar'
import { Alarm, Bell } from '../parts/icons'
import { Empty } from '../parts/reading'
import { pressed } from '../parts/rows'
import { useSettled } from '../parts/settled'
import { asideOf, rowsFor, type Row, type RowAct } from './todo'

const FIRST = 4

export function Todo({ app }: { app: App }) {
  const [isAll, setAll] = useState(false)
  const [isTold, setTold] = useState(false)
  const { rows, news, tails } = rowsFor(app)
  const { now, notAsked } = app.state
  const left = rows.length - FIRST
  return html`
    ${notAsked !== null ? html`<div class="small muted inset" role="status">${notAsked ? `没问到你的哪些会话在等你：${notAsked}` : '有些没查到：有的工作区，Orca 没说里面有没有在等你的。'} <button class="link" onClick=${() => void app.acts.refresh()}>重试</button></div>` : rows.length === 0 && html`<${Empty} title="现在没有等你的事"><div class="mt12"><button class="btn sm" onClick=${() => app.acts.showTab('team')}>看同事在做什么</button></div><//>`}
    ${(isAll ? rows : rows.slice(0, FIRST)).map((row, at) => html`<${TodoRow} key=${row.id} row=${row} now=${now} isFirst=${at === 0} later=${app.acts.later} onAside=${() => app.acts.putAside(asideOf(row))} />`)}
    ${(left > 0 || tails.length > 0 || news.length > 0) && html`
      <div class="row wrap tails">
        ${left > 0 && html`<button class="fold" aria-expanded=${isAll} onClick=${() => setAll(!isAll)}>${isAll ? '收起' : `还有 ${left} 件`}</button>`}
        ${tails.map(({ id, text, act }) => html`<button key=${id} class="fold" onClick=${act}>${text}</button>`)}
        ${news.length > 0 && html`<button class="fold" aria-expanded=${isTold} onClick=${() => setTold(!isTold)}>${isTold ? '▾' : '▸'} ${news.length} 件告诉你一声</button>`}
      </div>`}
    ${isTold && news.length > 0 && html`
      <div class="told">
        ${news.map((row) => html`
          <div key=${row.id} class=${`item tight ${row.open ? '' : 'plain'}`} ...${row.open ? pressed(row.open) : {}}>
            <${Picture} row=${row} size=${20} /><span class="grow anywhere">${row.who && html`<b>${row.who.name}</b> `}${row.text}</span><span class="tiny muted noshrink">${whenOf(row, now)}</span>
          </div>`)}
        <button class="link small inset" onClick=${() => news.forEach((row) => row.known?.())}>都知道了</button>
      </div>`}`
}

const whenOf = ({ at }: Row, now: number): string => (typeof at === 'number' ? ago(at, now) : at ?? '')

function Picture({ row: { who, agent, urgency }, size }: { row: Row; size?: number }) {
  if (who) return html`<${Avatar} id=${who.id} name=${who.name} size=${size} />`
  if (agent) return html`<span class="tool big"><${AgentMark} agent=${agent} /></span>`
  return html`<span class=${`tool big ${urgency === 'fatal' ? 'dangerfg' : ''}`}><${urgency === 'fatal' ? Alarm : Bell} /></span>`
}

/** As a row of the lists is: who and since when above, one sentence in the middle. Where only one thing can be done, its button is on the right. */
function TodoRow({ row, now, isFirst, later, onAside }: { row: Row; now: number; isFirst: boolean; later: Clock['later']; onAside: () => void }) {
  const { urgency, who, at, text, quote, code, acts, open } = row
  const isLone = acts.length === 1
  const settled = useSettled([text, quote, code, ...acts.map(({ name }) => name)].join('\n'), later)
  const button = ({ name, act, isMain, isBusy, rests }: RowAct) => html`
    <button key=${name} class=${`btn sm ${isLone ? 'mid' : ''} ${isMain ? 'pri' : ''}`} disabled=${isBusy || (rests !== undefined && settled.rests !== null)} onClick=${() => { if (rests === undefined || settled.isStill()) act() }}>${(settled.rests === 'changed' && rests) || name}</button>`
  const buttons = (acts as RowAct[]).map(button)
  return html`
    <div ref=${settled.at} class=${`item need ${isFirst ? 'first' : ''} ${open ? '' : 'plain'}`} ...${open ? pressed(open) : {}}>
      <${Picture} row=${row} />
      <div class="col grow">
        <div class="row gap6 tiny muted"><span class="grow">${urgency === 'fatal' && html`<b class="dangerfg">致命</b> · `}${who && html`<b class="fg">${who.name}</b> · `}<span title=${typeof at === 'number' ? inFull(at) : undefined}>${whenOf(row, now)}</span></span><button class="link aside" title="今天不再出现，明天还在这里" onClick=${onAside}>先不管</button></div>
        <div class="anywhere">${text}</div>
        ${code && html`<div class="runs2 mono anywhere">${code}</div>`}
        ${quote && html`<div class="small muted anywhere">${quote}</div>`}
        ${!isLone && acts.length > 0 && html`<div class="row gap6 mt4 wrap">${buttons}</div>`}
      </div>
      ${isLone && buttons}
    </div>`
}
