/** The small things that the screens of 知识 are made of. */
import type { Dropped, Entry, Fields, KnowledgePage, Place } from '../../knowledge/protocol'
import type { Failure } from '../../protocol'
import type { App } from '../acts'
import { html, useState, type Child } from '../lib/preact-htm.mjs'
import { AgentMark } from '../parts/agent-marks'
import { Cross } from '../parts/icons'
import { NotDone } from '../parts/not-done'
import type { Own } from '../shell/page'
import type { KnowledgeActs } from './acts'
import type { KnowledgeState } from './state'
import { GOING, isWhole, nameOfRepository, shorten, stateOf, WHYS } from './words'

export type OwnHere = Own<KnowledgeState, KnowledgeActs>
export type Given = { app: App; own: OwnHere }

export const Spin = () => html`<span class="spin quiet" aria-hidden="true"></span>`

/** Administrators decide what the others are given; anybody else proposes. The server sees to that, and here nobody is offered what they cannot do. */
export const isAdmin = ({ state }: App): boolean => Boolean(state.status.value?.me?.isAdmin)

export function StateTag({ entry }: { entry: Pick<Entry, 'state' | 'isCuring' | 'cured' | 'doubt'> }) {
  const at = stateOf(entry)
  return at && html`<span class=${`knowledge-tag ${at.tone}`}>${at.text}</span>`
}

/** 什么时候 → 照这个做 → 怎样算成了. `was`: what it says until now, crossed out where that is something else. `isOut`: all of it is to go. */
export function Rule({ entry, was, isOut = false }: { entry: Pick<Fields, 'when' | 'do' | 'good'>; was?: Pick<Fields, 'when' | 'do' | 'good'>; isOut?: boolean }) {
  const line = (name: string, now: string, before: string | undefined, isMain = false) => html`
    <span>${name}</span>
    <div>${before !== undefined && before !== now && html`<div class="knowledge-was">${before}</div>`}<div class=${isOut ? 'knowledge-was' : isMain ? 'strong' : ''}>${now}</div></div>`
  return html`
    <div class="knowledge-rule">
      ${line('什么时候', entry.when, was?.when)}${line('照这个做', entry.do, was?.do, true)}${line('算成了', entry.good, was?.good)}
    </div>`
}

/** Where it was said, a line each; a press leads there. More than a few are behind another press. */
export function Places({ places, onOpen, most = 2 }: { places: Place[]; onOpen: (sessionId: string) => void; most?: number }) {
  const [isAll, setAll] = useState(false)
  const there = places.filter(({ sessionId }) => sessionId !== null)
  return html`
    ${(isAll ? there : there.slice(0, most)).map(({ sessionId, title, owner, agent, quote }, nth) => html`
      <button key=${`${sessionId} ${nth}`} class="knowledge-place" title=${quote} onClick=${() => onOpen(sessionId!)}>
        ${agent && html`<span class="tool"><${AgentMark} agent=${agent} /></span>`}<span class="cut">${owner} 的「${shorten(title, 14)}」${quote && `：“${quote}”`}</span>
      </button>`)}
    ${!isAll && there.length > most && html`<button class="link tiny" onClick=${() => setAll(true)}>还有 ${there.length - most} 处</button>`}`
}

const NAMES: Record<keyof Fields, string> = { when: '什么时候', do: '照这个做', good: '怎样算成了', repository: '给谁用', kind: '是哪一种' }
const HINTS = { when: '例如：看到这个报错时', do: '一条命令、几步、改哪个文件', good: '例如：同一条命令不再报错' }

