/**
 * One defect, beside the lists. First what somebody has to know and can do: its title, its status and whose turn it is,
 * and the one next step. Then what is wrong, and what was said about it. Everything else is behind a press.
 */
import { linkToChat, shortNumber } from '../../../feishu/project/links'
import type { Changeable, Comments, DefectPage, DefectRef, HistoryLine } from '../../../feishu/project/protocol'
import type { App } from '../../acts'
import { html, useLayoutEffect, useRef, useState } from '../../lib/preact-htm.mjs'
import { ago, atTime, inFull } from '../../logic/time'
import { Avatar } from '../../parts/avatar'
import { copy } from '../../parts/code'
import { Empty, NotRead } from '../../parts/reading'
import { BesideHead } from '../../shell/beside'
import { AccountCard } from '../account'
import type { ProjectActs } from './acts'
import { Change } from './change'
import { nextStep } from './defects'
import { isOfFeishu } from './failing'
import { atWorkOn } from './listing'
import { StateButton } from './moves'
import { Note } from './note'
import { NotReadLine, NotYet, ReadHere } from './not-read'
import { OwnPictures } from './own-pictures'
import { LINE, MenuButton, Severity, Shot, Spin, whoIsAt, type MenuItem } from './parts'
import { idOf, isAway, isSignedIn, refOf, unsentOn, whoIsIn, type ProjectState } from './state'
import { File, RichText } from './words'

type Given = { app: App; state: ProjectState; acts: ProjectActs }

