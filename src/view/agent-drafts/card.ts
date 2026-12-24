/**
 * One thing that an agent wrote down for this person to send: who wrote it, where it goes, the words, which can be
 * changed, and whatever else goes along. All that is sent stands here; nothing is only hinted at.
 */
import type { AgentDraft } from '../../cli/protocol'
import type { App } from '../acts'
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import { ago, inFull } from '../logic/time'
import { AgentMark } from '../parts/agent-marks'
import { Empty } from '../parts/reading'
import { useSettled } from '../parts/settled'
import { BesideHead } from '../shell/beside'
import { isOpen, wordsBefore, wordsIn } from './state'
import { WordsThere } from './words-there'

/** For a moment in the place of what a button says. */
export const JUST_CHANGED = 'AI 刚换了一版'

const sizeOf = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

/** Beside the lists. */
export function AgentDraftPage({ app, id }: { app: App; id: string }) {
  const draft = app.state.agentDrafts.drafts.find((one) => String(one.id) === id)
  if (!draft || !isOpen(draft)) {
    const said = draft?.state === 'taken' ? 'AI 把它收回了，不用发了。' : draft?.said ? `${draft.said}。` : ''
    return html`<${BesideHead} app=${app} title=${draft?.title ?? '没有这一份了'} /><div class="body"><${Empty} title="这里没有要发的">${said}<//></div>`
  }
  const { agent, title, who, at, session } = draft
  return html`
    <${BesideHead} app=${app} title=${title} mark=${agent && html`<span class="tool big"><${AgentMark} agent=${agent} /></span>`}
      sub=${html`${who} 写的 · <span title=${inFull(at)}>${ago(at, app.state.now)}</span>`}
      actions=${session && html`<button class="btn sm ghost" onClick=${() => app.acts.showAgentOf(draft)}>去那个会话</button>`} />
    <div class="body"><${AgentDraftCard} key=${draft.id} app=${app} draft=${draft} /></div>`
}

/** In the page of the session whose agent wrote them. */
export function DraftsOfSession({ app, rec }: { app: App; rec: Rec }) {
  const drafts = rec.mine ? app.state.agentDrafts.drafts.filter((one) => isOpen(one) && one.sourceIds.includes(rec.own?.id ?? '')) : []
  return drafts.map((draft) => html`<div key=${draft.id} class="card mt12"><b>${draft.title}</b><${AgentDraftCard} app=${app} draft=${draft} /></div>`)
}

/** On the page of what they are about, as a defect: `about` is as in 待办, `defect 5012345`. */
export function DraftsAbout({ app, about }: { app: App; about: string }) {
  const drafts = app.state.agentDrafts.drafts.filter((one) => isOpen(one) && one.about === about)
  return drafts.map((draft) => html`<div key=${draft.id} class="card mt12"><b>${draft.title}</b><div class="tiny muted">${draft.who} 写的</div><${AgentDraftCard} app=${app} draft=${draft} /></div>`)
}

type OfCard = { app: App; draft: AgentDraft }
type Typing = Event & { currentTarget: HTMLTextAreaElement }

function AgentDraftCard({ app, draft }: OfCard) {
  const { state, acts } = app
  const { state: at, to, text, facts, effects, files, seal, why, unread } = draft
  const [words, before] = [wordsIn(state.agentDrafts, draft), wordsBefore(state.agentDrafts, draft)]
  const isGoing = at === 'sending' || state.agentDrafts.doing.includes(`draft ${draft.id}`)
  return html`
    <div class="small mt4 anywhere"><span class="muted">发到</span> ${to}</div>
    ${draft.isAway && html`<${WordsThere} app=${app} draft=${draft} />`}
    ${text && html`<textarea class="input msg mt8" rows=${Math.min(14, Math.max(3, words.split('\n').length + 1))} aria-label="要发的话" readonly=${isGoing || at === 'unsure'} value=${words} onInput=${(event: Typing) => acts.typeInAgentDraft(draft, event.currentTarget.value)}></textarea>`}
    ${state.agentDrafts.notKept.includes(draft.id) && html`<div class="tiny dangerfg" role="alert">你改的字没存下来，关掉面板就没了。先复制到别处，或者现在就发。</div>`}
    ${before !== null && html`
      <div class="note warn mt8" role="alert">
        <div class="anywhere agent-draft-fact">AI 换了一版，上面是新的。你之前改的是：\n${before}</div>
        <div class="row gap6 mt4"><button class="btn sm" disabled=${isGoing} onClick=${() => void acts.chooseWords(draft, before)}>用我改的</button><button class="btn sm" disabled=${isGoing} onClick=${() => void acts.chooseWords(draft, words)}>用上面这份</button></div>
      </div>`}
    ${facts.length > 0 && html`<div class="kv mt8">${facts.map(({ name, value }) => html`<span>${name}</span><span class="anywhere agent-draft-fact">${value}</span>`)}</div>`}
    ${files.map((file, nth) => html`<${GoesAlong} key=${`${seal} ${nth}`} app=${app} draft=${draft} nth=${nth} name=${file.name} bytes=${file.bytes} />`)}
    ${at === 'failed' && why && html`<div class="note danger mt8" role="alert"><b>没有发出去</b>：${why}</div>`}
    ${at === 'unsure' ? html`<${Unsure} app=${app} draft=${draft} isGoing=${isGoing} />` : html`<${Buttons} app=${app} draft=${draft} isGoing=${isGoing} canSend=${!draft.isAway && before === null && unread === undefined && (text.trim() === '' || words.trim() !== '')} />`}
    <div class="tiny muted mt4">以你的名义发。${effects.map((one) => `${one}。`).join('')}</div>`
}

