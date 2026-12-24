/** What stands on the page of a session because of other people: whose work it is now, who would like to say something, and the box of whoever may only read. */
import type { Pass, Wish } from '../../session-circle/protocol'
import type { App } from '../acts'
import { html, useEffect } from '../lib/preact-htm.mjs'
import { canSend, sendsOn, tooLong } from '../logic/composer'
import type { Rec } from '../logic/records'
import { Avatar } from '../parts/avatar'
import { Cross } from '../parts/icons'
import { hasCircle, passOf } from './state'

const meOf = ({ state }: App) => state.status.value?.me?.id

/** Reads what other people have to do with a session, when it is opened; what changes later, the worker tells. */
export function useAbout(app: App, rec: Rec): void {
  const { id } = rec
  const isOn = hasCircle(app.state)
  useEffect(() => {
    if (id && isOn) app.acts.readCircle(id)
  }, [id, isOn, rec.state === 'waiting'])
}

/** On top of a colleague's session: what they said when they shared it. */
export function SharedNote({ app: { state, acts }, rec }: { app: App; rec: Rec }) {
  const note = rec.id ? state.circle.abouts[rec.id]?.note : null
  if (!note || rec.mine) return null
  return html`<div class="note info row gap6 mt8"><${Avatar} id=${rec.ownerId} name=${rec.owner} size=${20} /><span class="grow anywhere">${note.text}</span>${note.mayClose && html`<button class="icon" title="看过了" aria-label="看过了，收起来" onClick=${() => acts.closeNote(rec.id!)}><${Cross} /></button>`}</div>`
}

/** Under the head: a session whose work is with somebody else, or came from there. */
export function PassedNote({ app, rec }: { app: App; rec: Rec }) {
  const { state: { circle }, acts } = app
  const me = meOf(app)
  const mine = rec.mine && rec.own ? circle.passes.find((one) => one.to.id === me && one.sourceId === rec.own!.id) : undefined
  const pass = passOf(circle, rec.id) ?? mine
  if (rec.id && circle.doing.includes(`go ${rec.id}`)) return html`<div class="note plain row gap6 mt8" role="status"><span class="spin"></span><span class="grow">正在复制到你的电脑上，好了会把要说的话写好在框里……</span></div>`
  if (!pass) return null
  const isBusy = circle.doing.some((what) => what.endsWith(pass.id))
  return html`<div class="note plain row gap6 wrap mt8">${pass.to.id === me ? html`<${FromColleague} pass=${pass} acts=${acts} isBusy=${isBusy} isCopy=${pass === mine} />` : pass.mine ? html`<${ToColleague} pass=${pass} acts=${acts} isBusy=${isBusy} />` : null}</div>`
}

type Given = { pass: Pass; acts: App['acts']; isBusy: boolean }

function ToColleague({ pass, acts, isBusy }: Given) {
  const { to, state, isPoked, copyId, line, branch, mayRecall } = pass
  if (state === 'sent') return html`
    <span class="grow">交给 ${to.name} 了，还没接</span>
    <button class="btn sm" disabled=${isPoked || isBusy} onClick=${() => acts.poke(pass)}>${isPoked ? '提醒过了' : '提醒他'}</button>
    ${mayRecall && html`<button class="btn sm" disabled=${isBusy} onClick=${() => acts.recall(pass)}>收回</button>`}`
  if (state === 'taken') return html`
    <span class="grow">${to.name} 已接手，做完会交回来</span>
    ${copyId ? html`<button class="btn sm" onClick=${() => acts.openSession(copyId)}>看他做到哪</button>` : html`<button class="btn sm" disabled=${isPoked || isBusy} onClick=${() => acts.poke(pass)}>${isPoked ? '问过了' : '问他做到哪'}</button>`}`
  return html`
    <span class="grow">${to.name} 交回来了：${line}${branch && html` 分支 <span class="mono">${branch}</span>`}</span>
    ${mayRecall && html`<button class="btn sm pri" disabled=${isBusy} onClick=${() => acts.takeIn(pass)}>收下</button>`}
    <button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.putGivenAway(pass)}>知道了</button>`
}

