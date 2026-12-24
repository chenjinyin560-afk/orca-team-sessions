/** 知识 on the page of a session: which entries were used there, and whether they were any good, in one press; and what the menu of a session has of it. */
import type { UsedEntry } from '../../knowledge/protocol'
import type { App } from '../acts'
import { html, useEffect, useMemo, useState } from '../lib/preact-htm.mjs'
import { turnsOf, type Conversation } from '../logic/conversation'
import { sessionIdOf, type Rec } from '../logic/records'
import type { Entry as MenuEntry } from '../menus/entries'
import { toWriteDown } from './handings'
import { Why, type Given, type OwnHere } from './parts'
import { shorten } from './words'

/** The line that agents are asked to write when they go by an entry. */
const SAID = /用了团队知识\s*#(\d+)/g

/** From what the agent itself said: that is there at once, and for a session as well that nobody else may see. */
const saidIn = (conversation: Conversation): number[] => turnsOf(conversation).flatMap(({ steps }) => steps.flatMap((step) => (step.kind === 'text' ? [...step.text.matchAll(SAID)].map(([, id]) => Number(id)) : [])))

export function UsedHere({ app, own, rec }: Given & { rec: Rec }) {
  const { state, acts } = own
  const { id } = rec
  const read = app.state.opened?.conversation.value ?? null
  const said = useMemo(() => (read ? saidIn(read) : []), [read])
  const [isOpen, setOpen] = useState(false)
  const [judged, setJudged] = useState<Record<number, string>>({})
  useEffect(() => { if (id) void acts.readUsed(id) }, [id, rec.state])
  useEffect(() => { if (said.length > 0 && !state.page.value) void acts.readPage() }, [said.length > 0])
  const told = id ? state.used[id] ?? [] : []
  const lines = [...new Set([...told.map((one) => one.id), ...said])].flatMap((one) => {
    const entry = state.page.value?.entries.find((known) => known.id === one)
    return entry ? [{ entry, fact: told.find((fact) => fact.id === one) }] : []
  })
  const judge = (entry: (typeof lines)[number]['entry'], isUseful: boolean) => {
    setJudged({ ...judged, [entry.id]: isUseful ? `记下了，${state.page.value?.night.isOn ? '今晚' : '下次'}整理时看得到` : '记下了，管理员会看到' })
    void (isUseful ? acts.useful(entry.id, id ?? undefined) : acts.sayWrong(entry, id ?? undefined))
  }
  if (lines.length === 0) return null
  const each = () => lines.map(({ entry, fact }) => html`
    <div key=${entry.id} class="inset mt4">
      <div class="row gap6">
        <button class="link cut grow" title=${`${entry.when} → ${entry.do}`} onClick=${() => acts.openEntry(entry.id, true)}>${entry.when} → ${shorten(entry.do, 24)}</button>
        ${judged[entry.id] || wordsOf(fact) ? html`<span class="tiny muted noshrink">${judged[entry.id] || wordsOf(fact)}</span>` : entry.state !== 'on' ? html`<span class="tiny muted noshrink">先停用了</span>`
          : html`<button class="btn sm ghost" onClick=${() => judge(entry, true)}>有用</button><button class="btn sm ghost" onClick=${() => judge(entry, false)}>不对</button>`}
      </div>
      ${state.asking?.key === `entry ${entry.id}` && html`<${Why} own=${own} />`}
    </div>`)
  return html`
    <div class="knowledge-used">
      <button class="fold" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}><span class="tri" aria-hidden="true">${isOpen ? '▾' : '▸'}</span>用了 ${lines.length} 条团队知识</button>
      ${isOpen && each()}
    </div>`
}

const wordsOf = (fact: UsedEntry | undefined) => (fact?.mine ? (fact.mine === 'useful' ? '你说有用' : '你说不对') : '')

/** For one's own sessions: to have written down what was found out there, and whether it is read at night. */
export function sessionEntries({ state, acts }: OwnHere, app: App, rec: Rec): MenuEntry[] {
  if (!rec.mine) return []
  const reading = state.reading.value?.find(({ id }) => id === rec.id)
  return [
    { label: '把这次记下来', act: () => void acts.writeDown(toWriteDown({ workspaceId: null, agent: rec.agent.kind, sessionId: sessionIdOf(rec), title: rec.title, hostId: rec.own?.hostId ?? null }, rec.key)) },
    ...(reading ? [{ label: reading.isRead ? '每晚整理时不读它' : '每晚整理时读它', act: () => void acts.setReading(reading.id, !reading.isRead) }] : [])
  ]
}
