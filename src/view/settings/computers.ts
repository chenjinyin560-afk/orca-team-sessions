/** 我的电脑: each computer of this person's, how it is, and what can be done with it. */
import type { Computer, Job } from '../../protocol'
import type { App } from '../acts'
import { AddComputer } from '../computers/add'
import { connectingOf, folderWords, Steps } from '../computers/connecting'
import { ComputerName } from '../computers/name'
import { html } from '../lib/preact-htm.mjs'
import { offersFor } from '../logic/offers'
import { hasOwnOrca, isHere } from '../logic/own-computers'
import { takenBy } from '../logic/states'
import { ago, inFull } from '../logic/time'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { Laptop, Machine } from '../parts/icons'
import { NotDone } from '../parts/not-done'
import { OfferButton } from '../parts/offer-button'
import { Reading } from '../parts/reading'
import { NotConnected } from '../screens/mine-computers'
import { Held, Section } from '../ui/form'
import { Tag } from '../ui/states'

/** Where the computers begin, for whoever is sent there to connect one. */
export const COMPUTERS_AT = 'settings-computers'

export function MyComputers({ app }: { app: App }) {
  const { state, acts } = app
  return html`
    <div id=${COMPUTERS_AT}>
      <${Section} title="我的电脑" about="会话在哪台电脑上，就要连接哪台。连着的，“我的”里会列出那里的会话。">
        <${Reading} read=${state.computers} what="你的电脑" retry=${acts.settings.readComputers}>${(all: Computer[]) => html`<div class="settings-box">${all.map((computer) => html`<${ComputerRow} key=${computer.place} app=${app} computer=${computer} />`)}</div>`}<//>
        <div><${AddComputer} app=${app} /></div>
      <//>
    </div>`
}

const whatIt = (computer: Computer): string => (isHere(computer) ? '你现在用的这台' : hasOwnOrca(computer) ? '装了 Orca 的电脑' : computer.place.startsWith('wsl:') ? '这台电脑里的 WSL' : '通过 SSH 连的开发机')

function ComputerRow({ app, computer }: { app: App; computer: Computer }) {
  const { state } = app
  const { place, name, online } = computer
  const { connect } = offersFor(computer, app)
  const Icon = isHere(computer) || hasOwnOrca(computer) ? Laptop : Machine
  return html`
    <div class="settings-row" ...${menuOn({ kind: 'computer', place }, state.menu)}>
      <${Held} label=${name} lead=${html`<${Icon} />`} about=${html`<${AboutIt} app=${app} computer=${computer} />`} change=${html`${isHere(computer) && html`<${Tag}>这台<//>`}<span class=${`small settings-there ${online ? 'on' : ''}`}>${online ? '在线' : '不在线'}</span>${connect && html`<${OfferButton} offer=${connect} look="pri" />`}<${More} />`}>
        <${ComputerName} app=${app} computer=${{ ...computer, name: name.replace(/（这台）$/, '') }} />
      <//>
    </div>`
}

/** Under its name: what kind it is, when it was there last, and whatever is in the way. */
function AboutIt({ app, computer }: { app: App; computer: Computer }) {
  const { state, acts } = app
  const { place, name, online, usedBy, seenAt, needsFolder } = computer
  const status = state.status.value!
  const { update } = offersFor(computer, app)
  const connecting: Job | undefined = connectingOf(state.jobs, place)
  return html`
    <div>${whatIt(computer)}${!online && seenAt && html` · 最后在线 <span title=${inFull(seenAt)}>${ago(seenAt, state.now)}</span>`}</div>
    ${!online && needsFolder && html`<div>${folderWords(name)}</div>`}
    ${isHere(computer) && !online && html`<div>${!status.connects ? '加入时选了先不连。连接以后，才看得到你自己的会话，才能共享它们，或者接管同事的会话。' : status.problem ? '没有连上，原因在上面。' : '正在连接团队服务器。'}</div>`}
    ${usedBy && html`<div class="warnfg">${takenBy(usedBy)}。</div>`}
    ${update && html`<div class="row gap6 mt4 wrap"><span class="warnfg">这台电脑上的程序是旧版</span><${OfferButton} offer=${update} /></div>`}
    ${connecting?.state === 'running' && !isHere(computer) && html`<${Steps} job=${connecting} />`}
    ${connecting?.state === 'failed' && html`<${NotConnected} job=${connecting} onRead=${() => acts.dismissJob(connecting.id)} />`}
    <${NotDone} what="没有断开" failure=${state.settings.failed[`disconnect ${place}`]} />`
}
