/** 还能用的邀请, for administrators: who made each, for how long it still lets people in, who came in by it, and the end of it. */
import type { Invitation } from '../../protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { ago, inFull } from '../logic/time'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import { Held } from '../ui/form'
import { cameIn, stillFor } from './words'

export const Invitations = ({ app }: { app: App }) => html`
  <${Reading} read=${app.state.settings.invitations} what="还能用的邀请" retry=${app.acts.settings.readInvitations}>${(all: Invitation[]) => all.length > 0 && html`
    <div role="group" aria-label="还能用的邀请">
      <div class="small muted">还能用的邀请</div>
      <div class="settings-box mt4">${all.map((one) => html`<${InvitationRow} key=${one.id} app=${app} invitation=${one} />`)}</div>
    </div>`}<//>`

function InvitationRow({ app: { state, acts }, invitation: { id, by, at, until, joined } }: { app: App; invitation: Invitation }) {
  const { doing, failed } = state.settings
  const isEnding = doing.includes(`call off ${id}`)
  const whose = by.id === state.status.value!.me!.id ? '你' : `${by.name} `
  return html`
    <${Held} label=${`${whose}发的邀请码`} about=${html`<div class="anywhere">${cameIn(joined)}</div><${NotDone} what="没有作废" failure=${failed[`call off ${id}`]} />`}
      change=${html`<button class="btn sm" disabled=${isEnding} title="拿着它的人进不来了；已经进来的不受影响" onClick=${() => void acts.settings.callOff(id)}>${isEnding ? '正在作废…' : '作废'}</button>`}>
      ${whose}<span title=${inFull(at)}>${ago(at, state.now)}</span>发的，${stillFor(until, state.now)}
    <//>`
}
