/** 待办 as it is drawn: a row for each thing, all of them; what could not be read is said ahead of them, so that nobody takes that for nothing. */
import type { App } from '../acts'
import type { Clock } from '../clock'
import { html } from '../lib/preact-htm.mjs'
import { ago } from '../logic/time'
import { useSettled } from '../parts/settled'
import { Row } from '../ui/list'
import { Nothing, Problem, Tag, Waiting } from '../ui/states'
import { keyOfBeside } from '../shell/page'
import { isUnheard, notRead, rowsFor, type Listed } from './rows'

export function Todo({ app }: { app: App }) {
  const { state, acts } = app
  const [rows, unread, beside] = [rowsFor(app), notRead(app), state.beside.at(-1)]
  const open = state.open ?? (beside && keyOfBeside(beside))
  return html`
    ${unread.map(({ name, failure }) => html`
      <${Problem} key=${name} what=${`没读到“${name}”`} why=${failure.text}><button class="btn sm" disabled=${state.refreshing} onClick=${acts.refresh}>${state.refreshing ? '正在读取…' : '重新读取'}</button><//>`)}
    ${rows.length === 0 && unread.length === 0 && (isUnheard(app) ? html`<${Waiting} rows=${2} what="等你的事" />` : html`<${Nothing} title="现在没有等你的事" />`)}
    ${rows.map((row) => html`<${TodoItem} key=${row.id} row=${row} isOn=${row.id === open} now=${state.now} later=${acts.later} />`)}`
}

function TodoItem({ row, isOn, now, later }: { row: Listed; isOn: boolean; now: number; later: Clock['later'] }) {
  const { id, name, tone, title, sub, at, words, note, act: { act, isMain, isBusy, going = '正在发…', rests, ...button }, more, open } = row
  const settled = useSettled([title, sub, words, button.name].join('\n'), later)
  const isResting = rests !== undefined && settled.rests !== null
  const press = () => { if (rests === undefined || settled.isStill()) act() }
  return html`
    <div ref=${settled.at}>
      <${Row} isStacked id=${id} isOn=${isOn} open=${open} title=${title} sub=${sub} at=${at === undefined ? undefined : ago(at, now)} whole=${words}
        below=${html`<${Tag} tone=${tone}>${name}<//>${note && html`<span class="warnfg">${note}</span>`}`} items=${more && more.length > 0 ? () => more : undefined}
        acts=${html`<button class=${`btn sm ${isMain ? 'pri' : ''}`} disabled=${isBusy || isResting} onClick=${press}>${isBusy ? going : settled.rests === 'changed' && rests ? rests : button.name}</button>`} />
    </div>`
}