/** Nobody but this person can find out how it ended. Where something is left that has to go to what was made, they say which that is. */
function Unsure({ app: { acts }, draft, isGoing }: OfCard & { isGoing: boolean }) {
  const [where, setWhere] = useState('')
  const settle = (isSent: boolean, more = {}) => () => void acts.settleAgentDraft(draft, isSent, more)
  const no = html`<button class="btn sm" disabled=${isGoing} onClick=${settle(false)}>没有发出去</button>`
  return html`
    <div class="note warn mt8" role="alert"><b>不确定发出去没有</b>：${draft.why}</div>
    ${draft.asks ? html`
      <div class="small mt8">${draft.asks}。</div>
      <input class="input mt4" aria-label="单号或者链接" value=${where} onInput=${(event: Event) => setWhere((event.currentTarget as HTMLInputElement).value)} />
      <div class="row gap6 mt8 wrap"><button class="btn sm" disabled=${isGoing || !where.trim()} onClick=${settle(true, { where: where.trim() })}>开好了，剩下的传到这一张</button><button class="btn sm" disabled=${isGoing} onClick=${settle(true, { isAll: true })}>开好了，剩下的不传了</button>${no}</div>` : html`
      <div class="row gap6 mt8 wrap"><button class="btn sm" disabled=${isGoing} onClick=${settle(true)}>已经发出去了</button>${no}</div>`}`
}

function Buttons({ app: { acts }, draft, isGoing, canSend }: OfCard & { isGoing: boolean; canSend: boolean }) {
  const { seal, press, less, unread } = draft
  const [isRefusing, setRefusing] = useState(false)
  const [reason, setReason] = useState('')
  const { at, rests, isStill } = useSettled(seal, acts.later)
  const isResting = rests !== null
  /** What was pressed was meant for what stands here, and not for what stood here a moment ago. */
  const meant = (act: () => void) => () => { if (isStill()) act() }
  if (isRefusing) {
    return html`
      <textarea class="input mt8" rows="2" aria-label="为什么不要" placeholder="跟 AI 说一句为什么，可以不写" value=${reason} onInput=${(event: Typing) => setReason(event.currentTarget.value)}></textarea>
      <div ref=${at} class="row gap6 mt8"><button class="btn sm pri danger" disabled=${isGoing || isResting} onClick=${meant(() => void acts.dropAgentDraft(draft, reason))}>${rests === 'changed' ? JUST_CHANGED : '不要了'}</button><button class="btn sm ghost" onClick=${() => setRefusing(false)}>再想想</button></div>`
  }
  return html`
    ${unread !== undefined && html`<div class="note warn mt8 row gap6" role="alert"><span class="grow anywhere"><b>现在核对不了，先不能发</b>：${unread}</span><button class="btn sm" onClick=${acts.checkAgentDrafts}>再核对一次</button></div>`}
    <div ref=${at} class="row gap6 mt8 wrap">
      <button class="btn sm pri" disabled=${!canSend || isGoing || isResting} onClick=${meant(() => acts.sendAgentDraft(draft))}>${isGoing ? '正在发…' : rests === 'changed' ? JUST_CHANGED : press || '发送'}</button>
      ${less && html`<button class="btn sm" disabled=${!canSend || isGoing || isResting} onClick=${meant(() => acts.sendAgentDraft(draft, true))}>${less}</button>`}
      <button class="btn sm ghost" disabled=${isGoing} onClick=${() => setRefusing(true)}>不要了</button>
    </div>`
}

/** A file that goes along, with what is in it: a name says nothing of that. */
function GoesAlong({ app: { acts }, draft, nth, name, bytes }: { app: App; draft: AgentDraft; nth: number; name: string; bytes: number }) {
  const [shown, setShown] = useState<{ type: string; data: string } | { why: string } | null>(null)
  useEffect(() => {
    let isGone = false
    if (draft.seal) void acts.readDraftFile(draft, nth).then((one) => { if (!isGone) setShown(one) })
    return () => { isGone = true }
  }, [draft.seal, nth])
  return html`
    <div class="mt8">
      <div class="small">一起传上去：${name}（${sizeOf(bytes)}）</div>
      ${shown === null ? html`<div class="tiny muted" role="status">正在打开……</div>` : 'why' in shown ? html`<div class="tiny warnfg">${shown.why}</div>`
        : shown.type.startsWith('image/') ? html`<img class="agent-draft-shot" src=${`data:${shown.type};base64,${shown.data}`} alt=${name} />`
          : shown.type === 'text/plain' ? html`<pre class="agent-draft-text">${wordsFrom(shown.data)}</pre>` : html`<div class="tiny warnfg">这种文件在这里看不了。拿不准是什么，就先不要发。</div>`}
    </div>`
}

const MOST_SHOWN = 20_000
function wordsFrom(data: string): string {
  const text = new TextDecoder().decode(Uint8Array.from(atob(data), (sign) => sign.charCodeAt(0)))
  return text.length > MOST_SHOWN ? `${text.slice(0, MOST_SHOWN)}\n……（后面还有 ${text.length - MOST_SHOWN} 个字）` : text
}
