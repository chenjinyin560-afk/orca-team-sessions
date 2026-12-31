/** What settings are made of: sections, one below the other, with their fields; and the bar at the end that keeps what was changed. */
import { html, useState, type Child } from '../lib/preact-htm.mjs'
import { Chevron } from '../parts/icons'
import { pressed } from '../parts/rows'
import { Toggle } from '../parts/toggle'
import { Saved } from './states'

/** A title. `why`: what there is to know of it, behind a ?: who wants to know presses that, and nobody else has to read past it. `end`: at the right. */
export function Heading({ title, why, end }: { title: string; why?: Child; end?: Child }) {
  const [isOpen, setOpen] = useState(false)
  return html`
    <div class="u-heading"><h3>${title}</h3>${why && html`<button class="icon u-ask" title="这是什么" aria-label=${`${title}：这是什么`} aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>?</button>`}<span class="grow"></span>${end}</div>
    ${isOpen && html`<p class="small muted">${why}</p>`}`
}

/** `about`: one sentence under the title, for all to read; `why`, `end`: as `Heading` has them. */
export const Section = ({ title, about, why, end, children }: { title: string; about?: Child; why?: Child; end?: Child; children?: Child }) => html`
  <section class="u-section" aria-label=${title}><div><${Heading} title=${title} why=${why} end=${end} />${about && html`<p class="small muted">${about}</p>`}</div>${children}</section>`

/** One line that says how something is, and leads to where that is changed. `id`: what it opens beside the lists has that name, as with `Row`; `isOpen`: what is under it, where it opens there. */
export const Leads = ({ id, label, about, now, isWrong = false, isOn = false, isOpen, onPress }: { id?: string; label: string; about?: Child; now?: Child; isWrong?: boolean; isOn?: boolean; isOpen?: boolean; onPress: () => void }) => html`
  <div class=${`item u-row u-two u-leads ${isOn ? 'cur' : ''}`} data-key=${id} aria-expanded=${isOpen} ...${pressed(onPress)}>
    <div class="u-words"><div class="t">${label}</div>${about && html`<div class="u-sub">${about}</div>`}</div>${now && html`<span class=${`u-now ${isWrong ? 'warnfg' : ''}`}>${now}</span>`}<${Chevron} /></div>`

/** Fields one below the other where no section is around them, as in a drawer. */
export const Form = ({ children }: { children?: Child }) => html`<div class="u-form">${children}</div>`

/** `about`: under it, what it is for or what is wrong with it. */
export const Field = ({ label, about, isWrong = false, children }: { label: string; about?: Child; isWrong?: boolean; children?: Child }) => html`
  <div class="u-field"><div class="u-label">${label}</div>${children}${about && html`<div class=${`small ${isWrong ? 'dangerfg' : 'muted'}`} role=${isWrong ? 'alert' : undefined}>${about}</div>`}</div>`

/** Something that is on or off. `why`: it cannot be changed now, and why. */
export function OnOff({ label, about, on, isBusy = false, why, onChange }: { label: string; about?: Child; on: boolean; isBusy?: boolean; why?: string; onChange: (on: boolean) => void }) {
  return html`
    <div class="u-onoff"><div class="grow"><div>${label}</div>${(why ?? about) && html`<div class="small muted">${why ?? about}</div>`}</div>
      <${Toggle} on=${on} label=${label} isBusy=${isBusy} disabled=${why !== undefined} onChange=${onChange} /></div>`
}

type Held = {
  /** What it is, for whoever cannot see the line: it names the switch. */
  label: string
  /** In front: the mark of an agent, a face, a sign. */
  lead?: Child
  /** What holds now, as one sentence: 关于我的缺陷 → 会话「…」，只告诉我. */
  children?: Child
  /** Under it, in grey: how it went lately, or what is wrong with it (`isWrong`). */
  about?: Child
  isWrong?: boolean
  /** Without `onChange` it is only told, as what somebody else has set up. */
  on?: boolean
  isBusy?: boolean
  onChange?: (on: boolean) => void
  /** The way to another one: a button 换, or a `MenuButton`. */
  change?: Child
}
/** Something that goes on by itself once it is set up: what holds now, the way to change it, and the switch that turns it off. */
export function Held({ label, lead, children, about, isWrong = false, on = false, isBusy = false, onChange, change }: Held) {
  return html`
    <div class=${`u-held ${onChange && !on ? 'u-off' : ''}`}>
      ${lead && html`<span class="u-lead">${lead}</span>`}
      <div class="u-words"><div class="anywhere">${children}</div>${about && html`<div class=${`small ${isWrong ? 'dangerfg' : 'muted'}`}>${about}</div>`}</div>
      ${(change || onChange) && html`<div class="u-acts">${change}${onChange && html`<${Toggle} on=${on} label=${label} isBusy=${isBusy} onChange=${onChange} />`}</div>`}
    </div>`
}

/**
 * Stays at the end of what is filled in. Nothing holds before 保存 is pressed. `why`: it cannot be saved yet, and what is
 * missing. `times`: how often it was saved here, for 已保存. Where nothing was changed only that stands there, for a moment.
 */
export function SaveBar({ isChanged, isSaving = false, times = 0, why, onCancel, onSave }: { isChanged: boolean; isSaving?: boolean; times?: number; why?: string; onCancel: () => void; onSave: () => void }) {
  return html`
    <div class=${`u-save ${isChanged || isSaving ? '' : 'u-still'}`}>
      <span class="grow small muted">${isChanged ? why ?? '有改动还没保存' : ''}<${Saved} times=${times} /></span>
      ${(isChanged || isSaving) && html`<button class="btn sm ghost" disabled=${isSaving} onClick=${onCancel}>取消</button><button class="btn sm pri" disabled=${isSaving || why !== undefined} onClick=${onSave}>${isSaving ? '正在保存…' : '保存'}</button>`}
    </div>`
}
