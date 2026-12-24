/**
 * The box to write into a session, or why there is none. Whether there is one is the worker's word on the session's
 * record. What is typed stays as a draft until it is sent: with Ctrl+Enter, or with Enter where that was chosen for one's own
 * sessions. From then on it stands
 * in the conversation, with what becomes of it, and the box is free for the next. In the empty box the arrow keys bring
 * back what this person said here before.
 */
import type { App } from '../acts'
import { html, useRef } from '../lib/preact-htm.mjs'
import { boxOf, canSend, draftIn, draftNote, draftOpened, draftTyped, draftUnder, keyFor, sendsOn, tooLong, wasPrivate } from '../logic/composer'
import { goesToQueue, isInChat, isTold, NOW_HINT, placeWords, sendsNowOn, waitsForOwner } from '../logic/queue'
import { isAtEdge, recall, type Recalled, type Said } from '../logic/recall'
import { readAs, type Rec } from '../logic/records'
import { passedOnWords, seenByMany } from '../logic/shared-with'
import type { Opened } from '../opened'

/** The element of the box, for whoever puts the focus into it; null while there is none. */
export type Field = { current: HTMLTextAreaElement | null }

/** Whether what is pasted or dropped are files alone: words that come with a picture are pasted. */
export const isOnlyFiles = (given: DataTransfer | null): boolean => Boolean(given && given.types.includes('Files') && !given.types.includes('text/plain'))

/** @param said what this person said in the session before, oldest first; only asked for when a key wants it */
export function Composer({ app: { state, acts }, rec, opened, field, said }: { app: App; rec: Rec; opened: Opened; field: Field; said: () => Said[] }) {
  const recalled = useRef<Recalled | null>(null)
  const id = readAs(rec)
  if (!id || !rec.composer) return null
  const draft = draftIn(state.drafts, rec)
  const queues = goesToQueue(state.queue.value, rec.state)
  const box = boxOf({ ...rec, composer: rec.composer, inChat: rec.inChat || isInChat(state.queue.value), queues, waitsForOwner: waitsForOwner(state.queue.value), sendsWith: state.sendsWith }, draft)
  const sends = keyFor({ mine: rec.mine, sendsWith: state.sendsWith })
  if (box.kind === 'none') return html`<div class="note plain">${box.text}</div>`
  const note = draftNote(opened.fromBefore ? draftOpened(draft) : draftTyped(draft))
  // Where the owner has to agree to each message first, or stopped the agent, nobody goes around that by sending it now; nor does an agent take anything that waits for them to decide.
  const mayGoNow = isTold(state.queue.value) && rec.composer.kind !== 'ask' && rec.state !== 'waiting' && !waitsForOwner(state.queue.value)
  const isTooLong = tooLong(draft)
  const seenBy = opened.knowsWhoSees && wasPrivate(state.drafts, rec) ? seenByMany(rec, state.people) : ''
  /** Whichever way they were sent, the next words can be typed at once. */
  const send = (now = false) => {
    if (now) acts.sendNow()
    else acts.send()
    field.current?.focus()
  }
  const onKey = (event: KeyboardEvent) => {
    const { key, shiftKey, altKey, ctrlKey, metaKey, isComposing } = event
    const isNow = mayGoNow && sendsNowOn(event)
    if (isNow || sendsOn(event, sends)) {
      event.preventDefault()
      // With an empty box it is meant for what waits; words that are too long stay, and nothing else goes for them.
      return isNow && draft.trim() === '' ? acts.queue.sendFirstNow() : send(isNow)
    }
    if ((key !== 'ArrowUp' && key !== 'ArrowDown') || shiftKey || altKey || ctrlKey || metaKey || isComposing) return
    const box = event.currentTarget as HTMLTextAreaElement
    const found = isAtEdge(box, key) ? recall(said(), draft, recalled.current, key) : null
    if (!found) return
    event.preventDefault()
    const callBack = (words: string) => {
      recalled.current = found.now && { ...found.now, text: words }
      acts.typeDraft(words)
      box.setSelectionRange(words.length, words.length)
    }
    if (!found.of) return callBack(found.draft)
    // Its beginning alone would be sent as if that were all of it. Whatever is typed until the rest is there, stays.
    void acts.wholeOf(found.of).then((words) => {
      if (words !== null && box.isConnected && box.value === draft) callBack(words)
    })
  }
  const onPaste = (event: ClipboardEvent) => {
    if (isOnlyFiles(event.clipboardData)) acts.wantFiles()
  }
  const place = placeWords(state.queue.value, state.status.value?.me?.id ?? '', draft, rec.state)
  return html`
    ${note && html`<div class="tiny muted">${note}</div>`}
    <textarea class="input msg" rows="2" aria-label="发话" placeholder=${box.placeholder} value=${draft} ref=${field}
      onInput=${(event: Event) => acts.typeDraft((event.currentTarget as HTMLTextAreaElement).value)} onKeyDown=${onKey} onPaste=${onPaste}></textarea>
    ${opened.wantsFiles && html`<div class="tiny warnfg" role="alert">这里只能发文字，图片和文件发不过去。${rec.mine ? '要给它看图，到 Orca 里的这个会话贴。' : ''}</div>`}
    ${isTooLong && html`<div class="tiny dangerfg" role="alert">${isTooLong}</div>`}
    ${seenBy && html`<div class="tiny warnfg" role="alert">这个会话已经共享给${seenBy}，他们会看到这句。确定要发，再点一次“${box.button}”。</div>`}
    ${draft && state.notKept.includes(draftUnder(state.drafts, rec) ?? id) && html`<div class="tiny dangerfg" role="alert">这段话没存下来，关掉面板就没了。先复制到别处。</div>`}
    ${box.warning && html`<div class="tiny warnfg">${box.warning}</div>`}
    ${!rec.id && !passedOnWords(rec) && html`<div class="tiny muted">这个会话没有共享，只有你自己看得到。</div>`}
    <div class="row gap6 mt4 wrap">
      <span class="tiny muted grow hint">${place && html`<b>${place}</b>`}${draft && `${sends} 发送。`}${box.hint}</span>
      ${mayGoNow && queues && html`<button class="btn sm" title=${`${NOW_HINT}（Ctrl+Shift+Enter）`} disabled=${!canSend(draft)} onMouseDown=${(event: Event) => event.preventDefault()} onClick=${() => send(true)}>立即发送</button>`}
      <button class="btn pri sm" title=${sends} disabled=${!canSend(draft)} onMouseDown=${(event: Event) => event.preventDefault()} onClick=${() => send()}>${box.button}</button>
    </div>`
}
