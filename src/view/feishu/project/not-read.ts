/**
 * 飞书项目 could not be read. However many parts of the page asked for something meanwhile, and however often, that is one
 * line, in the place where the content is: what was read before stays under it. It can be closed, and then it stays away
 * until something was read again, or until this person tries again themselves. What is known of why it was, the worker says
 * (`Detail`); nothing is guessed here.
 */
import type { Detail, Failure } from '../../../protocol'
import { html, type Child } from '../../lib/preact-htm.mjs'
import { atTime } from '../../logic/time'
import { Cross } from '../../parts/icons'
import { Reading } from '../../parts/reading'
import type { Read } from '../../store'
import type { ProjectActs } from './acts'
import { failingIn, isOfFeishu } from './failing'
import { isAway, type ProjectState } from './state'

type Given = { state: ProjectState; acts: ProjectActs }

/**
 * The one line. It is given both to the lists and to what is open beside them: where both are on screen, project.css shows
 * the first. `since`: when what stands under it was read.
 */
export function NotReadLine({ state, acts, now, since }: Given & { now: number; since?: number }) {
  const failing = failingIn(state)
  const { isClosed, isOpen, isOver } = state.notRead
  if (failing.length === 0) return isOver ? html`<div class="note ok mt8 feishu-not-read" role="status">读到了，已恢复。</div>` : null
  if (isClosed) return null
  const isReading = failing.some((one) => one.isReading)
  return html`
    <div class="note danger mt8 feishu-not-read" role="alert">
      <div class="row gap6"><b class="grow">飞书项目数据读取失败</b><button class="icon" title="关闭" aria-label="关闭" onClick=${acts.closeNotRead}><${Cross} /></button></div>
      <div>没读到${failing.map(({ what }) => what).join('、')}。${since ? `下面是 ${atTime(since, now)} 读到的。` : ''}${isAway(state) ? '现在改不了。' : ''}</div>
      <div class="row gap12 mt4"><button class="link" disabled=${isReading} onClick=${() => void acts.tryAgain()}>${isReading ? '正在读取…' : '重试'}</button>
        <button class="link" aria-expanded=${isOpen} onClick=${acts.unfoldNotRead}>${isOpen ? '收起详情' : '查看详情'}</button></div>
      ${isOpen && failing.map(({ name, failure }) => html`<${Why} key=${name} failure=${failure} />`)}
    </div>`
}

function Why({ failure: { text, detail } }: { failure: Failure }) {
  const lines: Detail['lines'] = detail ? [['时间', new Date(detail.at).toLocaleString('zh-CN')], ...detail.lines] : [['哪一类', text]]
  return html`<div class="kv mt8 feishu-why-not">${lines.flatMap(([name, value]) => [html`<span key=${name}>${name}</span>`, html`<span key=${`${name} is`} class="anywhere">${value}</span>`])}</div>`
}

/** As `Reading`, for what is read from Feishu: why it was not read says the one line, and here only that there is nothing yet. */
export function ReadHere<T>({ state, acts, read, what, retry, children }: Given & { read: Read<T>; what: string; retry: () => void; children: (value: T) => Child }) {
  const isSaid = isOfFeishu(read.failure)
  if (read.value === null && isSaid) return html`<${NotYet} state=${state} acts=${acts} what=${what} reading=${read.reading} />`
  return html`<${Reading} read=${isSaid ? { ...read, failure: null } : read} what=${what} retry=${retry}>${children}<//>`
}

/** With a way to try again only where the line that has it was closed. */
export const NotYet = ({ state, acts, what, reading }: Given & { what: string; reading: boolean }) => html`
  <div class="muted small mt8">还没有读到${what}。${state.notRead.isClosed && html` <button class="link" disabled=${reading} onClick=${() => void acts.tryAgain()}>${reading ? '正在读取…' : '重试'}</button>`}</div>`
