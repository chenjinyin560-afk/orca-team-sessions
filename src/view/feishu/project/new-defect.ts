/**
 * 开一张缺陷单, as a card in the place where somebody found that one is needed: 新建 on an iteration, a mistake that
 * somebody else is to put right, what an agent found. All that can be known is filled in already. It goes to Feishu in
 * this person's name, so they read it first.
 *
 * For any page: `NewDefect` is the card, and `DefectOf` stands where the button for it would be, as of one thing there is
 * one defect: once it is made, it says how far that is, and leads there.
 */
import { shortNumber } from '../../../feishu/project/links'
import type { Draft, InFeishu, Made, NewDefect as What } from '../../../feishu/project/protocol'
import { likeLogin } from '../../../feishu/project/rich-text'
import type { Failure } from '../../../protocol'
import { html, useEffect, useState, type Child } from '../../lib/preact-htm.mjs'
import { Cross } from '../../parts/icons'
import type { Needs } from '../../shell/page'
import { OneAsk, Person } from './moves'
import { Choose, namesOf, Spin } from './parts'

type NeedsHere = Pick<Needs<object>, 'ask' | 'openLink' | 'tell'>
type Form = { title: string; note: string; iteration: string; severity: string; fixer: InFeishu | null; filled: Record<string, string> }

export function NewDefect({ needs, what, onClose, onMade }: { needs: NeedsHere; what: What; onClose: () => void; onMade: (made: Made) => void }) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [isGoing, setGoing] = useState(false)
  const put = (change: Partial<Form>) => setForm((now) => now && { ...now, ...change })
  const read = async () => {
    setFailure(null)
    const answer = await needs.ask('feishu.project.draft', what)
    if (!answer.ok) return setFailure(answer)
    const { title, note, iteration, severity, fixer, asks, made } = answer.value
    if (made) return onMade(made)
    setDraft(answer.value)
    // What was typed while this was read stays.
    setForm((now) => ({ title: now?.title || title, note: now?.note || note, iteration, severity, fixer, filled: Object.fromEntries(asks.map(({ key, value = '' }) => [key, value])) }))
  }
  useEffect(() => { void read() }, [])

  const head = html`<div class="row gap6"><b class="grow">开一张缺陷单</b><button class="icon" title="不开了" aria-label="不开了" disabled=${isGoing} onClick=${onClose}><${Cross} /></button></div>`
  if (!draft || !form) {
    return html`<div class="card feishu-new">${head}${failure ? html`<div class="note danger mt8" role="alert">${failure.text} <button class="link" onClick=${read}>再试一次</button></div>` : html`<div class="row gap6 small muted mt8" role="status"><${Spin} />正在看这个空间要填什么……</div>`}</div>`
  }
  const onlyThere = draft.asks.filter(({ kind }) => kind === 'other')
  const missing = !form.title.trim() ? '标题' : !form.iteration ? '迭代' : !form.fixer ? '谁来修' : draft.asks.find(({ key, kind }) => kind !== 'other' && !form.filled[key]?.trim())?.name ?? ''
  const logins = likeLogin(`${form.title}\n${form.note}`)
  const go = async (asIs = false) => {
    setGoing(true)
    setFailure(null)
    const answer = await needs.ask('feishu.project.create', {
      ...(what.about && { about: what.about }), space: draft.space, title: form.title, note: form.note, iteration: form.iteration, severity: form.severity, fixer: form.fixer,
      asIs, filled: draft.asks.map(({ key, isRole, kind }) => ({ key, isRole, kind, value: form.filled[key] ?? '' }))
    })
    setGoing(false)
    if (!answer.ok) return setFailure(answer)
    const isOwn = form.fixer?.key === draft.me.key
    needs.tell('ok', `开了 ${shortNumber(answer.value.number)}${isOwn ? '，指给你自己' : `，飞书会通知 ${form.fixer?.name}`}。`)
    onMade(answer.value)
  }
  const typed = (key: 'title' | 'note') => (event: Event) => put({ [key]: (event.target as HTMLInputElement).value })
  return html`
    <div class="card feishu-new">
      ${head}
      <div class="lbl">标题</div><input class="input" aria-label="标题" placeholder="在哪里，出了什么" value=${form.title} disabled=${isGoing} onInput=${typed('title')} />
      <div class="lbl">备注</div><textarea class="input" rows="6" aria-label="备注" value=${form.note} disabled=${isGoing} onInput=${typed('note')}></textarea>
      <div class="feishu-pairs">
        <div><div class="lbl">迭代</div><${Choose} label="迭代" value=${form.iteration} options=${draft.iterations} pick=${(iteration: string) => put({ iteration })} disabled=${isGoing} /></div>
        <div><div class="lbl">谁来修</div><${Person} label="谁来修" value=${form.fixer?.key ?? ''} people=${withFirst(draft, form.fixer)} none=${{ id: '', name: '选一个' }} acts=${needs} space=${draft.space}
          put=${(key: string, name?: string) => put({ fixer: key ? { key, name: name?.replace('（我）', '') ?? key } : null })} /></div>
        ${draft.severities.length > 0 && html`<div><div class="lbl">严重程度</div><${Choose} label="严重程度" value=${form.severity} options=${draft.severities} pick=${(severity: string) => put({ severity })} disabled=${isGoing} /></div>`}
        ${draft.asks.filter(({ kind }) => kind !== 'other').map((ask) => html`<div key=${ask.key}><${OneAsk} ask=${ask} value=${form.filled[ask.key] ?? ''} people=${draft.people} iterations=${draft.iterations} acts=${needs} space=${draft.space} put=${(value: string) => put({ filled: { ...form.filled, [ask.key]: value } })} /></div>`)}
      </div>
      ${onlyThere.length > 0 && html`<div class="note warn mt8">这个空间还要填 ${onlyThere.map(({ name }) => name).join('、')}，只能在飞书里填。没填飞书可能不收。</div>`}
      ${logins.length > 0 && html`<div class="note warn mt8">这里像是账号和密码：${logins.join('、')}。单子上谁都看得到，不该写的先去掉。</div>`}
      ${failure && html`<div class=${`note ${failure.kind === 'unsure' ? 'warn' : 'danger'} mt8`} role="alert"><b>${failure.kind === 'unsure' ? '不知道开了没有。' : '没有开成。'}</b>${failure.text}${failure.kind === 'password' && html` <button class="link" disabled=${isGoing} onClick=${() => go(true)}>不是密码，照原样开</button>`}</div>`}
      <div class="row gap6 mt12"><button class="btn sm pri" disabled=${Boolean(missing) || isGoing} onClick=${() => go()}>${isGoing ? '正在开…' : '开单'}</button>
        <span class="tiny muted">${missing ? `还差：${missing}` : `以你的名义开到飞书${form.fixer && form.fixer.key !== draft.me.key ? `，会通知 ${form.fixer.name}` : ''}`}</span></div>
    </div>`
}

