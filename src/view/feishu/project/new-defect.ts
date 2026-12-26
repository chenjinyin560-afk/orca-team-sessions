/**
 * 开一张缺陷单, as a card in the place where somebody found that one is needed: 新建 on an iteration, a mistake that
 * somebody else is to put right, what an agent found. All that can be known is filled in already. It goes to Feishu in
 * this person's name, so they read it first.
 */
import { shortNumber } from '../../../feishu/project/links'
import type { Draft, InFeishu, Made, NewDefect as What } from '../../../feishu/project/protocol'
import { likeLogin } from '../../../feishu/project/rich-text'
import type { Failure } from '../../../protocol'
import { html, useEffect, useRef, useState } from '../../lib/preact-htm.mjs'
import { Cross } from '../../parts/icons'
import type { Needs } from '../../shell/page'
import { notSo } from '../../still-so'
import { OneAsk, Person } from './moves'
import { Choose, Spin } from './parts'

type NeedsHere = Pick<Needs<object>, 'ask' | 'askWithLast' | 'openLink' | 'tell'>
type Form = { title: string; note: string; iteration: string; severity: string; fixer: InFeishu | null; filled: Record<string, string> }
const formOf = ({ title, note, iteration, severity, fixer, asks }: Draft): Form => ({ title, note, iteration, severity, fixer, filled: Object.fromEntries(asks.map(({ key, value = '' }) => [key, value])) })
/** What was typed or chosen meanwhile stays, as far as it is offered still; `before`: what was filled in for them. */
function kept(now: Form, before: Form, fresh: Form, { iterations, severities }: Draft): Form {
  const isThere = (those: { id: string }[], id: string) => those.some((one) => one.id === id)
  return {
    title: now.title || fresh.title, note: now.note || fresh.note, fixer: now.fixer === before.fixer ? fresh.fixer : now.fixer,
    iteration: now.iteration !== before.iteration && isThere(iterations, now.iteration) ? now.iteration : fresh.iteration,
    severity: now.severity !== before.severity && isThere(severities, now.severity) ? now.severity : fresh.severity,
    filled: Object.fromEntries(Object.entries(fresh.filled).map(([key, value]) => [key, now.filled[key] !== undefined && now.filled[key] !== before.filled[key] ? now.filled[key] : value]))
  }
}

/** `onType`: what was typed, for whoever keeps it while it is not made; `what` brings it back then. */
export function NewDefect({ needs, what, onClose, onMade, onType }: { needs: NeedsHere; what: What; onClose: () => void; onMade: (made: Made) => void; onType?: (key: 'title' | 'note', words: string) => void }) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [isGoing, setGoing] = useState(false)
  /** What was filled in for them; whether that is of the last time, and what is there now is on its way (`reads`); and all of it as it is now, for what goes on over several drawings. */
  const [first, isLast, reads] = [useRef<Form | null>(null), useRef(false), useRef<Promise<void>>(Promise.resolve())]
  const now = useRef<{ asks: string[]; form: Form | null }>({ asks: [], form: null })
  const fill = (form: Form) => {
    now.current.form = form
    setForm(form)
  }
  const put = (change: Partial<Form>) => { if (now.current.form) fill({ ...now.current.form, ...change }) }
  const take = (value: Draft, isOfLastTime: boolean) => {
    const [before, fresh, typed] = [first.current, formOf(value), now.current.form]
    first.current = fresh
    isLast.current = isOfLastTime
    now.current.asks = value.asks.map(({ key }) => key)
    setDraft(value)
    fill(typed && before ? kept(typed, before, fresh, value) : fresh)
  }
  const read = async () => {
    setFailure(null)
    const answer = await needs.askWithLast('feishu.project.draft', what, (last) => take({ ...last, title: what.title ?? '', note: what.note ?? '' }, true))
    if (!answer.ok) return isLast.current ? undefined : setFailure(answer) // with the card there already, that is said once it is pressed
    take(answer.value, false)
  }
  useEffect(() => { reads.current = read() }, [])

  const head = html`<div class="row gap6"><b class="grow">开一张缺陷单</b><button class="icon" title=${onType ? '收起，写的留着' : '不开了'} aria-label=${onType ? '收起' : '不开了'} disabled=${isGoing} onClick=${onClose}><${Cross} /></button></div>`
  if (!draft || !form) {
    return html`<div class="card feishu-new">${head}${failure ? html`<div class="note danger mt8" role="alert">${failure.text} <button class="link" onClick=${read}>再试一次</button></div>` : html`<div class="row gap6 small muted mt8" role="status"><${Spin} />正在看这个空间要填什么……</div>`}</div>`
  }
  const onlyThere = draft.asks.filter(({ kind }) => kind === 'other')
  const missing = !form.title.trim() ? '标题' : !form.iteration ? '迭代' : !form.fixer ? '谁来修' : draft.asks.find(({ key, kind }) => kind !== 'other' && !form.filled[key]?.trim())?.name ?? ''
  const logins = likeLogin(`${form.title}\n${form.note}`)
  const go = async (asIs = false) => {
    setGoing(true)
    setFailure(null)
    const isOther = await notSo(() => ({ isLast: isLast.current, what: now.current }), () => reads.current.then(() => (isLast.current ? read() : undefined)))
    if (isOther) {
      setGoing(false)
      return setFailure(isOther)
    }
    const answer = await needs.ask('feishu.project.create', {
      space: draft.space, title: form.title, note: form.note, iteration: form.iteration, severity: form.severity, fixer: form.fixer,
      asIs, filled: draft.asks.map(({ key, isRole, kind }) => ({ key, isRole, kind, value: form.filled[key] ?? '' }))
    })
    setGoing(false)
    if (!answer.ok) return setFailure(answer)
    const isOwn = form.fixer?.key === draft.me.key
    needs.tell('ok', `开了 ${shortNumber(answer.value.number)}${isOwn ? '，指给你自己' : `，飞书会通知 ${form.fixer?.name}`}。`)
    onMade(answer.value)
  }
  const typed = (key: 'title' | 'note') => (event: Event) => {
    const { value } = event.target as HTMLInputElement
    put({ [key]: value })
    onType?.(key, value)
  }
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