export function DefectBeside({ app, state, acts, id }: Given & { id: string }) {
  const ref = refOf(id)
  const who = whoIsIn(state)
  useLayoutEffect(() => (who === null ? undefined : acts.opened(ref)), [id, who])
  const open = state.open && idOf(state.open.ref) === id ? state.open : null
  const page = open?.page.value ?? null
  if (page && open) return html`<${Page} key=${id} app=${app} state=${state} acts=${acts} page=${page} defect=${ref} />`
  // What its list knows of it is there at once.
  const listed = state.defects.value?.defects.find(({ number }) => number === ref.number)
  const failure = open?.page.failure
  return html`
    <${BesideHead} app=${app} title=${listed?.title ?? '缺陷'} over=${`缺陷 ${shortNumber(ref.number)}`} />
    <div class="body">
      <${NotReadLine} state=${state} acts=${acts} now=${app.state.now} />
      ${!isSignedIn(state) ? html`<${AccountCard} app=${app} project=${{ state, acts }} isOnward=${false} />`
        : failure ? failure.kind === 'no_defect' ? html`<${Empty} title="没读到这张单">可能删掉了，也可能你在飞书里没有权限看它：请管这个空间的人加上你，再打开这张单。<//>` : isOfFeishu(failure) ? html`<${NotYet} state=${state} acts=${acts} what="这张单" reading=${open.page.reading} />` : html`<${NotRead} what="这张单" failure=${failure} reading=${open.page.reading} retry=${() => acts.readDefect(ref)} />`
          : html`<div class="muted small mt8" role="status">正在读取……</div>`}
    </div>`
}

/** Who has to do with it, in one line: those who are asked for most. Of the others, and what else there is to know, on a press. */
const FIRST: [name: string, role: RegExp][] = [['修复', /修复|经办|开发|解决/], ['验证', /验证|测试/], ['产品', /产品|需求/]]

function Page({ app, state, acts, page, defect }: Given & { page: DefectPage; defect: DefectRef }) {
  const { number, title, link, isDone, waits, severity, me, group, iteration } = page
  const { now } = app.state
  const [isAll, setAll] = useState(false)
  const step = nextStep(acts, defect, page, page.handed)
  const at = atWorkOn(page.work, number)
  const isHanding = state.doing.includes(`hand ${number}`) || state.doing.includes(`go ${number}`)
  const isMine = waits.some(({ key }) => key === me.key)
  const history = state.open?.history ?? null
  const items = (): (MenuItem | null)[] => [
    group ? { label: '进群 · 这个迭代的飞书群', act: () => acts.openLink(linkToChat(group)) } : null,
    history ? { label: '收起改动记录', act: acts.hideHistory } : { label: '看改动记录', act: () => void acts.readHistory(defect) }, LINE,
    { label: '在飞书里打开', act: () => acts.openLink(link) }, { label: '复制链接', act: () => acts.copied(copy(link), '链接') }, { label: '复制单号', act: () => acts.copied(copy(number), `单号 ${number}`) }
  ]
  const named = FIRST.flatMap(([name, role]) => {
    const people = page.roles.filter((one) => role.test(one.name)).flatMap((one) => one.people)
    return people.length > 0 ? [`${name} ${people.map((one) => one.name).join('、')}`] : []
  })
  const goBack = iteration && html` · <button class="link inline" onClick=${() => { acts.openIteration({ space: defect.space, id: iteration.id, name: iteration.name }); acts.showPage('feishu', 'iterations') }}>${iteration.name}</button>`
  return html`
    <${BesideHead} app=${app} title=${title} over=${html`<span title=${number}>缺陷 ${shortNumber(number)}</span>${goBack}`} actions=${html`<${MenuButton} label="更多操作" items=${items} />`}>
      <div class="row gap6 mt8">
        <${StateButton} state=${state} acts=${acts} page=${page} />
        <span class="small muted grow cut">${!isDone && waits.length > 0 && html`等 <b class="fg">${waits.map(({ key, name }) => (key === me.key ? '你' : name)).join('、')}</b>${severity && ' · '}`}<${Severity} name=${severity} /></span>
        ${step && html`<button class=${`btn ${isMine || waits.length === 0 ? 'pri' : ''}`} disabled=${isHanding} onClick=${step.act}>${isHanding ? '正在准备…' : step.name}</button>`}
      </div>
      ${page.handed?.boxId ? html`<div class="small muted mt4">框里备好了，还没发</div>` : at && html`<div class="small muted mt4">${whoIsAt(at)}${at.sharedId && !at.isMine && html` · <button class="link inline" onClick=${() => acts.openSession(at.sharedId!)}>去看</button>`}</div>`}
    <//>
    <div class="body">
      <${NotReadLine} state=${state} acts=${acts} now=${now} />
      <button class="fold" aria-expanded=${isAll} onClick=${() => setAll(!isAll)}>${isAll ? '▾' : '▸'} ${named.join(' · ') || '谁在做、环境和版本'}</button>
      ${isAll && html`<${AllFacts} page=${page} now=${now} acts=${acts} isAway=${isAway(state)} />`}
      ${page.canEdit && html`<${Note} state=${state} acts=${acts} page=${page} defect=${defect} now=${now} />`}
      ${page.files.length > 0 && html`<div class="sec">附件<span class="n">${page.files.length}</span></div><div class="inset">${page.files.map((file) => html`<${File} key=${file.address} acts=${acts} refTo=${defect} file=${file} link=${link} />`)}</div>`}
      <${Talk} state=${state} acts=${acts} defect=${defect} link=${link} now=${now} />
      ${history && html`<${History} state=${state} read=${history} acts=${acts} defect=${defect} now=${now} />`}
    </div>
    <${CommentBox} state=${state} acts=${acts} page=${page} defect=${defect} />`
}

/** What nobody filled in is not there, but for what can be filled in here. */
function AllFacts({ page, now, acts, isAway: isStill }: { page: DefectPage; now: number; acts: ProjectActs; isAway: boolean }) {
  const [what, setWhat] = useState<Changeable | null>(null)
  const can = (one: Changeable) => (page.can.includes(one) ? one : undefined)
  const rows: [name: string, value: string, what?: Changeable][] = [
    ...page.roles.map((role): [string, string, Changeable?] => [role.name, role.people.map((one) => one.name).join('、'), role.isFixer && can('fixer')]),
    ['严重程度', page.severity, can('severity')], ['优先级', page.priority, can('priority')], ...page.facts.map(({ name, value }): [string, string] => [name, value]),
    ['退回', page.sentBack > 0 ? `${page.sentBack} 次` : ''], ['更新', ago(page.updatedAt, now)]
  ]
  return html`
    <div class="kv inset mt4">${rows.filter(([, value, one]) => value || one).flatMap(([name, value, one]) => [
      html`<span key=${name}>${name}</span>`,
      html`<span key=${`${name} is`} class="anywhere">${value || html`<span class="muted">没有填</span>`}${one && html` <button class="link inline" aria-label=${`改${name}`} disabled=${isStill} onClick=${() => setWhat(what === one ? null : one)}>改</button>`}</span>`
    ])}</div>
    ${what && html`<div class="inset mt4"><${Change} key=${what} acts=${acts} page=${page} what=${what} close=${() => setWhat(null)} /></div>`}
    <div class="tiny muted mt4 inset">别的在飞书里改，打开的办法在右上角 ⋯ 里。</div>`
}

function Talk({ state, acts, defect, link, now }: { state: ProjectState; acts: ProjectActs; defect: DefectRef; link: string; now: number }) {
  const read = state.open!.comments
  const count = read.value?.comments.length ?? 0
  return html`
    <div class="sec">评论${count > 0 && html`<span class="n">${count}</span>`}</div>
    <${ReadHere} state=${state} acts=${acts} read=${read} what="评论" retry=${() => acts.readComments(defect)}>${({ comments, more }: Comments) => html`
      ${more && html`<div class="tiny muted inset">更早的评论在飞书里。<button class="link inline" onClick=${() => acts.openLink(link)}>去看</button></div>`}
      ${comments.length === 0 && html`<div class="small muted inset">还没有评论，在下面写第一条。</div>`}
      ${comments.map(({ id, by, at, text, file }) => html`
        <div class="feishu-comment" key=${id}>
          <${Avatar} id=${by.key} name=${by.name} size=${24} />
          <div class="col grow">
            <div class="row gap6"><b>${by.name}</b><span class="tiny muted" title=${inFull(at)}>${atTime(at, now)}</span><span class="grow"></span><button class="link small feishu-reply" onClick=${() => { acts.speakTo(defect, by, true); focusBox() }}>回复</button></div>
            <${RichText} acts=${acts} refTo=${defect} text=${text} />
            ${file && html`<${File} acts=${acts} refTo=${defect} file=${file} link=${link} />`}
          </div>
        </div>`)}`}<//>`
}

