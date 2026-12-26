/**
 * One defect, beside the lists. First what somebody has to know and can do: its title, its status, who repairs it and who
 * found it. Then what is wrong, and what was said about it. Everything else is behind a press.
 */
import { linkToChat } from '../../../feishu/project/links'
import type { Changeable, Comment, Comments, DefectPage, DefectRef, History, InFeishu } from '../../../feishu/project/protocol'
import type { App } from '../../acts'
import { html, useLayoutEffect, useRef, useState, type Child } from '../../lib/preact-htm.mjs'
import { ago, atTime, inFull } from '../../logic/time'
import { Avatar } from '../../parts/avatar'
import { copy } from '../../parts/code'
import { Empty, NotRead } from '../../parts/reading'
import { BesideHead } from '../../shell/beside'
import { SignInHere } from '../account'
import type { ProjectActs } from './acts'
import { Change } from './change'
import { isOfFeishu } from './failing'
import { atWorkOn } from './listing'
import { StateButton } from './moves'
import { Note } from './note'
import { Missed, NotReadLine, ReadHere, WhenRead } from './not-read'
import { OwnPictures } from './own-pictures'
import { Down, LINE, MenuButton, namesOf, Priority, Shot, Spin, whoIsAt, type MenuItem } from './parts'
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
    <${BesideHead} app=${app} title=${`缺陷 ${ref.number}`} />
    <div class="body">
      <${NotReadLine} state=${state} acts=${acts} now=${app.state.now} />
      ${listed && html`<h3 class="feishu-title">${listed.title}</h3>`}
      ${!isSignedIn(state) ? html`<${SignInHere} app=${app} project=${{ state, acts }} />`
        : failure ? failure.kind === 'no_defect' ? html`<${Empty} title="没读到这张单">可能删掉了，也可能你在飞书里没有权限看它：请管这个空间的人加上你，再打开这张单。<//>` : isOfFeishu(failure) ? html`<${Missed} state=${state} acts=${acts} read=${open.page} what="这张单" retry=${() => acts.readDefect(ref)} />` : html`<${NotRead} what="这张单" failure=${failure} reading=${open.page.reading} retry=${() => acts.readDefect(ref)} />`
          : html`<div class="muted small mt8" role="status">正在读取……</div>`}
    </div>`
}

function Page({ app, state, acts, page, defect }: Given & { page: DefectPage; defect: DefectRef }) {
  const { number, title, link, iteration } = page
  const { chat: group, failure: noGroup } = (iteration && state.groups[iteration.id]) ?? {}
  const read = state.open!.page
  const { now } = app.state
  const space = state.iterations.value?.spaces.find(({ key }) => key === defect.space)?.name
  const history = state.open?.history ?? null
  const items = (): (MenuItem | null)[] => [
    group ? { label: '进群 · 这个迭代的飞书群', act: () => acts.openLink(linkToChat(group)) } : noGroup ? { label: '没读到这个迭代的飞书群，再读一次', act: () => void acts.readGroup({ space: defect.space, iteration: iteration!.id }) } : null,
    history ? { label: '收起改动记录', act: acts.hideHistory } : { label: '看改动记录', act: () => void acts.readHistory(defect) }, LINE,
    { label: '在飞书里打开', act: () => acts.openLink(link) }, { label: '复制链接', act: () => acts.copied(copy(link), '链接') }, { label: '复制单号', act: () => acts.copied(copy(number), `单号 ${number}`) }
  ]
  const where = html`${space}${space && iteration && ' · '}${iteration && html`<button class="link inline" onClick=${() => acts.showIn({ space: defect.space, ...iteration })}>${iteration.name}</button>`}`
  return html`
    <${BesideHead} app=${app} title=${`缺陷 ${number}`} sub=${where} more=${html`<${MenuButton} label="更多操作" items=${items} />`} />
    <div class="body">
      <${NotReadLine} state=${state} acts=${acts} now=${now} since=${page.at} />
      <h3 class="feishu-title">${title}</h3>
      <${WhenRead} read=${read} at=${page.at} now=${now} isQuiet />
      <${Missed} state=${state} acts=${acts} read=${read} what="这张单" retry=${() => acts.readDefect(defect)} />
      <${Facts} state=${state} acts=${acts} page=${page} now=${now} />
      ${page.canEdit && html`<${Note} state=${state} acts=${acts} page=${page} defect=${defect} now=${now} />`}
      ${page.files.length > 0 && html`<div class="sec">附件<span class="n">${page.files.length}</span></div><div class="inset">${page.files.map((file) => html`<${File} key=${file.address} acts=${acts} refTo=${defect} file=${file} link=${link} />`)}</div>`}
      <${Talk} state=${state} acts=${acts} defect=${defect} link=${link} now=${now} />
      ${history && html`<${HistoryOf} state=${state} read=${history} acts=${acts} defect=${defect} now=${now} />`}
    </div>
    <${CommentBox} state=${state} acts=${acts} page=${page} defect=${defect} />`
}

type Fact = { name: string; value: Child; what?: Changeable }
const Someone = ({ people }: { people: InFeishu[] }) => people.length > 0 && html`<span class="row gap6"><${Avatar} id=${people[0].key} name=${people[0].name} size=${18} />${namesOf(people)}</span>`

/** What nobody filled in is not there, but for what can be filled in here. */
function Facts({ state, acts, page, now }: { state: ProjectState; acts: ProjectActs; page: DefectPage; now: number }) {
  const [what, setWhat] = useState<Changeable | null>(null)
  const [isAll, setAll] = useState(false)
  const { roles, waits, me, isDone } = page
  const at = atWorkOn(state.work.those, page.number)
  const can = (one: Changeable) => (page.can.includes(one) ? one : undefined)
  const fixer = roles.find(({ isFixer }) => isFixer)
  const finder = roles.find(({ name }) => /报告人|提出人|创建者/.test(name))
  // In whose hands it is where that is not whoever repairs it, as while it is tried.
  const isOther = !isDone && waits.length > 0 && waits.map(({ key }) => key).join() !== fixer?.people.map(({ key }) => key).join()
  const first: Fact[] = [
    { name: '处理人', value: fixer && Someone(fixer), what: can('fixer') }, { name: '优先级', value: html`<${Priority} name=${page.priority} />`, what: can('priority') },
    { name: '严重程度', value: html`<${Priority} name=${page.severity} />`, what: can('severity') }, { name: '提出人', value: finder && Someone(finder) }
  ]
  const isFilled: Record<string, boolean> = { 优先级: page.priority !== '', 严重程度: page.severity !== '', 处理人: Boolean(fixer?.people.length), 提出人: Boolean(finder?.people.length) }
  const rest: Fact[] = [
    ...roles.filter((role) => role !== fixer && role !== finder && role.people.length > 0).map(({ name, people }) => ({ name, value: namesOf(people) })), ...page.facts.filter(({ value }) => value),
    ...(page.sentBack > 0 ? [{ name: '退回', value: `${page.sentBack} 次` }] : []), { name: '更新', value: ago(page.updatedAt, now) }
  ]
  return html`
    <div class="feishu-facts-box"><dl class="feishu-facts">
      <div><dt>状态</dt><dd><${StateButton} state=${state} acts=${acts} page=${page} />${isOther && html`<span class="small muted">等 ${waits.map(({ key, name }) => (key === me.key ? '你' : name)).join('、')}</span>`}</dd></div>
      ${first.filter(({ name, what }) => isFilled[name] || what).map((one) => {
        const value = isFilled[one.name] ? one.value : html`<span class="muted">没有填</span>`
        return html`<div key=${one.name}><dt>${one.name}</dt><dd>${one.what
          ? html`<button class="feishu-value" title=${`改${one.name}`} aria-label=${`改${one.name}`} aria-expanded=${what === one.what} disabled=${isAway(state)} onClick=${() => setWhat(what === one.what ? null : one.what!)}>${value}<${Down} /></button>`
          : html`<span class="feishu-value">${value}</span>`}</dd></div>`
      })}
    </dl></div>
    ${what && html`<${Change} key=${what} acts=${acts} page=${page} what=${what} close=${() => setWhat(null)} />`}
    ${at && html`<div class="small muted mt8">${whoIsAt(at)}${at.sharedId && !at.isMine && html` · <button class="link inline" onClick=${() => acts.openSession(at.sharedId!)}>去看</button>`}</div>`}
    <button class="feishu-value small muted" title=${rest.map(({ name }) => name).join('、')} aria-expanded=${isAll} onClick=${() => setAll(!isAll)}>${isAll ? '收起' : `另外 ${rest.length} 项`}<${Down} /></button>
    ${isAll && html`<div class="kv">${rest.flatMap(({ name, value }) => [html`<span key=${name}>${name}</span>`, html`<span key=${`${name} is`} class="anywhere">${value}</span>`])}</div><div class="tiny muted mt4">别的在飞书里改，打开的办法在右上角 ⋯ 里。</div>`}`
}

/** What whoever wrote a comment is called; '' while nobody knows it. */
const calledIn = ({ open }: ProjectState, { key, name }: InFeishu): string => name || (open?.names.value?.[key] ?? '')

function Talk({ state, acts, defect, link, now }: { state: ProjectState; acts: ProjectActs; defect: DefectRef; link: string; now: number }) {
  const { comments: read, names } = state.open!
  const count = read.value?.comments.length ?? 0
  return html`
    <div class="sec">评论${count > 0 && html`<span class="n">${count}</span>`}<${WhenRead} read=${read} at=${read.value?.at} now=${now} isQuiet /></div>
    ${read.value?.comments.some(({ by }) => !calledIn(state, by)) && html`<${Missed} state=${state} acts=${acts} read=${{ ...names, value: null }} what="写评论的人叫什么" retry=${() => acts.readNames(defect)} />`}
    <${ReadHere} state=${state} acts=${acts} read=${read} what="评论" retry=${() => acts.readComments(defect)}>${({ comments, more }: Comments) => html`
      ${more && html`<div class="tiny muted inset">更早的评论在飞书里。<button class="link inline" onClick=${() => acts.openLink(link)}>去看</button></div>`}
      ${comments.length === 0 && html`<div class="small muted inset">还没有评论，在下面写第一条。</div>`}
      ${comments.map((one) => html`<${OneSaid} key=${one.id} acts=${acts} defect=${defect} link=${link} now=${now} said=${one} by=${{ ...one.by, name: calledIn(state, one.by) }} />`)}`}<//>`
}

