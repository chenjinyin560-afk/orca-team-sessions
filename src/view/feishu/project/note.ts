/**
 * 备注: what the defect says, and changing it in its place. Something can be put under it, which is in nobody's way. Before
 * the text itself is changed it is read once more. Where somebody was faster, nothing is written: what both did to it is
 * put together, a place that both changed is for this person to settle, and they have the whole text before them once
 * more before it is saved.
 */
import { merge, together, type Pick, type Piece } from '../../../feishu/project/merge'
import type { DefectPage, DefectRef, NoteSaved } from '../../../feishu/project/protocol'
import { editable, likeLogin, linesOnlyIn, written, type Editable } from '../../../feishu/project/rich-text'
import { html, useEffect, useState } from '../../lib/preact-htm.mjs'
import { ago } from '../../logic/time'
import type { ProjectActs } from './acts'
import { isAway, unsentOn, type ProjectState } from './state'
import { RichText } from './words'

/** Of a longer one, only the beginning is there at first. */
const LONG = 420

type Raced = Extract<NoteSaved, { outcome: 'raced' }>
/** `before`: the note that is changed, as it stands in Feishu, and its `mark`; `from`: what stood in the field at first. `raced`: somebody was faster, and what they did is in `text` by now. `isHeld`: it was not saved, as something in it looks like a password. */
type Editing = { before: string; mark: string; from: Editable; text: string; raced: Raced | null; isHeld?: boolean }
/** Places that both changed, and how each is settled so far. */
type Settling = { pieces: Piece[]; picks: (Pick | null)[]; raced: Raced }

/** What somebody is in the middle of changing, by who and which defect: they may look at something else meanwhile. */
const left = new Map<string, { editing: Editing | null; settling: Settling | null }>()

export function Note({ state, acts, page, defect, now }: { state: ProjectState; acts: ProjectActs; page: DefectPage; defect: DefectRef; now: number }) {
  const [isWhole, setWhole] = useState(false)
  const name = `${acts.loginNow() ?? ''} ${page.number}`
  const [editing, setEditing] = useState<Editing | null>(left.get(name)?.editing ?? null)
  const [settling, setSettling] = useState<Settling | null>(left.get(name)?.settling ?? null)
  useEffect(() => {
    if (acts.loginNow() && (editing || settling)) left.set(name, { editing, settling })
    else left.delete(name)
  }, [name, editing, settling])
  const [isAdding, setAdding] = useState(false)
  const isSaving = state.doing.includes('note')
  const edit = (before: string, mark: string, raw: string, raced: Raced | null) => {
    const from = editable(raw)
    setSettling(null)
    setEditing({ before, mark, from, text: from.text, raced })
  }
  const save = async (asIs = false) => {
    if (!editing) return
    const own = written(editing.text, editing.from)
    const saved = await acts.saveNote(defect, { way: 'edit', text: own, mark: editing.mark, asIs })
    if (!saved) return
    if (saved === 'password') return setEditing({ ...editing, isHeld: true })
    if (saved.outcome !== 'raced') return setEditing(null)
    const pieces = merge(editing.before, own, saved.note)
    const open = pieces.filter((piece) => 'own' in piece).length
    if (open === 0) return edit(saved.note, saved.mark, together(pieces, []), saved)
    setSettling({ pieces, picks: Array(open).fill(null), raced: saved })
  }
  if (settling) {
    return html`<${Settle} settling=${settling} now=${now} set=${(picks: Settling['picks']) => setSettling({ ...settling, picks })} cancel=${() => { setSettling(null); setEditing(null) }}
      done=${() => edit(settling.raced.note, settling.raced.mark, together(settling.pieces, settling.picks as Pick[]), settling.raced)} />`
  }
  if (editing) return html`<${Editor} editing=${editing} isSaving=${isSaving} now=${now} type=${(text: string) => setEditing({ ...editing, text, isHeld: false })} save=${save} cancel=${() => setEditing(null)} />`
  const isLong = page.note.length > LONG
  const { addition } = unsentOn(state, page.number)
  return html`
    <div class="sec">备注<span class="grow"></span><button class="btn sm ghost" aria-expanded=${isAdding || addition !== ''} disabled=${isAway(state)} onClick=${() => setAdding(true)}>补一段</button><button class="btn sm ghost" aria-label="改备注" disabled=${isAway(state)} onClick=${() => edit(page.note, page.noteMark, page.note, null)}>改</button></div>
    <div class=${`inset ${isLong && !isWhole ? 'feishu-clip' : ''}`}>${page.note.trim() ? html`<${RichText} acts=${acts} refTo=${defect} text=${page.note} />` : html`<span class="small muted">没有写。</span>`}</div>
    ${isLong && html`<button class="fold" aria-expanded=${isWhole} onClick=${() => setWhole(!isWhole)}>${isWhole ? '收起' : '看全部'}</button>`}
    ${(isAdding || addition !== '') && html`<${Adder} acts=${acts} page=${page} defect=${defect} text=${addition} isSaving=${isSaving} close=${() => setAdding(false)} />`}`
}

