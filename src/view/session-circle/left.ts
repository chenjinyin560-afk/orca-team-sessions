/** What a colleague who left was at, for whoever got it: each session is gone on with, or nothing is to be done about it, until none is left. */
import type { LeftSession } from '../../session-circle/protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { ago } from '../logic/time'
import { AgentMark } from '../parts/agent-marks'
import { Avatar } from '../parts/avatar'
import { Empty } from '../parts/reading'
import { pressed } from '../parts/rows'
import { BesideHead } from '../shell/beside'

const WHY: Record<NonNullable<LeftSession['why']>, string> = {
  waiting: '停在等他批准', running: '走的时候还在运行', asked: 'AI 问了一句，没人回', unanswered: '他说了一句，AI 还没答', promised: '话没说完，后面还有事'
}

export function LeftBehind({ app, id }: { app: App; id: string }) {
  const { state: { circle, now }, acts } = app
  const all = circle.left.filter(({ owner }) => owner.id === id)
  const name = all[0]?.owner.name ?? circle.leftNames[id] ?? ''
  const [open, over] = [all.filter(({ why }) => why), all.filter(({ why }) => !why)]
  if (all.length === 0) return html`<${BesideHead} app=${app} title=${`${name}留下的会话`} /><div class="body"><${Empty} title="都看过了">${name}留下的会话，每个都说过了：接着做的在“我的”里。<//></div>`
  return html`
    <${BesideHead} app=${app} title=${`${name} 留下的会话`} mark=${html`<${Avatar} id=${id} name=${name} size=${26} />`} sub=${`还有 ${all.length} 个没看`} />
    <div class="body">
      ${open.length > 0 && html`<div class="sec">没做完的<span class="n">${open.length}</span></div>${open.map((one) => html`<${Line} key=${one.id} app=${app} one=${one} now=${now} />`)}`}
      ${over.length > 0 && html`
        <div class="sec row gap6">看起来做完了的<span class="n">${over.length}</span><span class="grow"></span>
          <button class="btn sm ghost" disabled=${over.some((one) => circle.doing.includes(`left ${one.id}`))} onClick=${() => acts.decideLeft(over, 'done')}>这 ${over.length} 个都不用管了</button></div>
        ${over.map((one) => html`<${Line} key=${one.id} app=${app} one=${one} now=${now} />`)}`}
      <div class="tiny muted mt12">“接着做”会复制一份到你的电脑上，用你自己的账号。他没共享过的会话，谁都打不开，不在这里。</div>
    </div>`
}

function Line({ app: { state: { circle }, acts }, one, now }: { app: App; one: LeftSession; now: number }) {
  const { id, title, agent, project, branch, updatedAt, preview, why } = one
  const isBusy = circle.doing.includes(`left ${id}`)
  return html`
    <div class="item" data-key=${id} ...${pressed(() => acts.openSession(id))}>
      <span class="tool big"><${AgentMark} agent=${agent} /></span>
      <div class="col grow">
        <div class="tiny muted cut">${[project, branch, ago(updatedAt, now)].filter(Boolean).join(' · ')}</div>
        <div class="t cut">${title}</div>
        ${why && html`<div class="tiny warnfg">${WHY[why]}</div>`}
        ${preview && html`<div class="small muted lines2">${preview.text}</div>`}
        <div class="row gap6 mt4 wrap">
          <button class=${`btn sm ${why ? 'pri' : ''}`} disabled=${isBusy} onClick=${() => acts.goOnLeft(one)}>${isBusy ? '正在接…' : '接着做'}</button>
          <button class="btn sm" disabled=${isBusy} onClick=${() => acts.decideLeft([one], 'done')}>不用管了</button>
        </div>
      </div>
    </div>`
}
