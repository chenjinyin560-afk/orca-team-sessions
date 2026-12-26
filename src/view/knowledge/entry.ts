/** On the right: all of one entry, where it is from, who has used it, and for administrators every writing of it with the way back. */
import type { Entry, EntryChange, EntryDetail, KnowledgePage } from '../../knowledge/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { NotDone } from '../parts/not-done'
import { MenuButton, type MenuItem } from '../parts/pop'
import { Reading } from '../parts/reading'
import { BesideHead } from '../shell/beside'
import { unread } from '../store'
import { Hint, Tag } from '../ui/states'
import { isDoing } from './acts'
import { Editing, isAdmin, LastDone, Lines, Sessions, VersionLine, type Given } from './parts'
import { changeWords, groupOf } from './words'

export function EntryBeside({ app, own, id }: Given & { id: number }) {
  const { state, acts } = own
  const page = state.page.value
  const read = state.entry.id === id ? state.entry : unread<EntryDetail>()
  const entry: Entry | undefined = read.value ?? page?.entries.find((one) => one.id === id)
  if (!entry) return html`<${BesideHead} app=${app} title="知识" /><div class="body"><${Reading} read=${read} what="这一条" retry=${() => acts.readEntry(id)}>${() => null}<//></div>`
  const isOn = entry.state === 'on'
  const items = (): MenuItem[] => [{ label: '改字', act: () => acts.beginEdit(`entry ${id}`) }, { label: '撤下', danger: true, act: () => void acts.withdraw(entry) }]
  const about = [page && groupOf(page, id), read.value && `第 ${read.value.history.length} 版`].filter(Boolean).join(' · ')
  return html`
    <${BesideHead} app=${app} title=${entry.when} sub=${html`${!isOn && html`<${Tag}>已撤下<//> `}${about}`}
      actions=${html`<button class="btn sm pri" disabled=${!isOn} onClick=${() => acts.use(entry)}>用到会话里</button>${isOn && isAdmin(app) && html`<${MenuButton} label="更多" items=${items} />`}`} />
    <div class="body"><div class="knowledge-page">
      <${LastDone} app=${app} own=${own} half="all" />
      ${page && html`<${Waits} app=${app} own=${own} page=${page} id=${id} />`}
      ${state.editing?.key === `entry ${id}` ? html`<${Editing} own=${own} name=${`entry ${id}`} />` : html`<${Lines} texts=${entry} /><${NotDone} what="没有做成" failure=${state.failed[`entry ${id}`]} />`}
      <${Reading} read=${read} what="它的来历" retry=${() => acts.readEntry(id)}>${(detail: EntryDetail) => html`<${More} app=${app} own=${own} entry=${detail} />`}<//>
    </div></div>`
}

/** The agents would have it otherwise, and nobody has decided yet. */
function Waits({ app, own: { acts }, page, id }: Given & { page: KnowledgePage; id: number }) {
  if (!isAdmin(app) || !page.proposals.some(({ entries }) => entries.includes(id))) return null
  return html`<${Hint} act=${html`<button class="btn sm" onClick=${() => acts.showPage('todo')}>看差别</button>`}>整理的时候想改它，等你发布。<//>`
}

function More({ app, own, entry }: Given & { entry: EntryDetail }) {
  const { acts } = own
  const { places, usedBy, history } = entry
  const from = [...new Map(places.filter(({ sessionId }) => sessionId !== null).map((place) => [place.sessionId, place])).values()]
  return html`
    <section><h3>从哪个会话整理出来的</h3>${from.length > 0 ? html`<${Sessions} sessions=${from} onOpen=${acts.openSession} />` : html`<div class="small muted">那个会话已经不在了，或者不再共享。</div>`}</section>
    <section><h3>用过它的会话${usedBy.length > 0 ? ` ${usedBy.length}` : ''}</h3>${usedBy.length > 0 ? html`<${Sessions} sessions=${usedBy} onOpen=${acts.openSession} />` : html`<div class="small muted">还没有会话用过它。</div>`}</section>
    ${isAdmin(app) && html`<section><h3>每一版改了什么</h3><ol class="knowledge-versions">${history.map((one, nth) => html`<${Written} key=${one.id} app=${app} own=${own} entry=${entry} one=${one} before=${history[nth + 1]} nth=${history.length - nth} isNow=${nth === 0} />`)}</ol></section>`}`
}

/** One writing of it. What it said then is there on a press: nobody goes back to what they have not read. */
function Written({ app, own: { state, acts }, entry, one, before, nth, isNow }: Given & { entry: Entry; one: EntryChange; before?: EntryChange; nth: number; isNow: boolean }) {
  const [isOpen, setOpen] = useState(false)
  const isOn = one.state === 'on'
  const end = isNow ? html`<span class="tiny muted">${isOn ? '现在用的' : '现在这样'}</span>` : isOn && html`<button class="btn sm ghost" disabled=${isDoing(state, `entry ${entry.id}`)} onClick=${() => acts.entryBack(entry, one.id)}>退回这一版</button>`
  const words = isOn && !isNow ? html`<button class="link" aria-expanded=${isOpen} title="看那时写的" onClick=${() => setOpen(!isOpen)}>${changeWords(one, before)}</button>` : changeWords(one, before)
  return html`<${VersionLine} nth=${`第 ${nth} 版`} words=${words} about=${`${atTime(one.at, app.state.now)} · ${one.name}`} end=${end}>${isOpen && html`<${Lines} texts=${one} />`}<//>`
}
