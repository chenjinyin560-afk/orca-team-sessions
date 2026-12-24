/** The cards on which something is decided: one difference, an entry that is said to be wrong, how the standard should read, and what need not happen any more. */
import { differenceOf } from '../../../host/knowledge/standard.mjs'
import type { Entry, Idea, KnowledgePage, Proposal, Root } from '../../knowledge/protocol'
import { DefectOf, NewDefect } from '../feishu/project/new-defect'
import { html, useState } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { Avatar } from '../parts/avatar'
import { NotDone } from '../parts/not-done'
import { isDoing } from './acts'
import { FieldsForm, isAdmin, Places, Rule, StateTag, Why, type Given } from './parts'
import { isFound, isTicked } from './publishing'
import { DEEDS, GOING } from './words'

type WithPage = Given & { page: KnowledgePage }

/** What is being changed on a card, under `name`. */
export function Editing({ app, own: { state, acts }, page, name, hasMore = false, save = isAdmin(app) ? '发布' : '提给管理员' }: WithPage & { name: string; hasMore?: boolean; save?: string }) {
  const { editing } = state
  if (editing?.key !== name) return null
  return html`<${FieldsForm} fields=${editing.fields} theirs=${editing.theirs} page=${page} hasMore=${hasMore} save=${save} isBusy=${isDoing(state, name)} failure=${state.failed[name]} onType=${acts.typeEdit} onSave=${acts.saveEdit} onCancel=${acts.dropEdit} />`
}

