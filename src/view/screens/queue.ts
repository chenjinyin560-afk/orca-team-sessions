/**
 * What waits to get into the session, over the box to write in, as Orca has 排队的消息 there: who wrote what, in the order
 * in which it goes in, and what this person may do with each. Where there is little room it is one line until it is opened.
 */
import type { QueueEntry } from '../../protocol'
import type { App } from '../acts'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { keyFor, sendsOn } from '../logic/composer'
import { goingIn, isAwayFrom } from '../logic/outgoing'
import { authorOf, headOf, isFolded, nowWords, noteOf, shownEntries, wentFirstWords, whyAllWait, wordsOf, type About, type Editing } from '../logic/queue'
import type { Rec } from '../logic/records'
import { ago } from '../logic/time'
import { Bin, Grip, Pen, ToTop } from '../parts/icons'

const IN_TERMINAL = '这个会话开在终端里，里面排着什么 Orca 不告诉我们，这里看不到，也插不了队。'
/** Longer than this, a message is one line until somebody wants to read all of it. */
const ONE_LINE = 60

export function QueueList({ app, rec }: { app: App; rec: Rec }) {
  const box = useRef<HTMLElement | null>(null)
  /** How wide it may be, which changes as this person moves the edge of the sidebar. */
  const [room, setRoom] = useState(0)
  useLayoutEffect(() => {
    const place = box.current
    if (!place) return
    const look = () => setRoom(place.clientWidth)
    look()
    if (typeof ResizeObserver === 'undefined') return
    const watching = new ResizeObserver(look)
    watching.observe(place)
    return () => watching.disconnect()
  }, [])
  return html`<div ref=${box}><${List} app=${app} rec=${rec} room=${room} /></div>`
}

function List({ app, rec, room }: { app: App; rec: Rec; room: number }) {
  const { state: { queue, status, now, jobs, begun }, acts } = app
  const { value, doing, editing } = queue
  if (!value || value.kind === 'none' || value.kind === 'reading') return null
  const me = status.value?.me
  if (!me) return null
  const about: About = { owner: rec.owner, mine: rec.mine, state: rec.state, agent: rec.agent.name }
  const id = rec.id ?? ''
  const entries = shownEntries(value, isAwayFrom(jobs, id) ? [] : goingIn({ jobs, begun }, id), me, rec.state)
  const first = value.kind === 'listed' ? value.wentFirst : []
  const paused = value.kind === 'listed' && value.paused !== null
  if (entries.length === 0 && first.length === 0 && !paused) return value.kind === 'terminal' && rec.state !== 'closed' && rec.composer?.kind !== 'none' ? html`<div class="tiny muted">${IN_TERMINAL}</div>` : null
  const saidFirst = html`<div role="status">${first.map((one) => html`<div class="tiny warnfg went" key=${one.id}>${wentFirstWords(one)}</div>`)}</div>`
  if (entries.length === 0 && !paused) return saidFirst
  const folded = isFolded(queue, room) && !editing
  const head = headOf(value, entries.length, folded)
  const why = whyAllWait(value, about)
  return html`
    <section class="queue" aria-label="排队的消息">
      <div class="row gap6">
        <button class="fold grow" aria-expanded=${folded ? 'false' : 'true'} onClick=${() => acts.queue.fold(!folded)}>
          <span class="tri">${folded ? '▸' : '▾'}</span><b>${head.title}</b>${head.paused && html`<span class="cut warnfg">${head.paused}</span>`}
        </button>
        ${value.kind === 'listed' && value.mayResume && html`<button class="btn sm pri" disabled=${Boolean(doing.resume)} onClick=${acts.queue.resume}>继续</button>`}
      </div>
      ${saidFirst}
      ${!folded && html`
        ${why && html`<div class="tiny muted">${why}</div>`}
        <${Entries} app=${app} entries=${entries} about=${about} me=${me.id} now=${now} editing=${editing} />
        ${value.kind === 'listed' && value.more && html`<div class="tiny muted">后面还有 ${value.more} 条，这里没有列出来</div>`}`}
      ${value.kind === 'terminal' && html`<div class="tiny muted">${IN_TERMINAL}</div>`}
    </section>`
}

function Entries({ app, entries, about, me, now, editing }: { app: App; entries: QueueEntry[]; about: About; me: string; now: number; editing: Editing | null }) {
  /** The one that is being dragged, and the one it is over. */
  const [drag, setDrag] = useState<{ id: string; over: string } | null>(null)
  const { queue } = app.acts
  const drop = () => {
    if (drag && drag.id !== drag.over) queue.move(drag.id, { on: drag.over })
    setDrag(null)
  }
  return html`
    <ol class="waiting">
      ${entries.map((entry, at) => (editing?.id === entry.id
        ? html`<li key=${entry.id} class="wait"><${Editor} app=${app} editing=${editing} /></li>`
        : html`<${Entry} key=${entry.id} app=${app} entry=${entry} at=${at} about=${about} me=${me} now=${now} editsOther=${editing !== null}
            isOver=${drag?.over === entry.id && drag.id !== entry.id} onDrag=${(id: string) => setDrag({ id, over: id })} onOver=${() => drag && setDrag({ ...drag, over: entry.id })} onDrop=${drop} onEnd=${() => setDrag(null)} />`))}
    </ol>`
}

