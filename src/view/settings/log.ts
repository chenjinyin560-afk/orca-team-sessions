/** What administrators did, the newest first. */
import type { LogEntry } from '../../protocol'
import type { App } from '../acts'
import { html, useState } from '../lib/preact-htm.mjs'
import { ago, inFull } from '../logic/time'
import { Reading } from '../parts/reading'
import { useTwoLines } from '../parts/two-lines'
import { Leads } from '../ui/form'

/** The server keeps this many entries of the log in sight; so many of them are shown before more are asked for. */
const [LISTED, FIRST] = [50, 6]

export function Log({ app: { state, acts } }: { app: App }) {
  const { log, wholeLog } = state.settings
  const [isOpen, setOpen] = useState(false)
  return html`
    <section class="u-section" aria-label="操作记录">
      <${Leads} label="操作记录" about="管理员做过的事，留 180 天" isOpen=${isOpen} onPress=${() => setOpen(!isOpen)} />
      ${isOpen && html`<${Reading} read=${log} what="操作记录" retry=${acts.settings.readLog}>${(entries: LogEntry[]) => html`
        <div>
          ${entries.length === 0 && html`<div class="small muted">还没有。邀请、移除、设管理员、重新登录码、开关功能，都会记在这里。</div>`}
          ${(wholeLog ? entries : entries.slice(0, FIRST)).map((entry, nth) => html`<${LogLine} key=${`${entry.at} ${nth}`} entry=${entry} now=${state.now} />`)}
          ${entries.length > FIRST && html`<button class="btn sm ghost" aria-expanded=${wholeLog} onClick=${acts.settings.toggleWholeLog}>${wholeLog ? `只看前 ${FIRST} 条` : `再看 ${entries.length - FIRST} 条`}</button>`}
          ${entries.length >= LISTED && wholeLog && html`<div class="small muted">只列出最近 ${LISTED} 条。</div>`}
        </div>`}<//>`}
    </section>`
}

/**
 * One thing that was done. Two lines of it are shown, so that a long one does not push the others apart; 展开 shows all of it.
 */
function LogLine({ entry: { at, name, text }, now }: { entry: LogEntry; now: number }) {
  const { words, isWhole, isCut, toggle } = useTwoLines(`${name}${text}`)
  return html`
    <div class="row gap6 small logline">
      <span class=${`grow anywhere ${isWhole ? '' : 'lines2'}`} ref=${words}>${name}${text}</span>
      <span class="col tiny" style="flex:none;align-items:flex-end">
        <span class="muted" style="white-space:nowrap" title=${inFull(at)}>${ago(at, now)}</span>
        ${isCut && html`<button class="link" aria-expanded=${isWhole} onClick=${toggle}>${isWhole ? '收起' : '展开'}</button>`}
      </span>
    </div>`
}
