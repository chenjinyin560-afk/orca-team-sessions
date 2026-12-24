/** 我的: this person's own sessions on the computer that is chosen, of every agent that Orca lists there. One that the plugin has read can be shared, or how it is shared can be changed; the others are in mine-listed.ts. */
import type { Computer, Job } from '../../protocol'
import type { App } from '../acts'
import { html, type Child } from '../lib/preact-htm.mjs'
import { groupOwn } from '../logic/groups'
import { doingWords, goingOn } from '../logic/jobs'
import { sharing } from '../logic/offers'
import type { Rec } from '../logic/records'
import { isOnlyListed, isShared } from '../logic/records'
import { isRunning, takenBy } from '../logic/states'
import { BY_BOTS, endsOf, notShared } from '../logic/what-is-listed'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { AgentMark } from '../parts/agent-marks'
import { InChatNote } from '../parts/in-chat'
import { Facts, NowOrLast } from '../parts/marks'
import { OfferButton } from '../parts/offer-button'
import { Empty, Reading } from '../parts/reading'
import type { OwnKeys } from '../store'
import { ListedRow, OnlyClaudes } from './mine-listed'

export function Mine({ app }: { app: App }) {
  const { state, acts } = app
  return html`<${Reading} read=${state.computers} what="你的电脑" retry=${acts.readMine}>${(all: Computer[]) => html`<${OnComputers} app=${app} all=${all} />`}<//>`
}

function OnComputers({ app, all }: { app: App; all: Computer[] }) {
  const { state, acts } = app
  const chosen = all.find(({ place }) => place === state.computer)
  return html`
    ${all.length > 1 && html`
      <div class="row gap6 wrap" role="group" aria-label="哪台电脑上的会话" style="padding:2px 4px">
        ${all.map(({ place, name, online }) => html`
          <button key=${place} class=${`chip big ${place === state.computer ? 'on' : ''}`} aria-pressed=${place === state.computer} onClick=${() => acts.chooseComputer(place)}>${name}${online ? '' : '（未连接）'}</button>`)}
      </div>`}
    ${!chosen ? null : !chosen.online ? html`<${Unconnected} app=${app} computer=${chosen} />` : html`
      <${Reading} read=${state.mine} what="这台电脑上的会话" retry=${acts.readMine}>${(list: OwnKeys) => html`<${OwnSessions} app=${app} list=${list} computer=${chosen} hasOthers=${all.length > 1} />`}<//>`}`
}

/** Why this computer's sessions are not listed, and the way to connect it where there is one. */
function Unconnected({ app: { state, acts }, computer: { place, name, usedBy } }: { app: App; computer: Computer }) {
  const status = state.status.value!
  const going = goingOn(state.jobs, 'connect', place)
  const failed = state.jobs.find((job) => job.state === 'failed' && job.work.kind === 'connect' && job.about === place)
  const connect = html`
    <div class="mt12"><button class="btn pri sm" disabled=${Boolean(going)} onClick=${() => acts.begin({ kind: 'connect', title: name, place })}>${going ? doingWords(going) : place === 'local' ? '连接这台电脑' : '连接'}</button></div>
    ${failed && html`<${NotConnected} job=${failed} onRead=${() => acts.dismissJob(failed.id)} />`}`
  if (place === 'local' && !status.connects) {
    return html`<${Empty} title="这台电脑还没连接">连接以后，才看得到你自己的会话，才能共享它们，或者把同事的会话复制过来接着做。${connect}<//>`
  }
  if (place === 'local' && status.problem) return html`<${Empty} title="看不到这台电脑上的会话">原因在上面。团队里其他人的会话照常能看。<//>`
  if (place === 'local') return html`<${Empty} title="这台电脑正在连接团队服务器">连上以后，这里会列出你的会话。<//>`
  if (usedBy) return html`<${Empty} title=${`${name} 还没连接`}>${takenBy(usedBy)}。<//>`
  return html`<${Empty} title=${`${name} 还没连接`}>连接后才能看到那里的会话。会在那台电脑上打开一个终端，连上后自动关掉。${connect}<//>`
}

export function NotConnected({ job, onRead }: { job: Job; onRead: () => void }) {
  return html`
    <div class="note danger mt12" role="alert" style="text-align:left">
      <div>没有连上：${job.failure?.text}</div>
      <button class="link mt4" onClick=${onRead}>知道了</button>
    </div>`
}