const focusBox = () => setTimeout(() => {
  const box = document.querySelector<HTMLTextAreaElement>('.right .feishu-say')
  box?.focus()
  box?.setSelectionRange(box.value.length, box.value.length)
}, 0)

function History({ state, read, acts, defect, now }: { state: ProjectState; read: NonNullable<ProjectState['open']>['history'] & object; acts: ProjectActs; defect: DefectRef; now: number }) {
  const place = useRef<HTMLElement | null>(null)
  // It was asked for in a menu above: whoever did looks for it.
  useLayoutEffect(() => place.current?.scrollIntoView({ block: 'nearest' }), [read.value === null])
  return html`
    <div class="sec" ref=${place}>改动记录<span class="grow"></span><button class="btn sm ghost" onClick=${acts.hideHistory}>收起</button></div>
    <${ReadHere} state=${state} acts=${acts} read=${read} what="改动记录" retry=${() => acts.readHistory(defect)}>${(lines: HistoryLine[]) => html`
      ${lines.map(({ at, by, text }, index) => html`<div class="row gap6 small logline" key=${`${at} ${index}`}><span class="grow anywhere">${by?.name ?? '自动规则'} ${text}</span><span class="tiny muted noshrink" title=${inFull(at)}>${atTime(at, now)}</span></div>`)}
      <div class="tiny muted mt4 inset">程序自动填的不列。</div>`}<//>`
}

