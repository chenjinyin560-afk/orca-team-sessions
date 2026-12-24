/** 待办 as it is drawn: the first few rows, and the rest behind a press. */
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
import { rowsFor, type Row, type RowAct } from './todo'

const FIRST = 4

export function Todo({ app }: { app: App }) {
  const [isAll, setAll] = useState(false)
  const rows = rowsFor(app)
  const left = rows.length - FIRST
  return html`
    ${rows.length === 0 && html`<${Empty} title="现在没有等你的事"><div class="mt12"><button class="btn sm" onClick=${() => app.acts.showTab('team')}>看同事在做什么</button></div><//>`}
    ${(isAll ? rows : rows.slice(0, FIRST)).map((row, at) => html`<${TodoRow} key=${row.id} row=${row} now=${app.state.now} isFirst=${at === 0} later=${app.acts.later} />`)}
    ${left > 0 && html`<div class="row wrap tails"><button class="fold" aria-expanded=${isAll} onClick=${() => setAll(!isAll)}>${isAll ? '收起' : `还有 ${left} 件`}</button></div>`}`
}

const whenOf = ({ at }: Row, now: number): string => (typeof at === 'number' ? ago(at, now) : at ?? '')

function Picture({ row: { who, agent, urgency }, size }: { row: Row; size?: number }) {
  if (who) return html`<${Avatar} id=${who.id} name=${who.name} size=${size} />`
  if (agent) return html`<span class="tool big"><${AgentMark} agent=${agent} /></span>`
  return html`<span class=${`tool big ${urgency === 'fatal' ? 'dangerfg' : ''}`}><${urgency === 'fatal' ? Alarm : Bell} /></span>`
}

/** As a row of the lists is: who and since when above, one sentence in the middle. Where only one thing can be done, its button is on the right. */
function TodoRow({ row, now, isFirst, later }: { row: Row; now: number; isFirst: boolean; later: Clock['later'] }) {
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
        <div class="row gap6 tiny muted"><span class="grow">${urgency === 'fatal' && html`<b class="dangerfg">致命</b> · `}${who && html`<b class="fg">${who.name}</b> · `}<span title=${typeof at === 'number' ? inFull(at) : undefined}>${whenOf(row, now)}</span></span></div>
        <div class="anywhere">${text}</div>
        ${code && html`<div class="runs2 mono anywhere">${code}</div>`}
        ${quote && html`<div class="small muted words">${quote}</div>`}
        ${!isLone && acts.length > 0 && html`<div class="row gap6 mt4 wrap">${buttons}</div>`}
      </div>
      ${isLone && buttons}
    </div>`
}
