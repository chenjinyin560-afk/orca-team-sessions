/** Over the list of 我的: which of this person's computers are looked at, and how it stands with those whose sessions are not there. */
import type { Computer, Job } from '../../protocol'
import type { App } from '../acts'
import { AddComputer } from '../computers/add'
import { connectingOf, folderWords, Steps } from '../computers/connecting'
import { html } from '../lib/preact-htm.mjs'
import { doingWords, goingOn } from '../logic/jobs'
import { hasOwnOrca, isHere, isThere, lookedAt } from '../logic/own-computers'
import { offersFor } from '../logic/offers'
import { takenBy } from '../logic/states'
import { Empty } from '../parts/reading'

/** In a sentence. */
export const called = (computer: Computer): string => (isHere(computer) ? '这台电脑' : `「${computer.name}」`)

/** All of them, or one; there is nothing to choose where there is only this one. And beside that, how one more comes to be there. */
export function Computers({ app, all }: { app: App; all: Computer[] }) {
  const { state, acts } = app
  const shown = lookedAt(state)
  const chip = (place: string, name: string, isOn: boolean) => html`<button key=${place} class=${`chip big ${isOn ? 'on' : ''}`} aria-pressed=${isOn} onClick=${() => acts.chooseComputer(place)}>${name}</button>`
  return html`
    <div class="row gap6 wrap" style="padding:2px 4px">
      ${all.length > 1 && html`<div class="row gap6 wrap" role="group" aria-label="哪台电脑上的会话">
        ${chip('', '全部', shown.length > 1)}
        ${all.map((one) => chip(one.place, `${one.name}${isThere(one) ? '' : '（未连接）'}`, shown.length === 1 && shown[0].place === one.place))}
      </div>`}
      <${AddComputer} app=${app} at="mine" />
    </div>`
}

/** How connecting it goes, or why that did not work. */
function Connecting({ app: { state, acts }, computer }: { app: App; computer: Computer }) {
  const job = connectingOf(state.jobs, computer.place)
  if (!job) return null
  return job.state === 'failed' ? html`<${NotConnected} job=${job} onRead=${() => acts.dismissJob(job.id)} />` : !isHere(computer) && html`<${Steps} job=${job} />`
}

export function NotConnected({ job, onRead }: { job: Job; onRead: () => void }) {
  return html`
    <div class="note danger mt12" role="alert" style="text-align:left">
      <div>没有连上：${job.failure?.text}</div>
      <button class="link mt4" onClick=${onRead}>知道了</button>
    </div>`
}

/** Where only this one is looked at: why its sessions are not listed, and the way to connect it where there is one. */
export function Unconnected({ app, computer }: { app: App; computer: Computer }) {
  const { state, acts } = app
  const { place, name, usedBy, needsFolder } = computer
  const status = state.status.value!
  const going = goingOn(state.jobs, 'connect', place)
  const connect = html`
    <div class="mt12"><button class="btn pri sm" disabled=${Boolean(going)} onClick=${() => acts.begin({ kind: 'connect', title: name, place })}>${going ? doingWords(going) : isHere(computer) ? '连接这台电脑' : '连接'}</button></div>
    <${Connecting} app=${app} computer=${computer} />`
  if (isHere(computer) && !status.connects) {
    return html`<${Empty} title="这台电脑还没连接">连接以后，才看得到你自己的会话，才能共享它们，或者把同事的会话复制过来接着做。${connect}<//>`
  }
  const toOthers = html`<div class="mt12"><button class="btn sm" onClick=${() => acts.showTab('team')}>看同事的会话</button></div>`
  if (isHere(computer) && status.problem) return html`<${Empty} title="看不到这台电脑上的会话">原因在上面，弄好以后重新打开 Orca。团队里其他人的会话照常能看。${toOthers}<//>`
  if (isHere(computer)) return html`<${Empty} title="这台电脑正在连接团队服务器">连上以后，这里会列出你的会话。过了一分钟还没有，就重新打开 Orca。${toOthers}<//>`
  if (usedBy) return html`<${Empty} title=${`${name} 还没连接`}>${takenBy(usedBy)}。<//>`
  if (hasOwnOrca(computer)) return html`<${Empty} title=${`${name} 关着`}>也可能是那里的 Orca 没开。开着的时候，才看得到那里的会话。共享过的，在“同事的”里只看你自己，一直看得到。<//>`
  if (needsFolder) return html`<${Empty} title=${`${name} 还没连接`}>${folderWords(name)}<//>`
  return html`<${Empty} title=${`${name} 还没连接`}>连接后才能看到那里的会话。会在那台电脑上打开一个终端，连上后自动关掉。${connect}<//>`
}

/** Where several are looked at: a line for each whose sessions are not there, or not as they are now. The list of the others stands meanwhile. */
export function NotThere({ app, computer }: { app: App; computer: Computer }) {
  const { state, acts } = app
  const { place, hostId } = computer
  const line = (words: unknown, more: unknown = null) => html`<div class="tiny muted" role="status" style="padding:0 4px 4px">${words}${more}</div>`
  if (!isThere(computer)) {
    const { connect } = offersFor(computer, app)
    return html`
      ${line(whyNot(app, computer), connect && !computer.usedBy && html` · <button class="link" disabled=${connect.going !== ''} onClick=${connect.act}>${connect.going || (hostId ? '重新连接' : '连接')}</button>`)}
      <${Connecting} app=${app} computer=${computer} />`
  }
  const { value, reading, failure } = state.mine[place] ?? { value: null, reading: true, failure: null }
  const retry = html` · <button class="link" disabled=${reading} onClick=${acts.readMine}>${reading ? '正在读取…' : '重试'}</button>`
  if (failure) return line(value ? `${called(computer)}上的会话没更新到：${failure.text}` : `没读到${called(computer)}上的会话：${failure.text}`, retry)
  return value ? null : line(html`<span class="spin quiet"></span> 正在读${called(computer)}上的会话…`)
}

function whyNot({ state }: App, computer: Computer): string {
  const [name, status] = [called(computer), state.status.value!]
  if (computer.usedBy) return `${name}看不到：${takenBy(computer.usedBy)}。`
  if (isHere(computer)) return !status.connects ? '这台电脑还没连接，它上面的看不到' : status.problem ? '这台电脑上的看不到，原因在上面' : '这台电脑正在连接团队服务器，连上以后会列出来'
  if (hasOwnOrca(computer)) return `${name}关着，或者那里的 Orca 没开，那里的看不到`
  return `${name}${computer.hostId ? '没连上' : '还没连接'}，那里的看不到${computer.needsFolder ? `。${folderWords(computer.name)}` : ''}`
}
