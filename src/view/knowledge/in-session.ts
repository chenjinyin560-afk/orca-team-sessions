/** 知识 on the page of a session: which entries were used there, as the agent itself says it in what is on screen. Nobody else notes that down. */
import { html, useEffect, useMemo, useState } from '../lib/preact-htm.mjs'
import { turnsOf, type Conversation } from '../logic/conversation'
import type { Rec } from '../logic/records'
import type { Given } from './parts'
import { shorten } from './words'

/** The line that agents are asked to write when they go by an entry. */
const SAID = /用了团队知识\s*#(\d+)/g

const saidIn = (conversation: Conversation): number[] => turnsOf(conversation).flatMap(({ steps }) => steps.flatMap((step) => (step.kind === 'text' ? [...step.text.matchAll(SAID)].map(([, id]) => Number(id)) : [])))

export function UsedHere({ app, own, rec }: Given & { rec: Rec }) {
  const { state, acts } = own
  const read = app.state.opened?.conversation.value ?? null
  const said = useMemo(() => (read ? saidIn(read) : []), [read])
  const [isOpen, setOpen] = useState(false)
  useEffect(() => { if (said.length > 0 && !state.page.value) void acts.readPage() }, [said.length > 0])
  const lines = [...new Set(said)].flatMap((one) => state.page.value?.entries.find((known) => known.id === one) ?? [])
  if (lines.length === 0) return null
  return html`
    <div class="knowledge-used">
      <button class="fold" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}><span class="tri" aria-hidden="true">${isOpen ? '▾' : '▸'}</span>用了 ${lines.length} 条团队知识</button>
      ${isOpen && lines.map((one) => html`<div key=${one.id} class="inset mt4"><button class="link cut" title=${`${one.when} → ${one.do}`} onClick=${() => acts.openEntry(one.id, true)}>${one.when} → ${shorten(one.do, 24)}</button></div>`)}
    </div>`
}
