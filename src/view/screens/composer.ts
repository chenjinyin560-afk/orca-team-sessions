/**
 * The box to write into a session, or why there is none. Whether there is one is the worker's word on the session's
 * record. What is typed stays as a draft until it is sent; Ctrl+Enter sends it, Enter is a new line. From then on it stands
 * in the conversation, with what becomes of it, and the box is free for the next.
 */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { boxOf, canSend, draftNote, draftOpened, draftTyped, MAX_LENGTH, sendsOn } from '../logic/composer'
import type { Rec } from '../logic/records'
import type { Opened } from '../opened'
import { AddFolder } from '../parts/add-folder'

export function Composer({ app: { state, acts }, rec, opened }: { app: App; rec: Rec; opened: Opened }) {
  if (!rec.id || !rec.composer) return null
  const draft = state.drafts[rec.id] ?? ''
  const box = boxOf({ owner: rec.owner, mine: rec.mine, state: rec.state, lastState: rec.lastState, noWayIn: rec.noWayIn, composer: rec.composer }, draft)
  if (box.kind === 'none') return html`<div class="note plain"><div>${box.text}</div>${box.folder && html`<${AddFolder} app=${{ state, acts }} rec=${rec} folder=${box.folder} />`}</div>`
  const note = draftNote(opened.fromBefore ? draftOpened(draft) : draftTyped(draft))
  const onKey = (event: KeyboardEvent) => {
    if (!sendsOn(event)) return
    event.preventDefault()
    acts.send()
  }
  return html`
    ${note && html`<div class="tiny muted">${note}</div>`}
    <textarea class="input msg" rows="2" aria-label="发话" maxlength=${MAX_LENGTH} placeholder=${box.placeholder} value=${draft}
      onInput=${(event: Event) => acts.typeDraft((event.currentTarget as HTMLTextAreaElement).value)} onKeyDown=${onKey}></textarea>
    ${box.warning && html`<div class="tiny warnfg">${box.warning}</div>`}
    <div class="row gap6 mt4 wrap">
      <span class="tiny muted grow hint">${box.hint}</span>
      <button class="btn pri sm" disabled=${!canSend(draft)} onClick=${acts.send}>${box.button}</button>
    </div>`
}