/** `isCopy`: this is the session that they go on in, and not the one of whoever gave it. */
function FromColleague({ pass, acts, isBusy, isCopy }: Given & { isCopy: boolean }) {
  if (pass.state === 'sent') return html`
    <span class="grow">${pass.from.name} 把它交给你：“${pass.words}”</span>
    <button class="btn sm pri" disabled=${isBusy} onClick=${() => acts.goOn(pass)}>接着做</button>
    <button class="btn sm" disabled=${isBusy} onClick=${() => acts.refusePass(pass)}>做不了</button>`
  if (pass.state === 'taken') return html`
    <span class="grow">${pass.from.name} 交给你的，做完了交回去</span>
    ${!isCopy && html`<button class="btn sm" disabled=${isBusy} onClick=${() => acts.goOn(pass)}>${pass.sourceId ? '打开接着做的那份' : '接着做'}</button>`}
    <button class="btn sm" onClick=${() => acts.openCircle({ kind: 'giveBack', pass: pass.id })}>交回</button>`
  return html`<span class="grow">交回给 ${pass.back.name} 了，等他收下</span>`
}

/** After the conversation, as if it was said there: what somebody would like to say, or what one would like to say oneself. */
export function Wishes({ app, rec }: { app: App; rec: Rec }) {
  const { state: { circle }, acts } = app
  const { id, owner, mine } = rec
  const wishes = id ? circle.abouts[id]?.wishes ?? [] : []
  /** What it waits for, for whoever reads it. */
  const waits = ({ state, waitsFor }: Wish) => (state === 'asked' ? `等${mine ? '你' : ` ${owner} `}同意` : waitsFor === 'computer' ? `等${mine ? '你' : ` ${owner} `}的电脑连上` : '等它停下来')
  return wishes.map((wish) => {
    const isBusy = circle.doing.some((what) => what === `wish ${id}` || what === `wish ${id} ${wish.id}`)
    return html`
      <div key=${wish.id} class="turn row gap6 said faint">
        <${Avatar} id=${wish.id} name=${wish.name} size=${22} />
        <div class="bubble">
          <span class="tiny muted">${wish.name} · ${waits(wish)}</span>
          <div class="words">${wish.text}</div>
          ${wish.state === 'waits' && html`<div class="mt4"><button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.takeBackWish(id!, wish)}>${mine ? '不送了' : '收回'}</button></div>`}
          ${mine && wish.state === 'asked' && html`
            <div class="row gap6 mt4">
              <button class="btn sm pri" disabled=${isBusy} onClick=${() => acts.answerWish(id!, wish.wish, wish, true)}>同意，送进去</button>
              <button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.answerWish(id!, wish.wish, wish, false)}>不同意</button>
            </div>`}
        </div>
      </div>`
  })
}

/** In the place of the box, for whoever may only read. Null where asking leads nowhere: the box says why there is none, as before. */
export function mayWish({ state }: App, rec: Rec): boolean {
  return hasCircle(state) && Boolean(rec.id) && !rec.mine && !rec.ownerLeft && rec.composer?.kind === 'none' && rec.composer.why === 'view'
}

export function WishBox({ app, rec }: { app: App; rec: Rec }) {
  const { state: { circle, drafts, status }, acts } = app
  const { id, owner } = rec
  const own = circle.abouts[id!]?.wishes.find((wish) => wish.id === status.value?.me?.id && wish.state === 'asked')
  const words = drafts[id!] ?? ''
  const isBusy = circle.doing.includes(`wish ${id}`)
  if (own) return html`<div class="note plain row gap6"><span class="grow">等 ${owner} 同意，同意了自己送进去</span><button class="link" disabled=${isBusy} onClick=${() => acts.takeBackWish(id!, own)}>不说了</button></div>`
  const ask = () => {
    if (canSend(words) && !isBusy) acts.wish(id!, words.trim(), owner)
  }
  const onKey = (event: KeyboardEvent) => {
    if (!sendsOn(event)) return
    event.preventDefault()
    ask()
  }
  return html`
    <textarea class="input msg" rows="2" aria-label="想说什么" placeholder=${`你只能看。想说的写在这里，请 ${owner} 让你发话`} value=${words}
      onInput=${(event: Event) => acts.typeDraft((event.currentTarget as HTMLTextAreaElement).value)} onKeyDown=${onKey}></textarea>
    <div class="row gap6 mt4"><span class="tiny muted grow hint">${tooLong(words) || '他同意了，这句话自己送进去'}</span><button class="btn pri sm" disabled=${!canSend(words) || isBusy} onClick=${ask}>${isBusy ? '正在问…' : '请他让我发话'}</button></div>`
}

/** An answer that this person was told of comes into sight once the conversation is there. */
export function useSought(app: App, rec: Rec, isRead: boolean): void {
  const { sought } = app.state.circle
  useEffect(() => {
    if (!isRead || !sought || sought.sessionId !== rec.id) return
    void app.acts.seek(sought.at).then(() => app.acts.foundIt(sought))
  }, [isRead, sought?.at])
}
