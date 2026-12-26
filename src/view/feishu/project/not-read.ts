/**
 * How new what is on screen is, and what of it Feishu did not give. Each thing that could not be read says so in its own
 * place, in one sentence, and is in nobody's way: what was read before stays under it. Only where Feishu cannot be reached
 * for anything, one line over all of it says that, and the places are silent. That line can be closed: then it stays away
 * until something was read again, or until this person tries again themselves. What is known of why it was, the worker says
 * (`Detail`); nothing is guessed here.
 */
import type { Detail, Failure } from '../../../protocol'
import { html, useState, type Child } from '../../lib/preact-htm.mjs'
import { ago, atTime, inFull } from '../../logic/time'
import { Cross } from '../../parts/icons'
import { Reading } from '../../parts/reading'
import type { Read } from '../../store'
import type { ProjectActs } from './acts'
import { failingIn, isOfFeishu } from './failing'
import { isAway, type ProjectState } from './state'

type Given = { state: ProjectState; acts: ProjectActs }

/** By the clock: that of today without its day. */
const clockAt = (at: number, now: number): string => atTime(at, now).replace(/^今天 /, '')
/** What is older than this says when it was read, while it is read anew. */
const OLD = 2 * 60_000

/** When this was read. It has a place that is always there, so that nothing moves when it changes. `isQuiet`: only where it is old and nothing newer is there yet. */
export function WhenRead({ read: { reading, failure }, at, now, isQuiet = false }: { read: Read<unknown>; at: number | undefined; now: number; isQuiet?: boolean }) {
  if (!at) return null
  const isOld = now - at > OLD && (reading || failure !== null)
  if (isQuiet && !isOld) return null
  return html`<span class="tiny muted" title=${inFull(at)}>${isOld ? `${clockAt(at, now)} 读到的${reading ? '，正在读新的…' : ''}` : `${ago(at, now)}看过飞书`}</span>`
}

/**
 * The one line for when Feishu cannot be reached. It is given both to the lists and to what is open beside them: where both
 * are on screen, project.css shows the first. `since`: when what stands under it was read.
 */
export function NotReadLine({ state, acts, now, since }: Given & { now: number; since?: number }) {
  const { isClosed, isOpen, isOver } = state.notRead
  if (!isAway(state)) return isOver ? html`<div class="small okfg mt8 feishu-not-read" role="status">连上飞书了，已经读到新的。</div>` : null
  if (isClosed) return null
  const failing = failingIn(state)
  const isReading = failing.some((one) => one.isReading)
  const isCut = failing.some(({ failure }) => failure.kind === 'no_feishu')
  return html`
    <div class="small mt8 feishu-not-read" role="alert">
      <div class="row gap6"><span class="grow">${isCut ? '连不上飞书' : '飞书现在读不出来'}${since ? `，下面是 ${clockAt(since, now)} 读到的，现在改不了` : ''}。</span>
        <${Again} reading=${isReading} retry=${acts.tryAgain} isOpen=${isOpen} unfold=${acts.unfoldNotRead} />
        <button class="icon" title="关闭" aria-label="关闭" onClick=${acts.closeNotRead}><${Cross} /></button></div>
      ${isOpen && failing.map(({ name, failure }) => html`<${Why} key=${name} failure=${failure} />`)}
    </div>`
}

const Again = ({ reading, retry, isOpen, unfold }: { reading: boolean; retry: () => unknown; isOpen: boolean; unfold: () => void }) => html`
  <button class="link noshrink" disabled=${reading} onClick=${() => void retry()}>${reading ? '正在读取…' : '重试'}</button>
  <button class="link noshrink" aria-expanded=${isOpen} onClick=${unfold}>${isOpen ? '收起详情' : '详情'}</button>`

function Why({ failure: { text, detail } }: { failure: Failure }) {
  const lines: Detail['lines'] = detail ? [['时间', new Date(detail.at).toLocaleString('zh-CN')], ...detail.lines] : [['哪一类', text]]
  return html`<div class="kv mt4 feishu-why-not">${lines.flatMap(([name, value]) => [html`<span key=${name}>${name}</span>`, html`<span key=${`${name} is`} class="anywhere">${value}</span>`])}</div>`
}

/** That this one thing could not be read, in the place where it would be; nothing where the one line says it for all, but for a way to try again where that was closed. */
export function Missed({ state, acts, read: { value, reading, failure }, what, retry }: Given & { read: Read<unknown>; what: string; retry: () => unknown }) {
  const [isOpen, setOpen] = useState(false)
  if (!failure || !isOfFeishu(failure)) return null
  if (isAway(state)) {
    return value !== null ? null : html`<div class="muted small mt8">还没有读到${what}。${state.notRead.isClosed && html` <button class="link" disabled=${reading} onClick=${() => void acts.tryAgain()}>${reading ? '正在读取…' : '重试'}</button>`}</div>`
  }
  return html`
    <div class="muted small mt4 feishu-missed" role="status">
      <div class="row gap6 wrap"><span>没读到${value !== null && '新的'}${what}。</span><${Again} reading=${reading} retry=${retry} isOpen=${isOpen} unfold=${() => setOpen(!isOpen)} /></div>
      ${isOpen && html`<${Why} failure=${failure} />`}
    </div>`
}

/** As `Reading`, for what is read from Feishu. */
export function ReadHere<T>({ state, acts, read, what, retry, children }: Given & { read: Read<T>; what: string; retry: () => unknown; children: (value: T) => Child }) {
  if (!isOfFeishu(read.failure)) return html`<${Reading} read=${read} what=${what} retry=${retry}>${children}<//>`
  const draw = Array.isArray(children) ? children[0] as (value: T) => Child : children
  return html`<${Missed} state=${state} acts=${acts} read=${read} what=${what} retry=${retry} />${read.value !== null && draw(read.value)}`
}
