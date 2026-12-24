/**
 * ＋ 添加电脑, and what opens under it: which kind it is, then all that is to be done for it, in one place. For the settings
 * and for the row of computers in 我的: `<${AddComputer} app=${app} at="mine" />` is all that either needs.
 */
import type { Reachable } from '../../own-computers/protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { doingWords, goingOn } from '../logic/jobs'
import { takenBy } from '../logic/states'
import { CodeToPass } from '../parts/code'
import { Choice } from '../parts/dialog'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import { NotConnected } from '../screens/mine-computers'
import { newOnes } from './acts'
import { connectingOf, folderWords, LookThere, Steps } from './connecting'
import type { AddingAt } from './state'

export function AddComputer({ app, at }: { app: App; at: AddingAt }) {
  const { state, acts } = app
  const { adding } = state.computersMore
  const isOpen = adding?.at === at
  return html`
    <button class="btn sm" aria-expanded=${isOpen} onClick=${() => acts.addComputer(at)}>${isOpen ? '收起' : '＋ 添加电脑'}</button>
    ${isOpen && html`
      <div class="card mt8" style="width:100%">
        <div class="small strong">哪一种？</div>
        <div role="radiogroup" aria-label="哪一种电脑">
          <${Choice} on=${adding.kind === 'orca'} title="那台也装了 Orca" about="办公室、家里的另一台电脑" onPick=${() => acts.chooseKind('orca')} />
          <${Choice} on=${adding.kind === 'reached'} title="通过 SSH 连的开发机，或者这台电脑里的 WSL" about="你在这个 Orca 里打开它上面的文件夹" onPick=${() => acts.chooseKind('reached')} />
        </div>
        ${adding.kind === 'orca' && html`<${WithOrca} app=${app} />`}
        ${adding.kind === 'reached' && html`<${Reached} app=${app} />`}
      </div>`}`
}

function WithOrca({ app }: { app: App }) {
  const { state, acts } = app
  const { codes, doing, failed } = state.settings
  const isMaking = doing.includes('code self')
  const there = newOnes(state.computers.value ?? [], state)
  return html`
    <div class="small mt12">在那台电脑上装好这个插件，打开右侧的“团队会话”，把这一串贴进去，点“加入”。</div>
    ${codes.self && html`<${CodeToPass} code=${codes.self} onCopied=${(done: boolean) => acts.settings.copied('self', done)} />`}
    <${NotDone} what="没有生成" failure=${failed['code self']} />
    <div class="mt4"><button class="link" disabled=${isMaking} onClick=${acts.newString}>${isMaking ? '正在生成…' : '重新生成'}</button></div>
    ${there.length === 0 ? html`<div class="row gap6 small muted mt8" role="status"><span class="spin quiet"></span>等那台电脑连上…可以先关掉这里，连上了会出现在电脑列表里。</div>`
      : there.map((one) => html`<div key=${one.place} class="row gap6 mt8 wrap" role="status"><span class="grow small"><b>${one.name}</b> 连上了</span><${LookThere} app=${app} computer=${one} /></div>`)}`
}

function Reached({ app }: { app: App }) {
  const { state: { computersMore: { reachable } }, acts } = app
  return html`
    <div class="mt8">
      <${Reading} read=${reachable} what="Orca 认得的主机" retry=${acts.readReachable}>${(all: Reachable[]) => all.map((one) => html`<${ReachedRow} key=${one.place} app=${app} one=${one} />`)}<//>
      <div class="small muted mt8">${reachable.value?.length === 0 ? '你的 Orca 里还没有 SSH 主机。' : '没有你要的那台？'}在 Orca 左边栏点“添加项目”，主机那里选“添加 SSH 主机”，填好以后打开它上面的一个文件夹。加好了，这里会自己出现。</div>
    </div>`
}

function ReachedRow({ app, one }: { app: App; one: Reachable }) {
  const { state, acts } = app
  const { place, name, online, needsFolder, usedBy } = one
  const job = connectingOf(state.jobs, place)
  const going = goingOn(state.jobs, 'connect', place)
  const isNew = newOnes([one], state).length > 0
  const connect = () => {
    if (job) acts.dismissJob(job.id)
    void acts.begin({ kind: 'connect', title: name, place })
  }
  return html`
    <div class="item plain">
      <div class="col grow">
        <div class="row gap6">
          <span class="grow anywhere">${name}</span>
          ${online ? html`<span class="tiny" style="flex:none;color:var(--p-ok)">已连接</span>` : !needsFolder && html`<button class="btn sm pri" disabled=${Boolean(going)} onClick=${connect}>${going ? doingWords(going) : job ? '再试一次' : '连接'}</button>`}
          ${isNew && html`<${LookThere} app=${app} computer=${one} />`}
        </div>
        ${!online && needsFolder && html`<div class="tiny muted">${folderWords(name)}</div>`}
        ${usedBy && html`<div class="tiny warnfg">${takenBy(usedBy)}。</div>`}
        ${going && html`<${Steps} job=${going} />`}
        ${job?.state === 'failed' && html`<${NotConnected} job=${job} onRead=${() => acts.dismissJob(job.id)} />`}
      </div>
    </div>`
}
