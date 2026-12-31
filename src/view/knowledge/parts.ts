/** The small things that the screens of 知识 are made of, beside those that every page has (`../ui`). */
import type { Place, Texts } from '../../knowledge/protocol'
import type { Failure } from '../../protocol'
import type { App } from '../acts'
import { html, type Child } from '../lib/preact-htm.mjs'
import { AgentMark } from '../parts/agent-marks'
import { NotDone } from '../parts/not-done'
import type { Own } from '../shell/page'
import { Hint } from '../ui/states'
import type { KnowledgeActs } from './acts'
import type { Half, KnowledgeState } from './state'
import { isWhole, NAMES, TEXTS } from './words'

export type OwnHere = Own<KnowledgeState, KnowledgeActs>
export type Given = { app: App; own: OwnHere }

/** Administrators decide what the others are given. The server sees to that, and here nobody is offered what they cannot do. */
export const isAdmin = ({ state }: App): boolean => Boolean(state.status.value?.me?.isAdmin)

/** What was given up, and what stands there instead. */
const Was = ({ text }: { text: string }) => html`<del class="knowledge-was"><span class="knowledge-said">原来：</span>${text}</del>`
export const Now = ({ text }: { text: string }) => html`<ins class="knowledge-now"><span class="knowledge-said">改成：</span>${text}</ins>`

/** 什么时候, 照这个做, 怎样算成了. `was`: what it says until now: only what is different is drawn then, with both. `isOut`: all of it is to go. `isTitled`: what stands above it says when already. */
export function Lines({ texts, was, isOut = false, isTitled = false }: { texts: Texts; was?: Texts; isOut?: boolean; isTitled?: boolean }) {
  return html`
    <dl class="knowledge-lines">${NAMES.filter((name) => (was ? was[name] !== texts[name] : name !== 'when' || !isTitled)).map((name) => html`
      <div key=${name} class=${name === 'do' ? 'main' : ''}><dt>${TEXTS[name]}</dt><dd>${isOut ? html`<${Was} text=${texts[name]} />` : was ? html`<${Was} text=${was[name]} /><${Now} text=${texts[name]} />` : texts[name]}</dd></div>`)}</dl>`
}

/** Sessions, a line each; a press leads there. `quote`: what was said there, for whoever points at it. `note`: at the end of each, what they have to do with it. */
export const Sessions = ({ sessions, note = '', onOpen }: { note?: string; sessions: (Pick<Place, 'sessionId' | 'title' | 'agent'> & { quote?: string })[]; onOpen: (sessionId: string) => void }) => html`
  <div>${sessions.map(({ sessionId, title, agent, quote }, nth) => html`
    <button key=${`${sessionId} ${nth}`} class="knowledge-session" title=${quote || title} onClick=${() => onOpen(sessionId!)}>${agent && html`<span class="tool"><${AgentMark} agent=${agent} /></span>`}<span class="cut grow">${title}</span>${note && html`<span class="small muted noshrink">${note}</span>`}</button>`)}</div>`

const HINTS: Record<keyof Texts, string> = { when: '例如：看到这个报错时', do: '一条命令、几步、改哪个文件', good: '例如：同一条命令不再报错' }

/** The three fields, in the place where they are changed. `theirs`: what somebody else has written meanwhile, where one of the two has to be chosen. */
export function TextsForm({ texts, theirs = {}, isBusy, failure, onType, onSave, onCancel }: {
  texts: Texts; theirs?: Partial<Texts>; isBusy: boolean; failure?: Failure; onType: (change: Partial<Texts>) => void; onSave: () => void; onCancel: () => void
}) {
  const clashes = NAMES.filter((name) => theirs[name] !== undefined)
  return html`
    <div class="u-form">
      ${NAMES.map((name) => html`
        <div key=${name} class="u-field"><div class="u-label">${TEXTS[name]}</div>
          <textarea class="input knowledge-field" rows="1" aria-label=${TEXTS[name]} placeholder=${HINTS[name]} value=${texts[name]} onInput=${(event: Event) => onType({ [name]: (event.target as HTMLTextAreaElement).value })}></textarea>
          ${theirs[name] !== undefined && html`
            <${Hint} tone="warn" act=${html`<button class="btn sm" onClick=${() => onType({ [name]: theirs[name] })}>用他的</button><button class="btn sm" onClick=${() => onType({ [name]: texts[name] })}>用我的</button>`}>你写的这会儿，别人改成了：<b>${theirs[name]}</b><//>`}
        </div>`)}
      ${clashes.length === 0 && html`<${NotDone} what="没有改成" failure=${failure} />`}
      <div class="row gap6">
        <span class="grow small muted">${!isWhole(texts) ? '三格都要写' : clashes.length > 0 ? '先挑好上面的' : ''}</span>
        <button class="btn sm ghost" disabled=${isBusy} onClick=${onCancel}>取消</button>
        <button class="btn sm pri" disabled=${isBusy || !isWhole(texts) || clashes.length > 0} onClick=${onSave}>${isBusy ? '正在保存…' : '保存'}</button>
      </div>
    </div>`
}

/** `key`: `entry 17` or `proposal 3`. Nothing while that is not being changed. */
export function Editing({ own: { state, acts }, name }: Pick<Given, 'own'> & { name: string }) {
  const { editing } = state
  if (editing?.key !== name) return null
  return html`<${TextsForm} texts=${editing.fields} theirs=${editing.theirs} isBusy=${state.doing.includes(name)} failure=${state.failed[name]} onType=${acts.typeEdit} onSave=${acts.saveEdit} onCancel=${acts.dropEdit} />`
}

/** What was just done on this part of the page, `half`, and the way back. Where the list and something on the right are both in sight, it is said there, where it was pressed: `inList`. */
export function LastDone({ app, own: { state: { last, doing, failed }, acts }, half, inList = false }: Given & { half: Half; inList?: boolean }) {
  if (inList && app.state.beside.length > 0) return null
  const isShown = last !== null && last.half === half && last.until > app.state.now
  return html`
    ${isShown && html`<${Hint} act=${last.undo && html`<span class="row gap6"><button class="btn sm" onClick=${acts.undo}>撤销</button><button class="btn sm ghost" onClick=${acts.forgetLast}>关闭</button></span>`}><span role="status">${last.text}</span><//>`}
    ${doing.includes('undo') && html`<div class="small muted mt4" role="status">正在撤销…</div>`}
    <${NotDone} what="没有撤销" failure=${failed.undo} />`
}

/** One version among others: which, what it is, and on the right whether it holds or the way back to it. */
export const VersionLine = ({ nth, words, about, end, children }: { nth: string; words: Child; about: string; end: Child; children?: Child }) => html`
  <li class="knowledge-version"><span class="knowledge-nth">${nth}</span><div class="grow"><div class="anywhere">${words}</div><div class="tiny muted">${about}</div></div><span class="noshrink">${end}</span>${children && html`<div class="knowledge-then">${children}</div>`}</li>`