/** Goes to Feishu in this person's name: they have it before their eyes, all of it, when they send it. */
function CommentBox({ state, acts, page, defect }: { state: ProjectState; acts: ProjectActs; page: DefectPage; defect: DefectRef }) {
  const { number } = defect
  const [isNaming, setNaming] = useState(false)
  const { text, pictures } = unsentOn(state, number)
  const isSending = state.doing.includes(`say ${number}`)
  const isBringing = state.doing.includes(`picture ${number}`)
  const canSend = (text.trim() !== '' || pictures.length > 0) && !isSending && !isBringing
  const chooser = useRef<HTMLInputElement | null>(null)
  const problem = state.notSaid[number]
  const spoken = state.open?.comments.value?.comments.map(({ by }) => by) ?? []
  const people = [...new Map([...page.waits, ...page.roles.flatMap((role) => role.people), ...spoken].map((one) => [one.key, one])).values()].filter(({ key }) => key !== page.me.key)
  const send = () => { if (canSend) void acts.say(defect) }
  const put = (files: Iterable<File> | null | undefined) => {
    const those = [...files ?? []]
    if (those.length > 0) void acts.addPictures(defect, those)
  }
  /** Words that were copied together with a picture of them, as from a table, are words. */
  const onPaste = (event: ClipboardEvent) => {
    const images = [...event.clipboardData?.files ?? []].filter(({ type }) => type.startsWith('image/'))
    if (images.length === 0 || event.clipboardData?.getData('text/plain').trim()) return
    event.preventDefault()
    put(images)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.isComposing) return
    event.preventDefault()
    send()
  }
  return html`
    <div class="foot">
      ${problem && ('clean' in problem
        ? html`<div class="note warn" role="alert"><b>还没有写上去：里面像是有 ${problem.removed} 处密码。</b>单子上谁都看得到。
          <div class="row gap6 mt4 wrap"><button class="btn sm" onClick=${() => acts.takeOut(defect)}>去掉它们，我再看一眼</button><button class="btn sm ghost" disabled=${isSending} onClick=${() => acts.say(defect, true)}>不是密码，照原样写上去</button></div></div>`
        : html`<div class=${`note ${problem.failure.kind === 'unsure' ? 'warn' : 'danger'}`} role="alert"><b>${problem.failure.kind === 'unsure' ? '不知道写上去没有。' : '没有写上去。'}</b>${problem.failure.text}。${problem.failure.kind === 'unsure' ? '先看一眼上面的评论，没有再写一次。' : '写的还在下面，可以再点一次。'}${pictures.length > 0 && html` <button class="link" onClick=${() => acts.openLink(page.link)}>在飞书里打开这张单，到那里放图</button>`}</div>`)}
      ${isNaming && html`<div class="row gap6 wrap">${people.map((one) => html`<button key=${one.key} class="chip big" onClick=${() => { acts.speakTo(defect, one); setNaming(false); focusBox() }}>${one.name}</button>`)}${people.length === 0 && html`<span class="tiny muted">单子上没有别人</span>`}</div>`}
      <textarea class="input msg feishu-say" rows="2" aria-label="写评论" placeholder="写评论，能贴图……" value=${text} disabled=${isSending} onInput=${(event: Event) => acts.type(defect, (event.target as HTMLTextAreaElement).value)} onKeyDown=${onKey} onPaste=${onPaste}></textarea>
      ${pictures.length > 0 && html`<${OwnPictures} acts=${acts} defect=${defect} pictures=${pictures} isSending=${isSending} />`}
      ${isBringing && html`<div class="row gap6 tiny muted" role="status"><${Spin} />正在放图……</div>`}
      <input type="file" accept="image/*" multiple hidden ref=${chooser} onChange=${(event: Event) => { const field = event.target as HTMLInputElement; put(field.files); field.value = '' }} />
      <div class="row gap6">
        <button class="icon" title="@ 人，飞书会通知他" aria-label="@ 人" aria-expanded=${isNaming} onClick=${() => setNaming(!isNaming)}>@</button>
        <button class="icon" title="放图，也能直接粘贴" aria-label="放图" disabled=${isSending || isBringing} onClick=${() => chooser.current?.click()}><${Shot} /></button>
        <span class="tiny muted grow hint">以 ${page.me.name} 的名义写在飞书的单子上</span>
        <button class="btn pri sm" disabled=${!canSend} onClick=${send}>${isSending ? '正在写…' : '写上去'}</button>
      </div>
    </div>`
}
