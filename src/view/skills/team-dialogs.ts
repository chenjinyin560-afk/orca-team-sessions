/** The dialogs about what the team has: that something is no longer in it; and what this person is told before something that is for everybody goes onto their computers. */
import type { ShownFile, Taken, Wanted } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { Choice, Dialog } from '../parts/dialog'
import { Reading } from '../parts/reading'
import type { Own } from '../shell/page'
import { unread } from '../store'
import type { SkillsActs } from './acts'
import { Cancel, NotThere } from './dialogs'
import { FileList } from './files'
import { teamOf, type SkillsState } from './state'
import { wordFor } from './words'

type Mine = Own<SkillsState, SkillsActs>
type Given = { app: App; own: Mine; about: unknown }
const valueOf = (event: Event) => (event.target as HTMLInputElement).value

/**
 * Out of the team, by an administrator. There is one entry for it: what becomes of those who have it, is chosen here. A
 * word why goes to them and to whoever wrote it.
 */
export function TakeOff({ app, own: { state, acts }, about }: Given) {
  const { ids } = about as { ids: string[] }
  // Once it is done, they are in the list no more.
  const all = useRef([...teamOf(state, 'skill'), ...teamOf(state, 'mcp')].filter(({ id }) => ids.includes(id))).current
  const users = new Set(all.flatMap((one) => one.users.map(({ id }) => id))).size
  const [why, setWhy] = useState('')
  const [isAway, setAway] = useState(false)
  const [isGoing, setGoing] = useState(false)
  const [text, setText] = useState('')
  const [isDone, setDone] = useState(false)
  if (all.length === 0) return html`<${NotThere} app=${app} />`
  const title = all.length > 1 ? `${all.length} 个` : all[0].title
  const go = async () => {
    setGoing(true)
    const trouble = await acts.stop(all, why.trim(), isAway)
    setGoing(false)
    if (trouble) return setText(trouble)
    if (isAway) return setDone(true)
    app.acts.closeDialog()
    app.acts.closeAllBeside()
  }
  if (isDone) return html`<${GoingAway} app=${app} acts=${acts} ids=${ids} title=${title} hasServers=${all.some(({ kind }) => kind === 'mcp')} />`
  return html`
    <${Dialog} title=${`下架 ${title}？`} filled=${why.trim() !== ''} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} /><button class="btn pri danger" disabled=${!why.trim() || isGoing} onClick=${() => void go()}>${isGoing ? '正在下架…' : '下架'}</button>`}>
      ${all.length > 1 && html`<div class="mono small anywhere">${all.map((one) => one.title).join('、')}</div>`}
      ${users > 0 ? html`
        <div role="radiogroup" aria-label="装着的怎么办">
          <${Choice} on=${!isAway} title=${`装着的 ${users} 个人留着`} about="照样能用，不再更新" onPick=${() => setAway(false)} />
          <${Choice} on=${isAway} title="从他们的电脑上拿走" about="出了问题的用这个。移走不删，每个人都会收到原因" onPick=${() => setAway(true)} />
        </div>` : html`<div class="small muted">没有人装着。</div>`}
      <label class="lbl" for="skills-why">为什么下架</label>
      <input id="skills-why" class="input" value=${why} onInput=${(event: Event) => setWhy(valueOf(event))} placeholder="例如：第 2 版会清错库" />
      ${text && html`<div class="note danger mt8" role="alert">没有下架：${text}</div>`}
    <//>`
}

/** From which computers it is gone, and from which not yet: those that are connected do it at once, and say so one after the other. */
function GoingAway({ app, acts, ids, title, hasServers }: { app: App; acts: SkillsActs; ids: string[]; title: string; hasServers: boolean }) {
  const [taken, setTaken] = useState<Taken[] | null>(null)
  const isOver = taken !== null && taken.every(({ isDone }) => isDone)
  useEffect(() => {
    if (isOver) return
    const look = () => void acts.ask('skills.taken', { ids }).then((answer) => { if (answer.ok) setTaken(answer.value) })
    look()
    const looking = setInterval(look, 3_000)
    return () => clearInterval(looking)
  }, [isOver])
  const close = () => {
    app.acts.closeDialog()
    app.acts.closeAllBeside()
  }
  return html`
    <${Dialog} title=${`下架了 ${title}`} onClose=${close} foot=${html`<button class="btn pri" onClick=${close}>好了</button>`}>
      ${(taken ?? []).map(({ name, computer, isDone }, nth) => html`<div key=${nth} class="skills-checkline"><span class=${isDone ? 'okfg' : 'muted'}>${isDone ? '✓' : '○'}</span><span class="grow cut">${name} 的 ${computer}</span><span class="small muted">${isDone ? '已移走，告诉他了' : '没连上，连上就移走'}</span></div>`)}
      <div class="small muted mt8">已经开着的对话可能读过它了，请大家关掉重开。它以前做过什么，收不回来。${hasServers ? '填过的密钥请各自换掉。自己粘贴进 Orca 的，要本人去移除，他会收到通知。' : ''}</div>
    <//>`
}

/** What everybody in the team has, before the first of it is written anywhere: what it says, and where it goes. */
export function WantedByAll({ app, own }: Given) {
  const { state, acts } = own
  const all = state.skills.value?.wanted.filter(({ isFirst }) => isFirst) ?? []
  const doing = state.doing.wanted
  const go = async () => {
    await acts.agree()
    app.acts.closeDialog()
  }
  if (all.length === 0) return html`<${Dialog} title="都装好了" onClose=${app.acts.closeDialog} foot=${html`<button class="btn pri" onClick=${app.acts.closeDialog}>好了</button>`}>团队要大家都有的，你都有了。<//>`
  return html`
    <${Dialog} title=${`团队要大家都有的 ${all.length} 个`} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} name="等一会儿" /><button class="btn pri" disabled=${Boolean(doing)} onClick=${() => void go()}>${doing ?? '装上'}</button>`}>
      <div>装上以后，你的 AI 就会用它们。以后团队出了新版，只有文字的自动换；会运行东西的，每次都先给你看。</div>
      ${all.map((one) => html`<${OneWanted} key=${one.id} own=${own} one=${one} />`)}
    <//>`
}

function OneWanted({ own: { state, acts }, one: { id, kind, title, about, why, folders } }: { own: Mine; one: Wanted }) {
  const [isOpen, setOpen] = useState(false)
  const files = `team ${id}`
  useEffect(() => { if (isOpen && kind === 'skill') void acts.readFiles(files) }, [isOpen])
  return html`
    <div class="skills-doubt">
      <div class="row gap6"><div class="col grow"><b class="cut">${title}</b><span class="small anywhere">${about}</span>${why && html`<span class="small warnfg">${wordFor(kind)}，${why}：装的时候再给你看</span>`}</div>
        ${kind === 'skill' && html`<button class="btn sm" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : '看写了什么'}</button>`}</div>
      ${folders.map(({ computer, folders: at }) => html`<div key=${computer} class="tiny muted anywhere mt4">写到 ${computer} 的 ${at.join('、')}</div>`)}
      ${isOpen && html`<div class="mt4"><${Reading} read=${state.files[files] ?? unread()} what="里面的文件" retry=${() => acts.readFiles(files)}>${(shown: ShownFile[]) => html`<${FileList} files=${shown} more=${acts.moreOf({ id })} isOpen=${true} />`}<//></div>`}
    </div>`
}