/** One difference: of which kind, from whom, what it comes to, why, and where in the sessions. What somebody proposed is published by itself; what was found at night, together with all that is ticked. */
export function Difference({ app, own, page, one }: WithPage & { one: Proposal }) {
  const { state, acts } = own
  const { what, entries: ids, why, places, isOwn, isOutdated, sure, people, by, at } = one
  const name = `proposal ${one.id}`
  const [ofNight, isOn] = [isFound(one), isTicked(state, one)]
  const doubts = one.doubts.map((said, nth) => html`<div key=${nth} class="small warnfg mt4 anywhere">${said.isMine ? '你' : said.by} 说不对：${said.why}</div>`)
  if (state.editing?.key === name) return html`${doubts}<${Editing} app=${app} own=${own} page=${page} name=${name} ...${ofNight && { save: '改好了' }} />`
  const [first, ...others] = ids.flatMap((id) => page.entries.find((entry) => entry.id === id) ?? [])
  const fields = { when: one.when ?? '', do: one.do ?? '', good: one.good ?? '', repository: one.repository ?? '', kind: one.kind ?? '' }
  const [isBusy, mayDecide] = [isDoing(state, name), isAdmin(app) || isOwn]
  const isTheirs = by !== null && by.id !== app.state.status.value?.me?.id
  const yes = isOwn && !isAdmin(app) ? '提给管理员' : '发布'
  const no = isOwn ? '不记了' : isTheirs ? '退回' : what === 'out' ? '留着' : '不要'
  const tag = html`<span class=${`knowledge-tag ${DEEDS[what].tone}`}>${DEEDS[what].name}</span>`
  const isAsked = state.asking?.key === `doubt ${one.id}`
  const mayDoubt = !isAsked && !one.doubts.some(({ isMine }) => isMine)
  const forOthers = ofNight ? mayDoubt && html`<div class="row mt4"><span class="grow"></span><button class="btn sm ghost" onClick=${() => acts.doubt(one)}>不对</button></div>`
    : html`<div class="tiny muted mt8">等管理员看${isTheirs ? '' : '，看过会告诉你'}</div>`
  return html`
    <div class="card knowledge-card">
      <div class="row gap6">
        ${isOwn ? html`<span class="small muted">你的 AI 写好了，还没有别人看到</span>` : html`
          ${by && html`<${Avatar} id=${by.id} name=${by.name} size=${18} /><span class="small">${isTheirs ? by.name : '你'} 提的</span>`}
          ${ofNight && mayDecide ? html`<label class="row gap6 knowledge-tick"><input type="checkbox" checked=${isOn} aria-label=${`发布这一处：${DEEDS[what].name}，${one.when ?? first?.when ?? ''}`} onChange=${() => acts.tick(one.id, !isOn)} />${tag}</label>` : tag}`}
        ${what === 'merge' && html`<span class="tiny muted">${ids.length} 条并成一条</span>`}
        <span class="grow"></span>
        ${by && html`<span class="tiny muted">${atTime(at, app.state.now)}</span>`}
        ${ofNight && mayDecide && !isOn && html`<span class="tiny muted">不发</span>`}
        ${sure === 'middle' && html`<span class="tiny muted" title="它只看到做成过一部分">不太肯定</span>`}
      </div>
      ${what === 'out' ? first && html`<${Rule} entry=${first} isOut />` : html`<${Rule} entry=${fields} was=${first} />`}
      ${what === 'merge' && others.map((entry) => html`<div key=${entry.id} class="small mt4 knowledge-was">#${entry.id} ${entry.when} → ${entry.do}</div>`)}
      ${isOutdated && html`<div class="note warn mt8">提了以后，有人又改过这一条。划掉的是现在用的，看清楚再决定。</div>`}
      ${why && html`<div class="small mt8 anywhere">${why}${people > 1 ? ` ${people} 个人的会话里都有。` : ''}</div>`}
      <${Places} places=${places} onOpen=${acts.openSession} />
      ${doubts}
      ${one.editedBy && html`<div class="tiny muted mt4">${one.editedBy} 改过几个字</div>`}
      ${isAsked && html`<${Why} own=${own} inCard />`}
      <${NotDone} what="没有做成" failure=${state.failed[name]} />
      ${mayDecide ? html`
        <div class="row gap6 mt8">
          ${!ofNight && html`<button class="btn sm pri" disabled=${isBusy} onClick=${() => acts.take(one)}>${isBusy ? GOING[yes] : yes}</button>`}
          ${what !== 'out' && html`<button class="btn sm" disabled=${isBusy} onClick=${() => acts.beginEdit(name, fields)}>改一下</button>`}
          <span class="grow"></span>
          <button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.leave(one)}>${no}</button>
        </div>` : forOthers}
    </div>`
}

/** What came of having a session do what an entry says. */
export function Tried({ entry: { trial } }: { entry: Entry }) {
  if (!trial) return null
  const { by, why } = trial
  if (trial.state === 'going') return html`<div class="small muted mt8">${by} 的 AI 正在照着做一遍，做完在这里说。</div>`
  if (trial.state === 'ok') return html`<div class="note ok mt8">${by} 的 AI 照着做了一遍，还对。${why}</div>`
  return html`
    <div class="note warn mt8">
      <b>${by} 的 AI 照着做了一遍，不对了${why ? '：' : '。'}</b>${why}
      ${(trial.do || trial.good) && html`<div class="mt4">它建议改成：${[trial.do, trial.good].filter(Boolean).join('；')}</div>`}
    </div>`
}

/** Whether an administrator has to look at an entry: it was taken out until then, or somebody says that it is wrong. */
export const wantsLook = ({ state, doubt }: Entry): boolean => state === 'weak' || (state === 'on' && doubt !== null)

/** An entry of which it is said that it is wrong: found out, put right, or taken out here. For administrators. */
export function Doubted({ app, own, page, entry }: WithPage & { entry: Entry }) {
  const { state, acts } = own
  const name = `entry ${entry.id}`
  if (state.editing?.key === name) return html`<${Editing} app=${app} own=${own} page=${page} name=${name} />`
  const { trial, wrong, doubt } = entry
  const [isBusy, isWeak] = [isDoing(state, name), entry.state === 'weak']
  const said = isWeak ? wrong && { name: wrong.by?.name ?? '有人', why: wrong.why } : doubt
  const hasFix = trial?.state === 'bad' && Boolean(trial.do || trial.good)
  return html`
    <div class="card knowledge-card">
      <div class="row gap6"><${StateTag} entry=${entry} /><span class="grow"></span><button class="link tiny" onClick=${() => acts.openEntry(entry.id)}>#${entry.id}</button></div>
      <${Rule} entry=${entry} />
      ${said && html`<div class="small muted mt8 anywhere">${said.name} 说它不对${said.why && `：${said.why}`}</div>`}
      <${Tried} entry=${entry} />
      <${NotDone} what="没有做成" failure=${state.failed[name]} />
      <div class="row gap6 mt8 wrap">
        ${hasFix && html`<button class="btn sm pri" disabled=${isBusy} onClick=${() => acts.takeTrial(entry)}>照查到的改</button>`}
        ${trial?.state !== 'ok' && !hasFix && html`<button class="btn sm pri" disabled=${isBusy || trial?.state === 'going'} onClick=${() => acts.tryOut(entry)}>${trial?.state === 'going' ? '正在查…' : '照这条查一遍'}</button>`}
        <button class="btn sm" disabled=${isBusy} onClick=${() => acts.beginEdit(name, entry, entry.rev)}>改一下</button>
        <button class=${`btn sm ${trial?.state === 'ok' ? 'pri' : ''}`} disabled=${isBusy} onClick=${() => acts.holds(entry.id)}>${isWeak ? '还对，接着用' : '它没有错'}</button>
        <span class="grow"></span>
        ${!isWeak && html`<button class="btn sm ghost" disabled=${isBusy} title="先让 AI 查不到它，查清了再说" onClick=${() => acts.sayWrong(entry)}>先停用</button>`}
        <button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.withdraw(entry)}>撤下</button>
      </div>
    </div>`
}

/** How the standard should read: a line that the agent would have in it, as it saw why things were turned down, or all of it as a member has written it. */
export function IdeaCard({ app, own: { state, acts }, idea, headings }: Given & { idea: Idea; headings: Record<string, string> }) {
  const [reason, setReason] = useState<string | null>(null)
  const { id, by, under, add, takeOut, before, after, why, isOutdated } = idea
  const isBusy = isDoing(state, `idea ${id}`)
  const lines = by ? differenceOf(before, after).filter(({ how, line }) => how !== 'same' && line.trim()) : []
  const isTheirs = by !== null && by.id !== app.state.status.value?.me?.id
  return html`
    <div class="card knowledge-card">
      <div class="small muted anywhere">${by ? `${isTheirs ? by.name : '你'} 提的标准改法` : `AI 建议改标准里的“${headings[under ?? '']}”`}${why && `：${why}`}</div>
      ${takeOut && html`<div class="mt4 knowledge-was">${takeOut}</div>`}${add && html`<div class="mt4 strong anywhere">${add}</div>`}
      ${lines.map(({ line, how }, nth) => html`<div key=${nth} class=${`small mt4 anywhere ${how === 'in' ? 'knowledge-in' : 'knowledge-was'}`}>${line}</div>`)}
      ${isOutdated && html`<div class="note warn mt8">提了以后标准又改过。这里比的是现在的标准，发布会把后来的改动也盖掉，看清楚再决定。</div>`}
      <${NotDone} what="没有做成" failure=${state.failed[`idea ${id}`]} />
      ${!isAdmin(app) ? html`<div class="tiny muted mt8">等管理员看</div>` : reason !== null ? html`
        <div class="row gap6 mt8"><input class="input grow" aria-label="为什么退回" placeholder="为什么，提的人看得到" value=${reason} onInput=${(event: Event) => setReason((event.target as HTMLInputElement).value)} />
          <button class="btn sm pri" disabled=${isBusy || !reason.trim()} onClick=${() => acts.settleIdea(id, false, reason)}>退回</button><button class="btn sm ghost" onClick=${() => setReason(null)}>取消</button></div>` : html`
        <div class="row gap6 mt8">
          <button class="btn sm pri" disabled=${isBusy} onClick=${() => acts.settleIdea(id, true)}>${by ? '发布' : '采纳'}</button>
          <button class="btn sm" onClick=${() => acts.showPage('standard')}>看标准</button><span class="grow"></span>
          <button class="btn sm ghost" disabled=${isBusy} onClick=${() => (isTheirs ? setReason('') : acts.settleIdea(id, false))}>${isTheirs ? '退回' : '不用'}</button>
        </div>`}
    </div>`
}

/** Once it is changed at its root, it does not happen any more: that is worth more than telling every session what to do about it. Anybody can take it on. */
export function RootItem({ app, own: { state, acts }, root, isFirst = false }: Given & { root: Root; isFirst?: boolean }) {
  const [isWriting, setWriting] = useState(false)
  const { id, about, name, how, again, places, by, doneAt } = root
  const me = app.state.status.value?.me
  const isMine = by !== null && by.id === me?.id
  const isBusy = isDoing(state, `root ${id}`)
  const hasFeishu = Boolean(app.state.status.value?.blocks?.includes('feishu'))
  const ways = html`
    <div class="row gap12">
      <button class="btn sm" onClick=${() => acts.cure(root)}>${app.acts.readyFor(about) ? '框里备好了，去发' : '交给会话去改'}</button>
      ${hasFeishu && html`<button class="link small" onClick=${() => setWriting(true)}>让别人改</button>`}
    </div>`
  const words = root.state === 'doing' ? `${by && !isMine ? `${by.name} ` : '已'}交给会话在改`
    : root.state === 'done' ? `${doneAt ? atTime(doneAt, app.state.now) : ''} 改好了，再看一周。没再出现，就从这里收起来`
      : `${again > 0 ? `改过了，又踩了 ${again} 次。` : ''}${how}`
  return html`
    <div class=${`item plain ${isFirst ? 'first' : ''}`}>
      <div class="col grow">
        <div class="t anywhere">${name}</div>
        <div class=${`small anywhere ${again > 0 && root.state === 'open' ? 'warnfg' : 'muted'}`}>${words}</div>
        <${Places} places=${places} onOpen=${acts.openSession} />
        <${NotDone} what="没有做成" failure=${state.failed[`root ${id}`]} />
        ${root.state === 'open' && !isWriting && html`<div class="mt4"><${DefectOf} needs=${acts.needs} about=${about} otherwise=${ways} onOpen=${acts.openDefect} /></div>`}
        ${root.state === 'doing' && (isMine || me?.isAdmin) && html`
          <div class="row gap6 mt4">${isMine && html`<button class="btn sm" disabled=${isBusy} onClick=${() => acts.rootDone(id)}>改好了</button>`}<button class="btn sm ghost" disabled=${isBusy} title=${isMine ? '' : `${by?.name ?? ''} 不改了，别人就能接`} onClick=${() => acts.rootStop(id)}>${isMine ? '不改了' : '让别人接'}</button></div>`}
        ${isWriting && html`
          <${NewDefect} needs=${acts.needs} what=${{ about, title: name, note: `${places.map(({ quote }) => quote).filter(Boolean).slice(0, 3).join('\n')}\n\n改法：${how}` }} onClose=${() => setWriting(false)} onMade=${() => setWriting(false)} />`}
      </div>
    </div>`
}
