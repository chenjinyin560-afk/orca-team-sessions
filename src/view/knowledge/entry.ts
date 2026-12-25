/** One entry, beside the lists: what it says, the press that gives it to a session, where it is from, and every change of it. */
import type { EntryChange, EntryDetail, KnowledgePage } from '../../knowledge/protocol'
import { MenuButton, type MenuItem } from '../feishu/project/parts'
import { html, useState } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { Avatar } from '../parts/avatar'
import { NotDone } from '../parts/not-done'
import { NotRead, Reading } from '../parts/reading'
import { BesideHead } from '../shell/beside'
import { Difference, Editing } from './cards'
import { isAdmin, LastDone, Places, Rule, type Given } from './parts'
import { nameOfRepository } from './words'

export function EntryBeside({ app, own, id }: Given & { id: number }) {
  const { state, acts } = own
  const known = state.entry.id === id ? state.entry : null
  // What the list knows of it is there at once.
  const entry = known?.value ?? state.page.value?.entries.find((one) => one.id === id)
  if (!entry) {
    return html`<${BesideHead} app=${app} title=${`第 ${id} 条`} /><div class="body">${known?.failure ? html`<${NotRead} what="这一条" failure=${known.failure} reading=${known.reading} retry=${() => acts.readEntry(id)} />` : html`<div class="muted small mt8" role="status">正在读取……</div>`}</div>`
  }
  const items = (): MenuItem[] => [{ label: '改', act: () => acts.beginEdit(`entry ${id}`, entry) }, { label: '撤下', danger: true, act: () => void acts.withdraw(entry) }]
  const sub = html`<span class="title">${nameOfRepository(entry.repository)}${entry.kind && ` · ${entry.kind}`} · ${entry.state === 'no' ? '已经撤下' : `${entry.by.name} 发布的`} · #${id}</span>`
  return html`
    <${BesideHead} app=${app} title=${entry.when} sub=${sub} more=${entry.state === 'on' && isAdmin(app) && html`<${MenuButton} label="更多" items=${items} />`} />
    <div class="body">
      <${LastDone} app=${app} own=${own} />
      <${Reading} read=${state.page} what="知识" retry=${acts.readPage}>${(page: KnowledgePage) => html`<${Whole} app=${app} own=${own} page=${page} entry=${entry as EntryDetail} />`}<//>
    </div>`
}

/** `entry` has what only this page reads (`why`, `history`) a moment after the rest. */
function Whole({ app, own, page, entry }: Given & { page: KnowledgePage; entry: EntryDetail }) {
  const { state, acts } = own
  const { id, places, history, why } = entry
  const name = `entry ${id}`
  const change = page.proposals.find((one) => one.entries.includes(id))
  return html`
    ${state.editing?.key === name ? html`<${Editing} own=${own} page=${page} name=${name} save="发布" hasMore />` : html`<${Rule} entry=${entry} /><${NotDone} what="没有做成" failure=${state.failed[name]} />`}
    ${entry.state === 'on' && html`<div class="mt12"><button class="btn pri" onClick=${() => acts.use(entry)}>用到会话里</button></div>`}
    ${change && html`<div class="sec">昨晚整理要改它</div><${Difference} app=${app} own=${own} page=${page} one=${change} />
      ${isAdmin(app) && html`<button class="link small mt4" onClick=${() => acts.showPage('todo')}>去和整理出来的一起发布</button>`}`}
    <div class="sec">从哪里来</div>
    ${why && html`<div class="small inset anywhere">${why}</div>`}
    <div class="inset"><${Places} places=${places} onOpen=${acts.openSession} most=${5} /></div>
    ${places.length > 0 && places.every(({ sessionId }) => sessionId === null) && html`<div class="small muted inset">出自的会话已经不在了，或者不再共享。</div>`}
    ${history && html`<div class="sec">改过什么</div>${history.map((one, nth) => html`<${Changed} key=${one.id} one=${one} now=${app.state.now} isNow=${nth === 0 && entry.state === 'on'} />`)}`}`
}

/** One change of it. What it said then is there on a press. */
function Changed({ one, now, isNow }: { one: EntryChange; now: number; isNow: boolean }) {
  const [isOpen, setOpen] = useState(false)
  const { name, userId, at, words } = one
  return html`
    <div class="item plain">
      <${Avatar} id=${userId} name=${name} size=${20} />
      <div class="col grow"><div class="small anywhere">${name} ${words}</div><div class="tiny muted">${atTime(at, now)} · 第 ${one.version} 版</div>${isOpen && html`<${Rule} entry=${one} />`}</div>
      ${isNow ? html`<span class="knowledge-tag ok">在用</span>` : html`<button class="link tiny noshrink" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : '那时写的'}</button>`}
    </div>`
}