/** What is typed here is kept, as a comment is, until it is under the text or this person throws it away. */
function Adder({ acts, page, defect, text, isSaving, close }: { acts: ProjectActs; page: DefectPage; defect: DefectRef; text: string; isSaving: boolean; close: () => void }) {
  const [isHeld, setHeld] = useState(false)
  const [lost, setLost] = useState<Extract<NoteSaved, { outcome: 'lost' }> | null>(null)
  const logins = likeLogin(text)
  const type = (words: string) => {
    setHeld(false)
    setLost(null)
    acts.typeAddition(defect, words)
  }
  const add = async (asIs = false) => {
    const saved = await acts.saveNote(defect, { way: 'add', text, mark: page.noteMark, asIs })
    if (saved === 'password') return setHeld(true)
    if (saved?.outcome === 'lost') return setLost(saved)
    if (saved?.outcome !== 'saved') return
    acts.typeAddition(defect, '')
    close()
  }
  return html`
    <div class="card mt8">
      <textarea class="input" rows="3" aria-label="补一段备注" placeholder="补一段，会带上你的名字和时间" value=${text} disabled=${isSaving} onInput=${(event: Event) => type((event.target as HTMLTextAreaElement).value)}></textarea>
      ${lost && html`<div class="note warn mt8" role="alert"><b>没有留住：${lost.by?.name ?? '有人'} 在同一刻也存了备注，把你这一段盖掉了。</b>字还在上面，再点一次“补在最后”。</div>`}
      ${isHeld && html`<div class="note warn mt8" role="alert"><b>没有补上：里面像是有密码。</b>单子上谁都看得到，去掉再补。 <button class="link" disabled=${isSaving} onClick=${() => add(true)}>不是密码，照原样补</button></div>`}
      ${logins.length > 0 && html`<div class="note warn mt8">这里像是账号和密码：${logins.join('、')}。单子上谁都看得到，不该写的先去掉。</div>`}
      <div class="row gap6 mt8">
        <button class="btn sm pri" disabled=${!text.trim() || isSaving} onClick=${() => add()}>${isSaving ? '正在补…' : '补在最后'}</button>
        <button class="btn sm ghost" disabled=${isSaving} onClick=${() => { type(''); close() }}>不补了</button>
      </div>
    </div>`
}

const whoRaced = ({ by, at }: Raced, now: number) => `${by?.name ?? '有人'}${at ? ` ${ago(at, now)}` : ''}刚改过`

function Editor({ editing, isSaving, now, type, save, cancel }: { editing: Editing; isSaving: boolean; now: number; type: (text: string) => void; save: (asIs?: boolean) => void; cancel: () => void }) {
  const { before, from, text, raced, isHeld } = editing
  const logins = likeLogin(linesOnlyIn(text, editable(before).text))
  return html`
    <div class="sec">备注</div>
    <div class="card">
      ${raced && html`
        <div class="note warn" role="alert"><b>没有存：${whoRaced(raced, now)}。</b>你们两个改的合在一起了，下面就是要存的全文，看一眼再存。
          ${raced.added && html`<div class="mt4">他加了：</div><div class="feishu-added mt4 words">${editable(raced.added).text}</div>`}
          ${raced.gone && html`<div class="mt4">他去掉了：<span class="words">${editable(raced.gone).text}</span></div>`}</div>`}
      <textarea class=${`input ${raced ? 'mt8' : ''}`} rows="10" aria-label="备注" value=${text} disabled=${isSaving} onInput=${(event: Event) => type((event.target as HTMLTextAreaElement).value)}></textarea>
      ${from.pictures.length > 0 && html`<div class="tiny muted mt4">[图1] 这样的字是图片，留着就行。</div>`}
      ${isHeld && html`<div class="note warn mt8" role="alert"><b>没有存：新写的里面像是有密码。</b>单子上谁都看得到，去掉再存。 <button class="link" disabled=${isSaving} onClick=${() => save(true)}>不是密码，照原样存</button></div>`}
      ${logins.length > 0 && html`<div class="note warn mt8">这里像是账号和密码：${logins.join('、')}。单子上谁都看得到，不该写的先去掉。</div>`}
      <div class="row gap6 mt8">
        <button class="btn sm pri" disabled=${!text.trim() || isSaving || (!raced && text === from.text)} onClick=${() => save()}>${isSaving ? '正在核对…' : '存到飞书'}</button>
        <button class="btn sm ghost" disabled=${isSaving} onClick=${cancel}>取消</button>
      </div>
    </div>`
}

const PICKS: [Pick, string][] = [['own', '用我的'], ['theirs', '用他的'], ['both', '都留']]

/** Only the places that both changed: everything else is put together already. */
function Settle({ settling: { pieces, picks, raced }, now, set, done, cancel }: { settling: Settling; now: number; set: (picks: Settling['picks']) => void; done: () => void; cancel: () => void }) {
  const open = pieces.flatMap((piece) => ('own' in piece ? [piece] : []))
  const words = (text: string) => (text.trim() ? html`<div class="words">${editable(text).text}</div>` : html`<div class="muted">（去掉了）</div>`)
  return html`
    <div class="sec">备注</div>
    <div class="card">
      <div class="note warn" role="alert"><b>没有存：${whoRaced(raced, now)}，有 ${open.length} 处你们都改了。</b>每处挑一个，别的已经合在一起了。</div>
      ${open.map(({ own, theirs }, at) => html`
        <div class="mt8" key=${at} role="group" aria-label=${`第 ${at + 1} 处`}>
          <div class="lbl">你写的</div>${words(own)}
          <div class="lbl">${raced.by?.name ?? '他'}写的</div>${words(theirs)}
          <div class="row gap6 mt4">${PICKS.map(([pick, name]) => html`<button key=${pick} class=${`chip ${picks[at] === pick ? 'on' : ''}`} aria-pressed=${picks[at] === pick} onClick=${() => set(picks.map((one, index) => (index === at ? pick : one)))}>${name}</button>`)}</div>
        </div>`)}
      <div class="row gap6 mt12"><button class="btn sm pri" disabled=${picks.includes(null)} onClick=${done}>看合好的全文</button><button class="btn sm ghost" onClick=${cancel}>不改了</button></div>
    </div>`
}
