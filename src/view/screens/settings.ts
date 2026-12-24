/**
 * 设置和成员: this person's computers and login, and beside them what administrators look after (settings-team.ts).
 * A member has nothing to look after, so the login and what is stored by itself stand beside the computers: both
 * columns are used either way. Every block is read by itself, and says by itself that it is being read or could not be.
 */
import type { Computer, Rules } from '../../protocol'
import type { App } from '../acts'
import { html, useLayoutEffect } from '../lib/preact-htm.mjs'
import { offersFor } from '../logic/offers'
import { storedWords } from '../logic/settings'
import { takenBy } from '../logic/states'
import { menuOn } from '../menus/asking'
import { CodeToPass } from '../parts/code'
import { NotDone } from '../parts/not-done'
import { OfferButton } from '../parts/offer-button'
import { Reading } from '../parts/reading'
import { NotConnected } from './mine'
import { Opening } from './settings-opening'
import { MEMBERS_AT, TeamSettings } from './settings-team'

export function Settings({ app }: { app: App }) {
  const { state, acts } = app
  const isAdmin = Boolean(state.status.value?.me?.isAdmin)
  const { wanted, members } = state.settings
  // Opened for the members: they are in sight, also once they have been read and take up their room.
  useLayoutEffect(() => {
    if (wanted === 'members') document.getElementById(MEMBERS_AT)?.scrollIntoView({ block: 'start' })
  }, [wanted, members.value === null])
  const login = html`<div class="sec">我的登录</div><${Login} app=${app} />`
  return html`
    <div class="row gap6"><button class="btn sm ghost" onClick=${acts.closeSettings}>← 返回</button><span class="strong">${isAdmin ? '设置和成员' : '设置'}</span></div>
    <div class="cols">
      <div>
        <div class="sec">我的电脑</div>
        <${Reading} read=${state.computers} what="你的电脑" retry=${acts.settings.readComputers}>${(all: Computer[]) => html`<${Computers} app=${app} all=${all} />`}<//>
        <${OtherComputer} app=${app} />
        <div class="sec">打开会话</div>
        <${Opening} app=${app} />
        ${isAdmin && login}
      </div>
      <div>
        ${isAdmin ? html`<${TeamSettings} app=${app} />` : html`
          ${login}
          <div class="sec">自动存到服务器</div>
          <${Reading} read=${state.settings.rules} what="自动存到服务器的范围" retry=${acts.settings.readRules}>${(rules: Rules) => html`<${Stored} rules=${rules} />`}<//>`}
      </div>
    </div>`
}

function Computers({ app, all }: { app: App; all: Computer[] }) {
  return html`
    ${all.map((computer, at) => html`<${ComputerRow} key=${computer.place} app=${app} computer=${computer} isFirst=${at === 0} />`)}
    <div class="tiny muted mt4 inset">会话在哪台电脑上，就要连接哪台。断开一台电脑后，那里共享的会话不再更新，同事也发不进话；它的系统账号可以给别的同事连接。</div>`
}

function ComputerRow({ app: { state, acts }, computer, isFirst }: { app: App; computer: Computer; isFirst: boolean }) {
  const { place, name, online, usedBy } = computer
  const status = state.status.value!
  const isHere = place === 'local'
  const { connect, disconnect, update } = offersFor(computer, { state, acts })
  const notConnected = state.jobs.find((job) => job.state === 'failed' && job.work.kind === 'connect' && job.about === place)
  const toDisconnect = disconnect && html`<${OfferButton} offer=${disconnect} />`
  return html`
    <div class=${`item plain ${isFirst ? 'first' : ''}`} ...${menuOn({ kind: 'computer', place }, state.menu)}>
      <div class="col grow">
        <div class="row gap6">
          <span class="grow anywhere">${name}</span>
          <span class="tiny" style=${`flex:none;color:var(${online ? '--p-ok' : '--p-mfg'})`}>${online ? '已连接' : '未连接'}</span>
          ${connect && html`<${OfferButton} offer=${connect} look="pri" />`}
          ${online && toDisconnect}
        </div>
        ${!online && toDisconnect && html`<div class="row gap6 mt4"><span class="tiny muted grow">以前连接过，不再用的话就断开</span>${toDisconnect}</div>`}
        ${isHere && !online && html`<div class="tiny muted">${!status.connects ? '加入时选了先不连。连接以后，才看得到你自己的会话，才能共享它们，或者把同事的会话复制过来接着做。' : status.problem ? '没有连上，原因在上面。' : '正在连接团队服务器。'}</div>`}
        ${usedBy && html`<div class="tiny warnfg">${takenBy(usedBy)}。</div>`}
        ${update && html`
          <div class="row gap6 mt4">
            <span class="tiny warnfg grow">这台电脑上的程序是旧版</span>
            <${OfferButton} offer=${update} />
          </div>`}
        ${notConnected && html`<${NotConnected} job=${notConnected} onRead=${() => acts.dismissJob(notConnected.id)} />`}
        <${NotDone} what="没有断开" failure=${state.settings.failed[`disconnect ${place}`]} />
      </div>
    </div>`
}

/** A code to sign in with on another computer of one's own, where Orca runs too. */
function OtherComputer({ app: { state, acts } }: { app: App }) {
  const { doing, failed, codes } = state.settings
  const isMaking = doing.includes('code self')
  return html`
    <div class="card mt8">
      <div class="small">另一台电脑也装了 Orca 的话：在那边装上这个插件，用这里生成的登录码登录。</div>
      <div class="mt8"><button class="btn sm" disabled=${isMaking} onClick=${() => acts.settings.invite('self')}>${isMaking ? '正在生成…' : '生成登录码'}</button></div>
      <${NotDone} what="没有生成" failure=${failed['code self']} />
      ${codes.self && html`<${CodeToPass} code=${codes.self} onCopied=${(done: boolean) => acts.settings.copied('self', done)} />`}
    </div>`
}

function Login({ app: { state, acts } }: { app: App }) {
  const status = state.status.value!
  const { name, isAdmin } = status.me!
  const { isLeaving, doing, failed } = state.settings
  const isGoing = doing.includes('leave')
  return html`
    <div class="card">
      <div class="kv">
        <span>名字</span><span class="anywhere">${name}${isAdmin ? '（管理员）' : ''}</span>
        <span>服务器</span><span class="anywhere">${status.server}</span>
        <span>状态</span><span style=${`color:var(${status.online ? '--p-ok' : '--p-warn'})`}>${status.online ? '在线' : '连不上，正在重试'}</span>
      </div>
      ${!isLeaving ? html`<div class="mt8"><button class="btn sm" onClick=${() => acts.settings.setLeaving(true)}>退出团队…</button></div>` : html`
        <div class="note warn mt8" role="group" aria-label="退出团队">
          <b>在这台电脑上退出团队？</b>
          <div>再进来要向管理员要“重新登录码”。${isAdmin && '你是管理员，先确认还有别的管理员。'}</div>
          <div>上面连接过的其他电脑会继续上传，要停就先点“断开”。</div>
          <${NotDone} what="没有退出" failure=${failed.leave} />
          <div class="row gap6 mt8">
            <button class="btn sm pri danger" disabled=${isGoing} onClick=${() => acts.settings.leave()}>${isGoing ? '正在退出…' : '退出'}</button>
            <button class="btn sm ghost" onClick=${() => acts.settings.setLeaving(false)}>取消</button>
          </div>
        </div>`}
    </div>`
}

/** What a member reads about what is stored by itself: only administrators change it. */
function Stored({ rules }: { rules: Rules }) {
  const { lead, text, limit } = storedWords(rules)
  return html`
    <div class="card small">
      <b>${lead}</b><span class="anywhere">${text}</span>
      ${limit && html`<div class="mt4">${limit}</div>`}
      <div class="tiny muted mt4">邀请同事、改自动存到服务器的范围，要找管理员。</div>
    </div>`
}
