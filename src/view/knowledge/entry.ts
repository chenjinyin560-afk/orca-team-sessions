/** One entry, beside the lists: what it says, what can be done with it, what came of it, where it is from, and every change of it. */
import type { EntryChange, EntryDetail, KnowledgePage } from '../../knowledge/protocol'
import { LINE, MenuButton, type MenuItem } from '../feishu/project/parts'
import { html, useState } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { Avatar } from '../parts/avatar'
import { NotDone } from '../parts/not-done'
import { NotRead, Reading } from '../parts/reading'
import { pressed } from '../parts/rows'
import { BesideHead } from '../shell/beside'
import { isDoing } from './acts'
import { Difference, Editing, RootItem, Tried } from './cards'
import { countWords } from './lists'
import { isAdmin, LastDone, Places, Rule, StateTag, Why, type Given, type OwnHere } from './parts'
import { isFound } from './publishing'
import { nameOfRepository } from './words'

export function EntryBeside({ app, own, id }: Given & { id: number }) {
  const { state, acts } = own
  const known = state.entry.id === id ? state.entry : null
  // What the list knows of it is there at once.
  const entry = known?.value ?? state.page.value?.entries.find((one) => one.id === id)
  if (!entry) {
    return html`<${BesideHead} app=${app} title=${`第 ${id} 条`} /><div class="body">${known?.failure ? html`<${NotRead} what="这一条" failure=${known.failure} reading=${known.reading} retry=${() => acts.readEntry(id)} />` : html`<div class="muted small mt8" role="status">正在读取……</div>`}</div>`
  }
  const mayDecide = isAdmin(app)
  const items = (): (MenuItem | false)[] => [
    { label: mayDecide ? '改' : '提个改法', act: () => acts.beginEdit(`entry ${id}`, entry, entry.rev) },
    entry.state === 'on' && { label: mayDecide ? '它不对，先停用' : '它不对', act: () => void acts.sayWrong(entry) },
    entry.state === 'on' && { label: '它有用', act: () => void acts.useful(id) }, LINE,
    { label: mayDecide ? '撤下' : '提议撤下', danger: true, act: () => void acts.withdraw(entry) }
  ]
  const sub = html`<${StateTag} entry=${entry} /><span class="title">${nameOfRepository(entry.repository)}${entry.kind && ` · ${entry.kind}`} · ${entry.state === 'no' ? '已经撤下' : `${entry.by.name} 发布的`} · #${id}</span>`
  return html`
    <${BesideHead} app=${app} title=${entry.when} sub=${sub} actions=${entry.state !== 'no' && html`<${MenuButton} label="更多" items=${items} />`} />
    <div class="body">
      <${LastDone} app=${app} own=${own} /><${Why} own=${own} />
      <${Reading} read=${state.page} what="知识" retry=${acts.readPage}>${(page: KnowledgePage) => html`<${Whole} app=${app} own=${own} page=${page} entry=${entry as EntryDetail} />`}<//>
    </div>`
}