function OwnSessions({ app, list: { keys, read, orca }, computer, hasOthers }: { app: App; list: OwnKeys; computer: Computer; hasOthers: boolean }) {
  const { state, acts } = app
  const onlyClaudes = html`<${OnlyClaudes} orca=${orca} place=${computer.place} retry=${acts.readMine} />`
  const listed = keys.map((key) => state.records[key]).filter(Boolean)
  if (listed.length === 0) {
    const wasLookedFor = orca.kind === 'listed'
    return html`
      <${Empty} title=${`${computer.name}上没有${wasLookedFor ? '' : ' Claude 的'}会话`}>
        ${wasLookedFor ? html`<div>Orca 在这台电脑上也没有找到任何 AI 工具（Claude、Codex 等）的会话。</div>` : onlyClaudes}
        会话在别的电脑上？${hasOthers ? '在上面换一台电脑。' : '到右上角的设置里连接那台电脑。'}
      <//>`
  }
  const { shared, recent, older, byBots } = groupOwn(listed, state.now)
  const rows = (group: Rec[]) => group.map((rec) => (isOnlyListed(rec) ? html`<${ListedRow} key=${rec.key} app=${app} rec=${rec} />` : html`<${OwnRow} key=${rec.key} app=${app} rec=${rec} />`))
  const section = (title: string, group: Rec[]) => group.length > 0 && html`<div class="sec">${title}<span class="n">${group.length}</span></div>${rows(group)}`
  return html`
    ${onlyClaudes}
    ${notShared([...recent, ...older].filter(isOnlyListed)).map((words) => html`<div key=${words} class="tiny muted" style="padding:0 4px 4px">${words}</div>`)}
    ${section('已经共享', shared)}
    ${section('最近 30 天，没共享', recent)}
    ${older.length > 0 && html`<${Folded} title=${`更早的 ${older.length} 个`} isOpen=${state.olderOwn} toggle=${acts.toggleOlderOwn}>${rows(older)}<//>`}
    ${byBots.length > 0 && html`
      <${Folded} title=${`Orca 机器人自动跑的 ${byBots.length} 个`} isOpen=${state.botRuns} toggle=${acts.toggleBotRuns}>
        <div class="tiny muted" style="padding:4px">${BY_BOTS}</div>
        ${rows(byBots)}
      <//>`}
    ${endsOf(read, orca).map((words) => html`<div key=${words} class="tiny muted mt12">${words}</div>`)}`
}

/** Only a line that says what there is, until it is pressed. */
function Folded({ title, isOpen, toggle, children }: { title: string; isOpen: boolean; toggle: () => void; children?: Child }) {
  return html`
    <button class="fold mt12" aria-expanded=${isOpen} onClick=${toggle}>${isOpen ? '▾' : '▸'} ${title}</button>
    ${isOpen && children}`
}

/** One that is on the server opens like any other; one that is not has only its title and what was said last. */
function OwnRow({ app: { state, acts }, rec }: { app: App; rec: Rec }) {
  const shared = isShared(rec) ? (rec.visibility === 'people' ? '指定同事能看' : `全团队能看${rec.role === 'edit' ? '、能发消息' : ''}`) : ''
  const title = rec.id
    ? html`<button class="link t cut grow" style="color:inherit;text-align:left" title=${rec.title} aria-current=${state.open === rec.key ? 'true' : undefined} onClick=${() => acts.openSession(rec.key)}>${rec.title}</button>`
    : html`<span class="t cut grow" title=${`${rec.title}（还没共享，内容只在你的电脑上）`}>${rec.title}</span>`
  return html`
    <div class=${`item plain ${state.open === rec.key ? 'cur' : ''}`} data-key=${rec.key} ...${menuOn({ kind: 'session', key: rec.key, where: 'mine' }, state.menu)}>
      <span class="tool big" title=${rec.agent.name}><${AgentMark} agent=${rec.agent} /></span>
      <div class="col grow">
        <div class="row gap6">
          ${title}
          ${isRunning(rec.state) && html`<span class="spin" role="img" aria-label="正在运行" title="正在运行"></span>`}
          ${rec.state === 'waiting' && html`<span class="chip warn">要你本人批准</span>`}
          <${OfferButton} offer=${sharing({ state, acts }, rec)} />
        </div>
        <${NowOrLast} rec=${rec} />
        <${Facts} rec=${rec} now=${state.now} who=${false} more=${shared && html`<span style="color:var(--p-ok)">${shared}</span>`} />
        <${InChatNote} app=${{ state, acts }} rec=${rec} />
      </div>
      <${More} />
    </div>`
}
