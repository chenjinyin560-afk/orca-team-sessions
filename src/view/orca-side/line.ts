/**
 * The team's sessions on the left of Orca as well. Above their list it is offered until this person has it or said no, and what is
 * wrong with it stands there; that all is well does not. Whether it is so, and changing that, is in the settings.
 */
import type { App } from '../acts'
import { html, useEffect } from '../lib/preact-htm.mjs'
import { Cross } from '../parts/icons'
import { NotDone } from '../parts/not-done'
import { OnOff } from '../ui/form'

const ABOUT = '同事的会话，点开就是 Orca 的聊天'
const COMING = '正在放到 Orca 左边，第一次最多等半分钟…'

/** What is wrong, and to try again what this person wanted: that they stand there, or that nothing does. */
function Trouble({ app: { state: { left: { value, going } }, acts } }: { app: App }) {
  return html`<div class="row gap6"><span class="grow small" role="alert">${value!.why}</span>
    <button class="btn sm" disabled=${going !== null} onClick=${value!.isLeftover ? acts.takeOffLeft : acts.showOnLeft}>${going ? '正在试…' : '再试一次'}</button></div>`
}

export function LeftInList({ app }: { app: App }) {
  const { state: { left: { value, going, failure } }, acts } = app
  useEffect(() => { void acts.readLeft() }, [])
  if (!value || value.state === 'on' || value.isDeclined || value.isRead) return null
  const { state, why } = value
  /** To close the offer is to say no to it; to close what is wrong only puts these words away. */
  const cross = state === 'off' ? { name: '不用了', act: acts.takeOffLeft } : why ? { name: '收起', act: acts.closeLeftWhy } : null
  return html`
    <div class="mt8 mb8" role="group" aria-label="在 Orca 左边显示">
      <div class="row gap6">
        ${state === 'off' && html`<span class="grow small muted cut" title=${ABOUT}>${ABOUT}</span>
          <button class="btn sm" disabled=${going !== null} onClick=${acts.showOnLeft}>${going === 'show' ? '正在放过去…' : '在 Orca 左边显示'}</button>`}
        ${state === 'coming' && html`<span class="grow small muted">${why ?? COMING}</span>`}
        ${state === 'trouble' && html`<div class="grow"><${Trouble} app=${app} /></div>`}
        ${cross && html`<button class="icon" title=${cross.name} aria-label=${cross.name} disabled=${going !== null} onClick=${cross.act}><${Cross} /></button>`}
      </div>
      ${state === 'off' && failure && html`<${NotDone} what=${failure.what} failure=${failure.why} />`}
    </div>`
}

export function LeftInSettings({ app }: { app: App }) {
  const { state: { left: { value, going, failure } }, acts } = app
  useEffect(() => { void acts.readLeft() }, [])
  if (!value) return null
  const about = value.state === 'coming' ? value.why ?? COMING : '他们共享给你的，在 Orca 左边一个一行，点开就是 Orca 的聊天。'
  return html`
    <section class="u-section" aria-label="在 Orca 左边显示同事的会话">
      <${OnOff} label="在 Orca 左边显示同事的会话" about=${about} on=${value.state !== 'off' && !value.isLeftover} isBusy=${going !== null} onChange=${(on: boolean) => void (on ? acts.showOnLeft() : acts.takeOffLeft())} />
      ${value.state === 'trouble' ? html`<${Trouble} app=${app} />` : failure && html`<${NotDone} what=${failure.what} failure=${failure.why} />`}
    </section>`
}