/** Whoever cannot be named yet cannot be spoken to either: Feishu is told by the name. */
function OneSaid({ acts, defect, link, now, said: { at, text, file }, by }: { acts: ProjectActs; defect: DefectRef; link: string; now: number; said: Comment; by: InFeishu }) {
  return html`
    <div class="feishu-comment">
      <${Avatar} id=${by.key} name=${by.name || '？'} size=${24} />
      <div class="col grow">
        <div class="row gap6">${by.name ? html`<b>${by.name}</b>` : html`<span class="muted">名字还没读到</span>`}<span class="tiny muted noshrink" title=${inFull(at)}>${atTime(at, now)}</span><span class="grow"></span>${by.name && html`<button class="link small noshrink feishu-reply" onClick=${() => { acts.speakTo(defect, by, true); focusBox() }}>回复</button>`}</div>
        <${RichText} acts=${acts} refTo=${defect} text=${text} />
        ${file && html`<${File} acts=${acts} refTo=${defect} file=${file} link=${link} />`}
      </div>
    </div>`
}

const focusBox = () => setTimeout(() => {
  const box = document.querySelector<HTMLTextAreaElement>('.right .feishu-say textarea')
  box?.focus()
  box?.setSelectionRange(box.value.length, box.value.length)
}, 0)