/** `entry` has what only this page reads (`said`, `seen`, `history`) a moment after the rest. */
function Whole({ app, own, page, entry }: Given & { page: KnowledgePage; entry: EntryDetail }) {
  const { state, acts } = own
  const [isSkill, setSkill] = useState(false)
  const { id, trial, places, history, why, by, origin } = entry
  const name = `entry ${id}`
  const change = page.proposals.find((one) => one.entries.includes(id))
  const root = page.roots.find(({ entryId }) => entryId === id)
  const isOut = entry.state === 'no'
  return html`
    ${state.editing?.key === name ? html`<${Editing} app=${app} own=${own} page=${page} name=${name} hasMore />` : html`<${Rule} entry=${entry} /><${NotDone} what="没有做成" failure=${state.failed[name]} />`}
    <${Tried} entry=${entry} />
    ${entry.state === 'cured' && html`<div class="note ok mt8">根治了，没有再出现，AI 不再查到它。</div>`}
    ${(entry.state === 'weak' || entry.doubt) && html`
      <div class="note warn mt8">${entry.state === 'weak' ? html`<b>先停用了，AI 查不到它。</b>${entry.wrong?.by?.name ?? '有人'} 说它不对${entry.wrong?.why && `：${entry.wrong.why}`}` : html`${entry.doubt!.name} 说它不对${entry.doubt!.why && `：${entry.doubt!.why}`}。AI 查到它时会看到这句话。`}
        ${isAdmin(app) && html`<div class="mt4"><button class="btn sm" onClick=${() => acts.holds(id)}>${entry.state === 'weak' ? '还对，接着用' : '它没有错'}</button></div>`}</div>`}
    ${change ? html`<div class="sec">有人要改它</div><${Difference} app=${app} own=${own} page=${page} one=${change} />${isFound(change) && isAdmin(app) && html`<button class="link small mt4" onClick=${() => acts.showPage('todo')}>去和整理出来的一起发布</button>`}` : !isOut && html`
      <div class="knowledge-fours mt12">
        <button class="btn pri" onClick=${() => acts.use(entry)}>用到会话里</button>
        <button class="btn" disabled=${trial?.state === 'going'} onClick=${() => acts.tryOut(entry)}>${trial?.state === 'going' ? '正在查…' : '照这条查一遍'}</button>
        <button class="btn" aria-expanded=${isSkill} onClick=${() => setSkill(!isSkill)}>做成技能</button>
        <button class="btn" disabled=${root !== undefined || isDoing(state, name)} title=${root && '已经在下面了'} onClick=${() => acts.cureEntry(entry)}>根治</button>
      </div>`}
    ${isSkill && html`<${Skill} own=${own} entry=${entry} onClose=${() => setSkill(false)} />`}
    ${root && html`<div class="sec">同一个坑还在踩</div><${RootItem} app=${app} own=${own} root=${root} isFirst />`}
    ${entry.said && html`<${Came} own=${own} entry=${entry} now=${app.state.now} />`}
    <div class="sec">从哪里来</div>
    ${why && html`<div class="small inset anywhere">${why}</div>`}
    ${places.length > 0 ? html`<div class="inset"><${Places} places=${places} onOpen=${acts.openSession} most=${5} /></div>${places.every(({ sessionId }) => sessionId === null) && html`<div class="small muted inset">${origin === 'hand' ? '' : '出自的会话已经不在了，或者不再共享。'}</div>`}`
      : html`<div class="small muted inset">${by.name} ${origin === 'chat' ? '让自己的 AI 写的' : '自己写的'}。</div>`}
    ${history && html`<div class="sec">改过什么</div>${history.map((one, nth) => html`<${Changed} key=${one.id} app=${app} own=${own} entry=${entry} one=${one} isNow=${nth === 0} />`)}`}`
}

/** Whether it is of any use: how often it was looked up, and what was said of it. */
function Came({ own: { acts }, entry: { counts, said, seen }, now }: { own: OwnHere; entry: EntryDetail; now: number }) {
  const HOW = { helped: { name: '成了', tone: 'ok' }, wrong: { name: '还是不对', tone: 'warn' } }
  return html`
    <div class="sec">用下来怎么样</div>
    <div class="small inset">${countWords(counts) ? `最近 30 天：${countWords(counts)}。` : '最近 30 天还没有会话来查过。'}</div>
    ${said.map(({ how, by, why, at }, nth) => html`<div key=${nth} class="small muted inset anywhere">${by} 说它${how === 'useful' ? '有用' : '不对'}${why && `：${why}`}（${atTime(at, now)}）</div>`)}
    ${seen.filter(({ sessionId }) => sessionId).map(({ sessionId, title, owner, ownerId, how }, nth) => html`
      <div key=${sessionId} class=${`item tight ${nth === 0 ? 'first' : ''}`} ...${pressed(() => acts.openSession(sessionId!))}><${Avatar} id=${ownerId} name=${owner} size=${20} /><span class="cut grow">${title}</span><span class=${`knowledge-tag ${HOW[how].tone}`}>${HOW[how].name}</span></div>`)}`
}

