/** In 我的: how it stands with those of this person's computers whose sessions are not there. */
import type { Computer, Job } from '../../protocol'
import type { App } from '../acts'
import { connectingOf, folderWords, Steps } from '../computers/connecting'
import { html } from '../lib/preact-htm.mjs'
import { doingWords, goingOn } from '../logic/jobs'
import { hasOwnOrca, isHere, isThere } from '../logic/own-computers'
import { offersFor } from '../logic/offers'
import { takenBy } from '../logic/states'
import { Chat } from '../parts/icons'
import { byItself } from '../parts/reading'
import { Nothing } from '../ui/states'

/** In a sentence. */
export const called = (computer: Computer): string => (isHere(computer) ? '这台电脑' : `「${computer.name}」`)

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

/** This computer, where it is the only one or none of the others says anything: why its sessions are not listed, and the way to connect it. */
export function Unconnected({ app, computer }: { app: App; computer: Computer }) {
  const { state, acts } = app
  const { place, name } = computer
  const status = state.status.value!
  if (!status.connects) {
    const going = goingOn(state.jobs, 'connect', place)
    const connect = html`<button class="btn pri sm" disabled=${Boolean(going)} onClick=${() => acts.begin({ kind: 'connect', title: name, place })}>${going ? doingWords(going) : '连接这台电脑'}</button>`
    return html`<${Nothing} icon=${html`<${Chat} />`} title="这台电脑还没连接" act=${connect}>连接以后，才看得到你自己的会话，才能共享它们，或者接管同事的会话。<//><${Connecting} app=${app} computer=${computer} />`
  }
  const toOthers = html`<button class="btn sm" onClick=${() => acts.showTab('team')}>看团队的会话</button>`
  return status.problem
    ? html`<${Nothing} icon=${html`<${Chat} />`} title="看不到这台电脑上的会话" act=${toOthers}>原因在上面，弄好以后重新打开 Orca。团队里其他人的会话照常能看。<//>`
    : html`<${Nothing} icon=${html`<${Chat} />`} title="这台电脑正在连接团队服务器" act=${toOthers}>连上以后，这里会列出你的会话。过了一分钟还没有，就重新打开 Orca。<//>`
}

/** A line for one whose sessions are not there, or not as they are now. The list of the others stands meanwhile. */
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
  const { value, reading, failure } = byItself(state.mine[place] ?? { value: null, reading: true, failure: null })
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
