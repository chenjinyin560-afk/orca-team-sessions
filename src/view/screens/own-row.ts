/**
 * One session of this person's own in 我的, of whichever agent. A press unfolds what is known of it, and another one folds
 * it again, as in Orca's Session History; its title and its button do something at once.
 */
import type { AboutSession } from '../../protocol'
import type { App } from '../acts'
import { html, useLayoutEffect } from '../lib/preact-htm.mjs'
import { inWorkspace } from '../logic/groups'
import { offersOf, sharing, showing, whereElse } from '../logic/offers'
import { computerOf, isHere, lookedAt } from '../logic/own-computers'
import { isShared, type Rec } from '../logic/records'
import { passedOnWords, sharedWith, twinWords } from '../logic/shared-with'
import { isOpen, isRunning, shortModel } from '../logic/states'
import { waitsHint, waitsWords } from '../logic/waiting'
import { whyNotOpened } from '../logic/what-is-listed'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { AgentMark } from '../parts/agent-marks'
import { InChatNote } from '../parts/in-chat'
import { Facts, NowOrLast, saidBy } from '../parts/marks'
import { NotDone } from '../parts/not-done'
import { OfferButton } from '../parts/offer-button'
import { Reading } from '../parts/reading'
import { pressed } from '../parts/rows'
import { unread } from '../store'

export function OwnRow({ app, rec }: { app: App; rec: Rec }) {
  const { state, acts } = app
  const { key, id, agent, title } = rec
  const isUnfolded = state.own.unfolded.includes(key)
  const isCurrent = state.open === key
  const inOrca = showing(app, rec)
  const not = inOrca && whyNotOpened(rec)
  const show = not ? null : inOrca
  const open = rec.canOpen ? () => acts.openSession(key) : show?.act
  const toggle = () => acts.toggleAbout(key)
  const menu = menuOn({ kind: 'session', key, where: 'mine' }, state.menu)
  const computer = lookedAt(state).length > 1 ? computerOf(state, rec) : undefined
  const facts = html`
    ${computer && !isHere(computer) && html`<span class="where" title=${`它在你的另一台电脑「${computer.name}」上`}>${computer.name}</span>`}
    ${isShared(rec) && html`<span style="color:var(--p-ok)">${sharedWith(rec)}</span>`}
    ${not && html`<span title=${not.why}>${not.words}</span>`}`
  return html`
    <div class=${`item ${isUnfolded ? 'unfolded' : ''} ${isCurrent ? 'cur' : ''}`} data-key=${key} aria-expanded=${isUnfolded} ...${pressed(toggle, open ?? toggle)} ...${menu}>
      <span class="tool big" title=${agent.name}><${AgentMark} agent=${agent} /></span>
      <div class="col grow">
        <div class="row gap6">
          ${open
            ? html`<button class="link t cut grow" tabindex="-1" aria-current=${isCurrent ? 'true' : undefined} title=${rec.canOpen ? title : `${title}（在 Orca 里打开）`} onClick=${open}>${title}</button>`
            : html`<span class="t cut grow" title=${title}>${title}</span>`}
          ${isRunning(rec.state) && html`<span class="spin" role="img" aria-label="正在运行" title="正在运行"></span>`}
          ${rec.state === 'waiting' && html`<span class="chip warn" title=${waitsHint(rec)}>${waitsWords(rec)}</span>`}
          ${show && (!id || isOpen(rec.state) || show.going) && html`<${OfferButton} offer=${show} />`}
          ${rec.own && html`<${OfferButton} offer=${sharing(app, rec)} />`}
        </div>
        ${!isUnfolded && html`<${NowOrLast} rec=${rec} />`}
        <${Facts} rec=${rec} now=${state.now} who=${false} more=${facts} />
        <${InChatNote} app=${app} rec=${rec} />
        <${NotDone} what="没有打开" failure=${state.notShown[key]} />
      </div>
      <${More} />
    </div>
    ${isUnfolded && html`<div class="about" ...${menu}><${About} app=${app} rec=${rec} /></div>`}`
}

/** Read when the row is unfolded, and again whenever something was said in the session. */
function About({ app, rec }: { app: App; rec: Rec }) {
  const { state, acts } = app
  const not = showing(app, rec) && whyNotOpened(rec)
  const [elsewhere, passedOn] = [whereElse(app, rec), passedOnWords(rec)]
  const offers = offersOf(app, rec)
  // Once this drawing is done: reading changes the store, which draws anew.
  useLayoutEffect(() => { void Promise.resolve().then(() => acts.readAbout(rec.key)) }, [rec.updatedAt])
  return html`
    ${not && html`<div class="small">${not.why}</div>`}
    ${elsewhere && html`<div class="small">${elsewhere}。</div>`}
    ${offers.length > 0 && html`<div class="row gap6 wrap">${offers.map((offer) => html`<${OfferButton} key=${offer.name} offer=${offer} />`)}</div>`}
    <${Reading} read=${state.own.about[rec.key] ?? unread()} what="这个会话的内容" retry=${() => acts.readAbout(rec.key)}>${(about: AboutSession) => html`<${Known} rec=${rec} about=${about} />`}<//>
    ${passedOn && html`<div class="tiny muted mt8">${passedOn}。</div>`}
    ${twinWords(rec) && html`<div class="tiny warnfg mt4">${twinWords(rec)}。</div>`}`
}

function Known({ rec, about: { folder, first, last, model } }: { rec: Rec; about: AboutSession }) {
  const part = (name: string, what: unknown) => html`<div class="lbl">${name}</div><div class="small anywhere">${what}</div>`
  const { workspace } = rec
  if (!folder && !first && last.length === 0 && !model) return html`<div class="small muted mt8">插件读不到这个会话里说了什么。</div>`
  return html`
    ${workspace !== undefined && part('工作区', workspace ? `${inWorkspace(rec)}${workspace.branch ? `，分支 ${workspace.branch}` : ''}` : '不在 Orca 的工作区里')}
    ${folder && part('文件夹', html`<span class="mono">${folder}</span>`)}
    ${first && part('第一句', first)}
    ${last.length > 0 && part('最后几句', last.map(({ who, text }, nth) => {
      const { name, words } = saidBy(rec, { from: who, text })
      return html`<div key=${nth}><span class="muted">${name}：</span>${words}</div>`
    }))}
    ${model && part('模型', shortModel(model))}`
}