/** The three fields, in the place where they are changed. `hasMore`: also for whom and what kind it is. `theirs`: what somebody else has written meanwhile, where one of the two has to be chosen. */
export function FieldsForm({ title, fields, theirs = {}, page, hasMore = false, save, isBusy, failure, onType, onSave, onCancel }: {
  title?: string; fields: Fields; theirs?: Partial<Fields>; page: KnowledgePage; hasMore?: boolean; save: string; isBusy: boolean; failure?: Failure
  onType: (change: Partial<Fields>) => void; onSave: () => void; onCancel: () => void
}) {
  const field = (name: 'when' | 'do' | 'good', label: string) => html`
    <div class="lbl">${label}</div>
    <textarea class="input knowledge-field" rows="1" aria-label=${label} placeholder=${HINTS[name]} value=${fields[name]} onInput=${(event: Event) => onType({ [name]: (event.target as HTMLTextAreaElement).value })}></textarea>`
  const repositories = [...new Set([...(fields.repository ? [fields.repository] : []), ...page.repositories])]
  const clashes = (Object.keys(NAMES) as (keyof Fields)[]).filter((name) => theirs[name] !== undefined)
  const shownAs = (name: keyof Fields, text: string) => (name === 'repository' ? nameOfRepository(text) : text)
  return html`
    <div class="card knowledge-card">
      ${title && html`<b>${title}</b>`}
      ${field('when', NAMES.when)}${field('do', NAMES.do)}${field('good', NAMES.good)}
      ${hasMore && html`
        <div class="row gap6 mt8 wrap">
          <span class="small muted">给谁用</span>
          <${Select} label="给哪个仓库用" value=${fields.repository} options=${[...repositories.map((id) => ({ id, name: nameOfRepository(id) })), { id: '', name: '全团队' }]} pick=${(repository: string) => onType({ repository })} />
          ${page.kinds.length > 1 && html`<span class="small muted">是哪一种</span><${Select} label="是哪一种" value=${fields.kind} options=${page.kinds.map((id) => ({ id, name: id }))} pick=${(kind: string) => onType({ kind })} />`}
        </div>`}
      ${clashes.length === 0 ? html`<${NotDone} what="没有做成" failure=${failure} />` : clashes.map((name) => html`
        <div key=${name} class="note warn mt8" role="alert">
          <div class="anywhere">你写的这会儿，别人把“${NAMES[name]}”改成了：<b>${shownAs(name, theirs[name]!)}</b></div>
          <div class="mt4 anywhere">你写的是：${shownAs(name, fields[name])}</div>
          <div class="row gap6 mt4"><button class="btn sm" onClick=${() => onType({ [name]: theirs[name] })}>用他的</button><button class="btn sm" onClick=${() => onType({ [name]: fields[name] })}>用我的</button><span class="tiny muted">也可以在上面改成两样都有的</span></div>
        </div>`)}
      <div class="row gap6 mt8">
        <button class="btn sm pri" disabled=${isBusy || !isWhole(fields) || clashes.length > 0} onClick=${onSave}>${isBusy ? GOING[save] : save}</button>
        <button class="btn sm ghost" disabled=${isBusy} onClick=${onCancel}>取消</button>
        ${!isWhole(fields) ? html`<span class="tiny muted">三格都要写</span>` : clashes.length > 0 && html`<span class="tiny muted">先挑好上面的</span>`}
      </div>
    </div>`
}

export function Select({ label, value, options, disabled = false, pick }: { label: string; value: string; options: { id: string; name: string }[]; disabled?: boolean; pick: (id: string) => void }) {
  return html`
    <select class="input" aria-label=${label} value=${value} disabled=${disabled} onChange=${(event: Event) => pick((event.target as HTMLSelectElement).value)}>
      ${options.map(({ id, name }) => html`<option key=${id} value=${id} selected=${id === value}>${name}</option>`)}
    </select>`
}

const ASKS: Record<string, (name: string) => string> = {
  entry: () => '哪里不对？写的话全团队看得到', proposal: (name) => `不要“${name}”了。为什么？`, doubt: () => '哪里不对？写的话管理员看得到', return: (name) => `退回“${name}”：写一句为什么，提的人看得到`, out: (name) => `为什么要撤下“${name}”？管理员看得到`
}