type EntryProps = { app: App; entry: QueueEntry; at: number; about: About; me: string; now: number; editsOther: boolean; isOver: boolean; onDrag: (id: string) => void; onOver: () => void; onDrop: () => void; onEnd: () => void }

function Entry({ app: { state, acts: { queue } }, entry, at, about, me, now, editsOther, isOver, onDrag, onOver, onDrop, onEnd }: EntryProps) {
  const [open, setOpen] = useState(false)
  const { id, may } = entry
  const words = wordsOf(entry, about)
  const isLong = words.length > ONE_LINE || words.includes('\n')
  const note = noteOf(entry, about)
  const doing = state.queue.doing[id]
  const busy = Boolean(doing)
  const now_ = nowWords(about.state)
  /** With this one: what a press does, as an icon with its words for whoever points at it, or cannot see it. */
  const tool = (words: string, Icon: typeof Bin, does: () => void, off = false) => html`<button class="icon" title=${words} aria-label=${words} disabled=${busy || off} onClick=${does}><${Icon} /></button>`
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    if (!busy) queue.move(id, event.key === 'ArrowUp' ? 'up' : 'down')
  }
  return html`
    <li class=${`wait ${isOver ? 'over' : ''}`} data-entry=${id} ondragover=${(event: Event) => { event.preventDefault(); onOver() }} ondrop=${(event: Event) => { event.preventDefault(); onDrop() }}>
      <div class="row gap4">
        ${may.includes('move')
          ? html`<button class="icon grip" draggable="true" title="拖动可重新排序，或使用上、下方向键" aria-label="重新排序消息" aria-keyshortcuts="ArrowUp ArrowDown" disabled=${busy} onKeyDown=${onKey} ondragstart=${() => onDrag(id)} ondragend=${onEnd}><${Grip} /></button>`
          : html`<span class="grip"></span>`}
        <span class="nth tiny muted">${at + 1}</span>
        <span class="grow cut tiny"><b class="who">${authorOf(entry, me)}</b>${entry.at !== null && html`<span class="muted"> · ${ago(entry.at, now)}</span>`}</span>
        ${may.includes('move') && at > 0 && tool('移到最前', ToTop, () => queue.move(id))}
        ${may.includes('edit') && tool('编辑消息', Pen, () => void queue.edit(id), editsOther)}
        ${may.includes('delete') && tool('删除', Bin, () => queue.remove(id))}
        ${may.includes('now') && html`<button class="btn sm" title=${now_.hint} disabled=${busy || about.state === 'waiting'} onClick=${() => queue.sendNow(id)}>${doing === 'now' ? '正在送…' : now_.label}</button>`}
      </div>
      <div class=${`said-in ${entry.text === null ? 'muted' : ''}`}>
        ${isLong
          ? html`<button class=${`all ${open ? 'words' : 'cut'}`} aria-expanded=${open ? 'true' : 'false'} title=${open ? '收起' : '显示完整消息'} onClick=${() => setOpen(!open)}>${open ? words : words.replace(/\s+/g, ' ')}</button>`
          : html`<div class="words">${words}</div>`}
      </div>
      ${note && html`<div class=${`tiny ${note.tone === 'danger' ? 'bad' : note.tone === 'warn' ? 'warnfg' : 'muted'}`}>${note.text}</div>`}
      ${entry.cleaned && may.includes('delete') && html`<div class="tiny muted">里面有去掉的密码，或者只有那台电脑上才看得到的文件夹，在这里改会把它们弄丢，所以不能编辑</div>`}
    </li>`
}

/** Meanwhile the message does not go in. The key that sends in the box saves here; Esc leaves it as it was. */
function Editor({ app: { state, acts: { queue } }, editing }: { app: App; editing: Editing }) {
  const box = useRef<HTMLTextAreaElement | null>(null)
  // Whoever pressed 编辑 goes on typing, behind what is there.
  useLayoutEffect(() => {
    box.current?.focus()
    box.current?.setSelectionRange(editing.text.length, editing.text.length)
  }, [])
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation() // the session stays open
      void queue.stopEditing()
    } else if (sendsOn(event, keyFor(state.sendsWith))) {
      event.preventDefault()
      void queue.saveEdit()
    }
  }
  return html`
    <textarea class="input msg" rows="2" aria-label="编辑消息" value=${editing.text} disabled=${editing.saving} ref=${box}
      onInput=${(event: Event) => queue.typeEdit((event.currentTarget as HTMLTextAreaElement).value)} onKeyDown=${onKey}></textarea>
    <div class="row gap6 mt4">
      <span class="tiny muted grow">改完之前，这条和后面的都先等着；两分钟没动就不等了</span>
      <button class="btn sm ghost" disabled=${editing.saving} onClick=${() => void queue.stopEditing()}>取消</button>
      <button class="btn sm pri" disabled=${editing.saving || !editing.text.trim()} onClick=${() => void queue.saveEdit()}>${editing.saving ? '正在保存…' : '保存'}</button>
    </div>`
}
