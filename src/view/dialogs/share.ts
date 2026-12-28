/**
 * Who may see one of this person's sessions and what they may do in it, and the way to stop sharing it. The form holds only what was changed in it; the rest follows the session's record. A session that is not
 * on the server yet goes there as a job of the worker's, so the dialog can be left while that goes on.
 */
import type { Asking, Failure, Role } from '../../protocol'
import type { App } from '../acts'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { toldBefore } from '../logic/before-sharing'
import { notPushedWords } from '../logic/code-words'
import { STOP_SHARING } from '../logic/offers'
import type { Rec } from '../logic/records'
import {
  askedToStop, edited, FORGET, formShown, keptShared, opened, rolesFor, sharingOf, stoppingShown, type Edits
} from '../logic/share-form'
import { Avatar } from '../parts/avatar'
import { Choice, Dialog, Leave } from '../parts/dialog'
import { NotRead } from '../parts/reading'
import { Switch } from '../shell/switch'
import { unread, type Read } from '../store'
import { Section } from '../ui/form'
import { Going, Hint } from '../ui/states'
import { targetOf, type Owned } from './acts'

/**
 * Which colleagues may see a session that is on the server, only its owner is told: that is read when
 * the dialog opens, and again when a session it was opened for has got there. The form begins once it is known.
 * `isStopping`: with the question whether nobody is to see it any more.
 */
export function ShareDialog({ app, rec, isStopping = false }: { app: App; rec: Rec | undefined; isStopping?: boolean }) {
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
  const target = targetOf(session)
  // Who may see it, its list says already, but for an older server: that is on screen while it is read anew, and what is chosen meanwhile stays. Whoever saves has it read once more first (`share` in acts.ts), and to stop is the same whoever could see it.
  const isKnown = target.access.visibility !== 'people' || session.grants !== undefined
  if (id && read.value !== id && !isKnown) {
    return html`
      <${Dialog} isDrawer title=${formShown(opened(target), target, [], '', undefined).title} sub=${rec!.title} onClose=${acts.closeDialog}>
        ${read.failure
          ? html`<${NotRead} what="共享设置" failure=${read.failure} retry=${() => setTries(tries + 1)} />`
          : html`<div class="muted small" role="status">正在读取……</div>`}
      <//>`
  }
  return html`<${Form} key=${`${session.key} ${id}`} app=${app} rec=${session} isStopping=${isStopping} />`
}

/** What did not work out, and whether nobody knows. */
type Trouble = { what: string; failure: Failure }