/** Why something was turned down, in one press, or a few words. Of what was done already nobody has to say it. `inCard`: what is wrong with something found is asked on its own card. */
export function Why({ own: { state: { asking }, acts }, inCard = false }: { own: OwnHere; inCard?: boolean }) {
  if (!asking) return null
  const [what] = asking.key.split(' ')
  if ((what === 'doubt') !== inCard) return null
  const isDone = what === 'entry' || what === 'proposal'
  return html`
    <div class="card knowledge-card" role="group" aria-label="为什么">
      <div class="row gap6"><span class="grow anywhere">${ASKS[what](shorten(asking.name, 16))}</span><button class="icon" title=${isDone ? '不说了' : '算了，不做'} aria-label=${isDone ? '不说了' : '算了，不做'} onClick=${() => acts.giveWhy('')}><${Cross} /></button></div>
      ${asking.text === null
        ? html`<div class="row gap6 mt4 wrap">${WHYS[what === 'entry' || what === 'doubt' ? 'entry' : 'proposal'].map((why) => html`<button key=${why} class="chip big" onClick=${() => acts.giveWhy(why)}>${why}</button>`)}<button class="chip big" onClick=${() => acts.typeWhy('')}>别的…</button></div>`
        : html`
          <div class="row gap6 mt4">
            <input class="input grow" aria-label="为什么" placeholder="几个字就行" value=${asking.text} onInput=${(event: Event) => acts.typeWhy((event.target as HTMLInputElement).value)}
              onKeyDown=${(event: KeyboardEvent) => event.key === 'Enter' && !event.isComposing && asking.text!.trim() && acts.giveWhy(asking.text!)} />
            <button class="btn sm pri" disabled=${!asking.text.trim()} onClick=${() => acts.giveWhy(asking.text!)}>${what === 'return' ? '退回' : what === 'out' ? '提给管理员' : '说完了'}</button>
          </div>`}
    </div>`
}

/** What was just done, and the way back. Where the lists and something beside them are both in sight, it is said there, where it was pressed: `inList`. */
export function LastDone({ app, own: { state: { last, doing, failed }, acts }, inList = false }: Given & { inList?: boolean }) {
  if (inList && app.state.beside.length > 0) return null
  return html`
    ${last && html`<div class="note ok mt8 row gap6" role="status"><span class="grow">${last.text}</span>${last.undo && html`<button class="link noshrink" onClick=${acts.undo}>撤销</button>`}</div>`}
    ${doing.includes('undo') && html`<div class="tiny muted mt4">正在撤销…</div>`}
    <${NotDone} what="没有撤回来" failure=${failed.undo} />`
}

/** What a program cannot see, before something is given to everybody. */
export const LookFirst = () => html`<div class="note warn mt8">看一眼有没有人名、客户、地址：程序认不出这些。</div>`

/** What the agent brought and the program left out: hidden behind a press, but never without a word. */
export function LeftOut({ dropped }: { dropped: Dropped[] }) {
  const [isOpen, setOpen] = useState(false)
  if (dropped.length === 0) return null
  return html`
    <button class="fold mt4" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}><span class="tri">${isOpen ? '▾' : '▸'}</span>有 ${dropped.length} 处对不上，没有拿来</button>
    ${isOpen && dropped.map(({ words, why }, nth) => html`<div key=${nth} class="small inset anywhere"><span class="muted">${why}${words && '：'}</span>${words}</div>`)}`
}

/** A line of a page that leads to another one. */
export const Way = ({ name, about, value, act }: { name: string; about?: string; value?: Child; act: () => void }) => html`
  <button class="item knowledge-way" onClick=${act}><span class="col grow"><span>${name}</span>${about && html`<span class="tiny muted">${about}</span>`}</span>${value && html`<span class="small muted noshrink">${value}</span>`}<span class="muted" aria-hidden="true">›</span></button>`