/** One change of it. What it said then is there on a press; once it was blacked out, only that there was a change. */
function Changed({ app, own: { state, acts }, entry, one, isNow }: Given & { entry: EntryDetail; one: EntryChange; isNow: boolean }) {
  const [isOpen, setOpen] = useState(false)
  const [isAsking, setAsking] = useState(false)
  const { id, name, userId, at, words, black } = one
  const now = app.state.now
  const isSame = one.when === entry.when && one.do === entry.do && one.good === entry.good
  const mayBlack = isAdmin(app)
  return html`
    <div class="item plain">
      <${Avatar} id=${userId} name=${name} size=${20} />
      <div class="col grow">
        <div class="small anywhere">${name} ${words}</div><div class="tiny muted">${atTime(at, now)} · 第 ${one.version} 版</div>
        ${black && html`<div class="small muted">写的是什么，${black.by} 在${atTime(black.at, now)}涂掉了。</div>`}
        ${isOpen && html`<${Rule} entry=${one} />
          ${!isSame && mayBlack && !isAsking && html`<div class="mt4"><button class="link tiny" onClick=${() => setAsking(true)}>里面有不该写的，涂掉</button></div>`}
          ${isAsking && html`<div class="note danger mt8" role="alert">涂掉以后，谁都看不到那时写的是什么，抄过它的地方也一起涂掉，找不回来。技能的目录里有这一句的，马上换成新的一版。谁、什么时候改的还留着。
            <div class="row gap6 mt4"><button class="btn sm pri danger" disabled=${isDoing(state, `black ${id}`)} onClick=${() => acts.blackOut(entry.id, id)}>涂掉</button><button class="btn sm ghost" onClick=${() => setAsking(false)}>算了</button></div></div>`}
          <${NotDone} what="没有涂掉" failure=${state.failed[`black ${id}`]} />`}
      </div>
      ${isNow && entry.state !== 'no' ? html`<span class="knowledge-tag ok">在用</span>` : !black && html`<button class="link tiny noshrink" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : '那时写的'}</button>`}
    </div>`
}

const NAME = /^[a-z0-9][a-z0-9-]{1,62}$/

/** Several steps that are done again and again are worth more as a skill. It waits there until somebody shares it in their own name. */
function Skill({ own: { state, acts }, entry, onClose }: { own: OwnHere; entry: EntryDetail; onClose: () => void }) {
  const [name, setName] = useState('')
  const [steps, setSteps] = useState([...entry.do.split(/[；;\n]+/), `核对：${entry.good}`].map((step) => step.trim()).filter(Boolean).map((step, nth) => `${nth + 1}. ${step}`).join('\n'))
  const isBusy = isDoing(state, `skill ${entry.id}`)
  const go = async () => {
    if (await acts.makeSkill(entry.id, name, steps)) onClose()
  }
  return html`
    <div class="card knowledge-card">
      <b>做成技能</b><div class="small muted">交给管理员，在“技能”里看过再发布给大家。</div>
      <div class="lbl">名字</div><input class="input" aria-label="技能的名字" placeholder="小写英文，例如 release-check" value=${name} onInput=${(event: Event) => setName((event.target as HTMLInputElement).value.trim())} />
      ${name && !NAME.test(name) && html`<div class="tiny warnfg">只能用小写英文字母、数字和短横线</div>`}
      <div class="lbl">步骤</div><textarea class="input" rows="4" aria-label="步骤" value=${steps} onInput=${(event: Event) => setSteps((event.target as HTMLTextAreaElement).value)}></textarea>
      <${NotDone} what="没有交上去" failure=${state.failed[`skill ${entry.id}`]} />
      <div class="row gap6 mt8"><button class="btn sm pri" disabled=${isBusy || !NAME.test(name) || !steps.trim()} onClick=${go}>${isBusy ? '正在交…' : '交上去'}</button><button class="btn sm ghost" onClick=${onClose}>取消</button></div>
    </div>`
}