function Form({ app, rec, isStopping }: { app: App; rec: Owned; isStopping: boolean }) {
  const { state, acts } = app
  const target = targetOf(rec)
  const roles = rolesFor(rec.agent)
  const roleNames = Object.entries(roles) as [Role, (typeof roles)[Role]][]
  const [form, setForm] = useState(() => {
    const first = opened(target, sharingOf(state.jobs, target))
    return isStopping ? askedToStop(first) : first
  })
  const [busy, setBusy] = useState<'' | 'saving' | 'stopping'>('')
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [changedElsewhere, setChangedElsewhere] = useState<string[]>([])
  const [asking, setAsking] = useState<Asking | null | undefined>(undefined)
  const [notPushed, setNotPushed] = useState('')
  const isOpen = useRef(true)
  useLayoutEffect(() => {
    void acts.readAsking(rec.own).then((said) => isOpen.current && setAsking(said))
    if (target.access.visibility === 'private') void acts.readCode(rec.own).then((said) => isOpen.current && setNotPushed(said ? notPushedWords(said) : ''))
    return () => { isOpen.current = false }
  }, [])

  const shown = formShown(form, target, state.people, state.status.value?.me?.id ?? '', sharingOf(state.jobs, target), busy === 'saving')
  const stopping = stoppingShown(form, target)
  const isLocked = busy !== '' || shown.uploading !== ''
  /** What was chosen since the dialog opened is lost with it; not what is on its way, nor what the job that failed keeps. */
  const before = useRef(form.edits)
  const isFilled = form.edits !== before.current && !isLocked
  const { visibility, role, isRead } = shown.access
  const chosen = visibility === 'people' ? shown.colleagues.filter((one) => one.role) : []
  const told = toldBefore(rec.agent, shown, asking)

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
    const failure = await acts.stopSharing(rec.key)
    if (!isOpen.current) return
    setBusy('')
    if (!failure) return
    setTrouble({ what: stopping?.name ?? STOP_SHARING, failure })
    // What was asked is about a session that nobody else sees. Shared meanwhile, it is not to be stopped by the same press.
    if (stopping?.name === FORGET) setForm(keptShared)
  }
  const troubleNote = trouble && html`
    <div class="note danger mt12" role="alert">${trouble.failure.kind === 'unsure' ? `不确定${trouble.what}了没有` : `没有${trouble.what}`}：${trouble.failure.text}</div>`

  if (stopping) {
    return html`
      <${Dialog} key="stopping" title=${stopping.name} sub=${rec.title} onClose=${acts.closeDialog} filled=${isFilled}
        foot=${html`
          <button class="btn" data-first disabled=${busy !== ''} onClick=${() => setForm(keptShared(form))}>返回</button>
          <button class="btn pri danger" disabled=${isLocked} onClick=${stop}>${busy !== 'stopping' ? stopping.name : stopping.name === FORGET ? '正在删…' : '正在停止…'}</button>`}>
        <div>${stopping.text}</div>
        <div class="note plain mt8">${stopping.stays}</div>
        ${shown.uploading && html`<div class="small muted mt8" role="status">${shown.uploading}</div>`}
        ${troubleNote}
      <//>`
  }
  return html`
    <${Dialog} key="sharing" isDrawer title=${shown.title} sub=${rec.title} onClose=${acts.closeDialog} filled=${isFilled}
      foot=${html`
        <span class="first grow small muted">${shown.why}</span>
        <${Leave} isGoingOn=${isLocked} onClose=${acts.closeDialog} />
        <button class="btn pri" disabled=${shown.button.disabled} title=${shown.why} onClick=${save}>${shown.button.text}</button>`}>
      ${shown.uploading && html`<div class="mt8"><${Going}>${shown.uploading}<//></div>`}
      <${Section} title="给谁看" about=${told.seen}>
        <div role="radiogroup" aria-label="给谁看">
          <${Choice} on=${visibility === 'team'} title="全团队" about="在“会话 → 团队”里看得到，也搜得到" disabled=${isLocked} onPick=${() => change({ visibility: 'team' })} />
          <${Choice} on=${visibility === 'people'} title="只给这几个人" about=${shown.colleagues.length === 0 ? '团队里还没有别的同事' : undefined} disabled=${isLocked || shown.colleagues.length === 0} onPick=${() => change({ visibility: 'people' })} />
        </div>
        ${visibility === 'people' && html`
          <div class="share-people" role="group" aria-label="哪几个人">
            ${shown.colleagues.map(({ id, name, role }) => html`
              <button key=${id} class=${`share-one ${role ? 'on' : ''}`} role="checkbox" aria-checked=${role !== null} disabled=${isLocked} onClick=${() => change({ grants: { [id]: role ? null : 'view' } })}>
                <span class="r sq"></span><${Avatar} id=${id} name=${name} size=${20} /><span class="cut" title=${name}>${name}</span></button>`)}
          </div>`}
      <//>
      ${(visibility === 'team' || chosen.length > 0) && html`
        <${Section} title="他们能做什么">
          ${visibility === 'team'
            ? html`<div role="radiogroup" aria-label="他们能做什么">${roleNames.map(([value, { label, about }]) => html`<${Choice} key=${value} on=${role === value} title=${label} about=${about} disabled=${isLocked} onPick=${() => change({ role: value })} />`)}</div>`
            : html`
              ${chosen.map(({ id, name, role }) => html`
                <div key=${id} class="row gap6"><${Avatar} id=${id} name=${name} size=${20} /><span class="grow cut" title=${name}>${name}</span>
                  <${Switch} small label=${`${name} 能做什么`} halves=${roleNames.map(([value, { short }]) => ({ id: value, name: short }))} value=${role} disabled=${isLocked} pick=${(value: Role) => change({ grants: { [id]: value } })} /></div>`)}
              ${roleNames.map(([value, { label, about }]) => html`<div key=${value} class="small muted">${label}：${about}</div>`)}`}
          ${shown.stillWrite.map(({ id, name }) => html`
            <div key=${id} class="row gap6"><${Avatar} id=${id} name=${name} size=${20} /><span class="grow small" title=${name}>${name} 单独准过，还能往里发话</span>
              <button class="btn sm" disabled=${isLocked} aria-label=${`不让 ${name} 再往里发话`} onClick=${() => change({ grants: { [id]: 'view' } })}>收回</button></div>`)}
          ${told.acts && html`<${Hint} tone="warn">${told.acts}<${More} lines=${told.more} /><//>`}
        <//>`}
      ${notPushed && html`<${Section} title="代码不会一起过去" about=${notPushed} />`}
      ${visibility === 'team' && acts.pagesNow().map((page) => page.onSharing(app, { rec, isRead, isLocked, setRead: (isRead) => change({ isRead }) }))}
      ${shown.canStop && html`<${Section} title=${STOP_SHARING} about="同事马上就看不到了；已经接管走的，收不回来。"><div><button class="btn sm danger" disabled=${isLocked} onClick=${() => setForm(askedToStop(form))}>${STOP_SHARING}</button></div><//>`}
      ${shown.canForget && html`<${Section} title=${FORGET} about="服务器上存着一份，内容只有你能看。"><div><button class="btn sm danger" disabled=${isLocked} onClick=${() => setForm(askedToStop(form))}>${FORGET}</button></div><//>`}
      ${changedElsewhere.length > 0 && html`
        <div class="note warn mt8" role="alert">
          ${changedElsewhere.map((line) => html`<div key=${line}>${line}</div>`)}
          <div class="mt4">看过了就再点一次“${shown.button.text}”，按你这里选的来。</div>
        </div>`}
      ${shown.problem && html`<div class="note danger mt8" role="alert">${shown.problem}</div>`}
      ${troubleNote}
    <//>`
}

/** What else there is to say of it, folded under it. */
function More({ lines }: { lines: string[] }) {
  const [isOpen, setOpen] = useState(false)
  return html`
    <button class="fold" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '▾' : '▸'} 再说细一点</button>
    ${isOpen && lines.map((line) => html`<div key=${line} class="mt4">${line}</div>`)}`
}
