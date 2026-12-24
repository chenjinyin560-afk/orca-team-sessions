/**
 * Who may see one of this person's sessions and what they may do in it, which colleagues came by, and the way to stop
 * sharing it. The form holds only what was changed in it; the rest follows the session's record. A session that is not
 * on the server yet goes there as a job of the worker's, so the dialog can be left while that goes on.
 */
import type { Failure, Role } from '../../protocol'
import type { App } from '../acts'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { STOP_SHARING } from '../logic/offers'
import type { Rec } from '../logic/records'
import {
  askedToStop, edited, formShown, keptShared, opened, ROLES, sharingOf, stoppingShown, ticked, WHOLE_CONVERSATION, type Edits, type VisitsShown
} from '../logic/share-form'
import { ago } from '../logic/time'
import { Avatar } from '../parts/avatar'
import { Choice, Dialog, Leave, Tick } from '../parts/dialog'
import { NotRead } from '../parts/reading'
import { unread, type Read } from '../store'
import { targetOf, type Owned } from './acts'

const ROLE_NAMES = Object.entries(ROLES) as [Role, { label: string; about: string }][]

/**
 * Which colleagues may see a session that is on the server, and who came by, only its owner is told: that is read when
 * the dialog opens, and again when a session it was opened for has got there. The form begins once it is known.
 */
export function ShareDialog({ app, rec }: { app: App; rec: Rec | undefined }) {
  const { acts } = app
  const session = rec?.own ? rec as Owned : null
  const [key, id] = [session?.key ?? null, session?.id ?? null]
  /** `value`: what the session is called on the server, once this was read for it. */
  const [read, setRead] = useState<Read<string>>(unread<string>())
  const [tries, setTries] = useState(0)
  useLayoutEffect(() => {
    if (!key || !id) return undefined
    let isLate = false
    setRead({ value: null, reading: true, failure: null })
    void acts.readAccess(key).then((failure) => {
      if (!isLate) setRead({ value: failure ? null : id, reading: false, failure })
    })
    return () => { isLate = true }
  }, [key, id, tries])

  if (!session) return html`<${Dialog} title="共享" onClose=${acts.closeDialog}><div class="note plain">这个会话现在不在这台电脑的列表里。回到“我的”再点一次。</div><//>`
  if (id && read.value !== id) {
    const target = targetOf(session)
    return html`
      <${Dialog} title=${formShown(opened(target), target, [], '', undefined).title} onClose=${acts.closeDialog}>
        ${read.failure
          ? html`<${NotRead} what="共享设置" failure=${read.failure} retry=${() => setTries(tries + 1)} />`
          : html`<div class="muted small" role="status">正在读取……</div>`}
      <//>`
  }
  return html`<${Form} key=${`${session.key} ${id}`} app=${app} rec=${session} />`
}

/** What did not work out, and whether nobody knows. */
type Trouble = { what: '保存' | '停止共享'; failure: Failure }