function HistoryOf({ state, read, acts, defect, now }: { state: ProjectState; read: NonNullable<ProjectState['open']>['history'] & object; acts: ProjectActs; defect: DefectRef; now: number }) {
  const place = useRef<HTMLElement | null>(null)
  // It was asked for in a menu above: whoever did looks for it.
  useLayoutEffect(() => place.current?.scrollIntoView({ block: 'start' }), [read.value === null])
  return html`
    <div class="sec" ref=${place}>改动记录<span class="grow"></span><button class="btn sm ghost" onClick=${acts.hideHistory}>收起</button></div>
    <${ReadHere} state=${state} acts=${acts} read=${read} what="改动记录" retry=${() => acts.readHistory(defect)}>${({ lines, more }: History) => html`
      ${lines.map(({ at, by, text }, index) => html`<div class="row gap6 small logline" key=${`${at} ${index}`}><span class="grow anywhere">${by?.name ?? '自动规则'} ${text}</span><span class="tiny muted noshrink" title=${inFull(at)}>${atTime(at, now)}</span></div>`)}
      <div class="tiny muted mt4 inset">程序自动填的不列。${more && '改动太多，最近的没有列全，到飞书里看。'}</div>`}<//>`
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
  const spoken = (state.open?.comments.value?.comments ?? []).map(({ by }) => ({ ...by, name: calledIn(state, by) })).filter(({ name }) => name)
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
    <div class="feishu-say feishu-dock">
      ${problem && ('clean' in problem
        ? html`<div class="note warn" role="alert"><b>还没有发表：里面像是有 ${problem.removed} 处密码。</b>单子上谁都看得到。
          <div class="row gap6 mt4 wrap"><button class="btn sm" onClick=${() => acts.takeOut(defect)}>去掉它们，我再看一眼</button><button class="btn sm ghost" disabled=${isSending} onClick=${() => acts.say(defect, true)}>不是密码，照原样发表</button></div></div>`
        : html`<div class=${`note ${problem.failure.kind === 'unsure' ? 'warn' : 'danger'}`} role="alert"><b>${problem.failure.kind === 'unsure' ? '不知道发表了没有。' : '没有发表。'}</b>${problem.failure.text}。${problem.failure.kind === 'unsure' ? '先看一眼上面的评论，没有再写一次。' : '写的还在下面，可以再点一次。'}${pictures.length > 0 && html` <button class="link" onClick=${() => acts.openLink(page.link)}>在飞书里打开这张单，到那里放图</button>`}</div>`)}
      ${isNaming && html`<div class="row gap6 wrap">${people.map((one) => html`<button key=${one.key} class="chip big" onClick=${() => { acts.speakTo(defect, one); setNaming(false); focusBox() }}>${one.name}</button>`)}${people.length === 0 && html`<span class="tiny muted">单子上没有别人</span>`}</div>`}
      <textarea class="input" rows="2" aria-label="写评论" placeholder="写评论，能贴图…" value=${text} disabled=${isSending} onInput=${(event: Event) => acts.type(defect, (event.target as HTMLTextAreaElement).value)} onKeyDown=${onKey} onPaste=${onPaste}></textarea>
      ${pictures.length > 0 && html`<${OwnPictures} acts=${acts} defect=${defect} pictures=${pictures} isSending=${isSending} />`}
      ${isBringing && html`<div class="row gap6 tiny muted" role="status"><${Spin} />正在放图……</div>`}
      <input type="file" accept="image/*" multiple hidden ref=${chooser} onChange=${(event: Event) => { const field = event.target as HTMLInputElement; put(field.files); field.value = '' }} />
      <div class="row gap6">
        <button class="btn pri sm" disabled=${!canSend} onClick=${send}>${isSending ? '正在发表…' : '发表'}</button>
        <button class="icon" title="@ 人，飞书会通知他" aria-label="@ 人" aria-expanded=${isNaming} onClick=${() => setNaming(!isNaming)}>@</button>
        <button class="icon" title="放图，也能直接粘贴" aria-label="放图" disabled=${isSending || isBringing} onClick=${() => chooser.current?.click()}><${Shot} /></button>
        <span class="tiny muted grow">以 ${page.me.name} 的名义发到飞书</span>
      </div>
    </div>`
}