/** Oneself and whoever was suggested can be chosen without looking for them. */
function withFirst({ people, me }: Draft, fixer: InFeishu | null): InFeishu[] {
  const first = [{ key: me.key, name: `${me.name}（我）` }, ...(fixer && fixer.key !== me.key ? [fixer] : [])]
  return [...first, ...people.filter(({ key }) => !first.some((one) => one.key === key))]
}

/** `otherwise`: what stands there while there is none, as the button for it. */
export function DefectOf({ needs, about, otherwise, onOpen }: { needs: NeedsHere; about: string; otherwise: Child; onOpen: (made: Made) => void }) {
  const [made, setMade] = useState<Made | null>(null)
  useEffect(() => {
    let isGone = false
    void needs.ask('feishu.project.made', { abouts: [about] }).then((answer) => { if (!isGone) setMade(answer.ok ? answer.value[0] ?? null : null) })
    return () => { isGone = true }
  }, [about])
  if (!made) return otherwise
  const { number, stage, waits, isHidden } = made
  if (isHidden) return html`<span class="small muted" title=${number}>${made.by.name} 开过单子了（${shortNumber(number)}），你在飞书项目里看不到它</span>`
  const how = stage === 'closed' ? '关掉了' : `${stage === 'again' ? '退回了，' : ''}${waits.length > 0 ? `等 ${namesOf(waits)} 改` : '还没人动'}`
  return html`<button class="btn sm" title=${made.title} onClick=${() => onOpen(made)}>${shortNumber(number)} · ${how}</button>`
}