function Form({ app: { state, acts }, rec }: { app: App; rec: Owned }) {
  const target = targetOf(rec)
  const isToStop = state.dialog?.kind === 'share' && state.dialog.toStop && target.access.visibility !== 'private'
  const [form, setForm] = useState(() => (isToStop ? askedToStop(opened(target)) : opened(target)))
  const [busy, setBusy] = useState<'' | 'saving' | 'stopping'>('')
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [changedElsewhere, setChangedElsewhere] = useState<string[]>([])
  const isOpen = useRef(true)
  useLayoutEffect(() => () => { isOpen.current = false }, [])

  const shown = formShown(form, target, state.people, state.status.value?.me?.id ?? '', sharingOf(state.jobs, target), busy === 'saving')
  const stopping = stoppingShown(form, target)
  const isLocked = busy !== '' || shown.uploading !== ''
  const { visibility, role } = shown.access
  const chosen = visibility === 'people' ? shown.colleagues.filter((one) => one.role) : []

  const change = (edits: Edits) => {
    setForm(edited(form, edits))
    setChangedElsewhere([])
    setTrouble(null)
  }
  const save = async () => {
    setBusy('saving')
    setTrouble(null)
    const sent = await acts.share(rec.key, form)
    if (!isOpen.current) return
    setBusy('')
    if (sent && 'failure' in sent) return setTrouble({ what: '保存', failure: sent.failure })
    // What was changed elsewhere has been said now; what was chosen here meanwhile stays.
    if (sent) setForm((now) => ({ ...now, seen: sent.form.seen }))
    setChangedElsewhere(sent?.changedElsewhere ?? [])
  }
  const stop = async () => {
    setBusy('stopping')
    setTrouble(null)
    const failure = await acts.stopSharing(rec.key, form)
    if (!isOpen.current) return
    setBusy('')
    if (failure) setTrouble({ what: '停止共享', failure })
  }
  const troubleNote = trouble && html`
    <div class="note danger mt12" role="alert">${trouble.failure.kind === 'unsure' ? `不确定${trouble.what}了没有` : `没有${trouble.what}`}：${trouble.failure.text}</div>`

  if (stopping) {
    return html`
      <${Dialog} title=${`停止共享：${rec.title}`} onClose=${acts.closeDialog} filled
        foot=${html`
          <button class="btn" disabled=${busy !== ''} onClick=${() => setForm(keptShared(form))}>返回</button>
          <button class="btn pri danger" disabled=${isLocked} onClick=${stop}>${busy === 'stopping' ? '正在停止…' : '停止共享'}</button>`}>
        <div>${stopping.text}</div>
        ${shown.uploading && html`<div class="small muted mt8" role="status">${shown.uploading}</div>`}
        ${stopping.purge && html`<${Tick} on=${stopping.purge.checked} title=${stopping.purge.label} about=${stopping.purge.about} onChange=${(on: boolean) => setForm(ticked(form, on))} />`}
        ${troubleNote}
      <//>`
  }
  return html`
    <${Dialog} title=${shown.title} onClose=${acts.closeDialog} filled=${Object.keys(form.edits).length > 0}
      foot=${html`
        ${shown.canStop && html`<button class="btn danger first" disabled=${isLocked} onClick=${() => setForm(askedToStop(form))}>${STOP_SHARING}</button>`}
        <${Leave} isGoingOn=${isLocked} onClose=${acts.closeDialog} />
        <button class="btn pri" disabled=${shown.button.disabled} title=${shown.why} onClick=${save}>${shown.button.text}</button>`}>
      <div class="lbl">给谁看</div>
      <div class="row gap6 wrap" role="group" aria-label="给谁看">
        <button class=${`chip big ${visibility === 'team' ? 'on' : ''}`} aria-pressed=${visibility === 'team'} disabled=${isLocked} onClick=${() => change({ visibility: 'team' })}>全团队</button>
        ${shown.colleagues.map((one) => {
          const isOn = visibility === 'people' && one.role !== null
          return html`
            <button key=${one.id} class=${`chip big ${isOn ? 'on' : ''}`} aria-pressed=${isOn} disabled=${isLocked}
              onClick=${() => change({ visibility: 'people', grants: { [one.id]: isOn ? null : one.role ?? 'view' } })}>
              <${Avatar} id=${one.id} name=${one.name} size=${18} /><span class="cut">${one.name}</span>
            </button>`
        })}
      </div>
      <div class="tiny muted mt4">
        ${visibility === 'team' ? '团队里每个人都能在“团队”里看到，也搜得到。' : shown.why}
        ${shown.colleagues.length === 0 && ' 团队里还没有别的同事。'}
      </div>
      ${visibility === 'team' && html`
        <div class="lbl">他们能做什么</div>
        <div role="radiogroup" aria-label="他们能做什么">
          ${ROLE_NAMES.map(([value, { label, about }]) => html`<${Choice} key=${value} on=${role === value} title=${label} about=${about} disabled=${isLocked} onPick=${() => change({ role: value })} />`)}
        </div>`}
      ${chosen.length > 0 && html`
        <div class="lbl">每个人能做什么</div>
        ${chosen.map((one) => html`
          <div key=${one.id} class="row gap6 mt4">
            <${Avatar} id=${one.id} name=${one.name} size=${20} /><span class="grow cut">${one.name}</span>
            <select class="input" aria-label=${`${one.name} 能做什么`} title=${ROLES[one.role!].about} value=${one.role} disabled=${isLocked}
              onChange=${(event: Event) => change({ grants: { [one.id]: (event.target as HTMLSelectElement).value as Role } })}>
              ${ROLE_NAMES.map(([value, { label }]) => html`<option key=${value} value=${value}>${label}</option>`)}
            </select>
          </div>`)}
        ${ROLE_NAMES.map(([value, { label, about }]) => html`<div key=${value} class="tiny muted mt4">${label}：${about}</div>`)}`}
      <div class="note warn mt12"><b>${WHOLE_CONVERSATION.title}</b><div>${WHOLE_CONVERSATION.text}</div></div>
      ${shown.envWarning && html`<div class="note danger mt8" role="alert"><b>${shown.envWarning.title}</b><div>${shown.envWarning.text}</div></div>`}
      ${changedElsewhere.length > 0 && html`
        <div class="note warn mt8" role="alert">
          ${changedElsewhere.map((line) => html`<div key=${line}>${line}</div>`)}
          <div class="mt4">看过了就再点一次“${shown.button.text}”，按你这里选的来。</div>
        </div>`}
      ${shown.uploading && html`<div class="small muted mt8" role="status">${shown.uploading}</div>`}
      ${shown.problem && html`<div class="note danger mt8" role="alert">${shown.problem}</div>`}
      ${troubleNote}
      ${shown.visits && html`<div class="hr"></div><${Visits} visits=${shown.visits} now=${state.now} />`}
    <//>`
}

/** Which colleagues came by, and what each did when; folded until asked for, as it may be long. */
function Visits({ visits: { title, lines }, now }: { visits: VisitsShown; now: number }) {
  const [isOpen, setOpen] = useState(false)
  if (lines.length === 0) return html`<div class="small muted">${title}</div>`
  return html`
    <button class="fold" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '▾' : '▸'} ${title}</button>
    ${isOpen && html`
      <div class="visits">
        ${lines.map(({ name, did, at }) => html`
          <div key=${`${name} ${did} ${at}`} class="row gap6 small"><span class="grow cut">${name} ${did}</span><span class="tiny muted">${ago(at, now)}</span></div>`)}
      </div>`}`
}
