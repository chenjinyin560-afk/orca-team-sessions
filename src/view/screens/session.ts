/**
 * One session: its head, the conversation, and at the bottom what goes on in it now and what can be written into it. It
 * opens at what was said last and stays there while more comes in; who goes back to read keeps their place.
 */
import type { App } from '../acts'
import { html, useLayoutEffect, useMemo, useRef } from '../lib/preact-htm.mjs'
import { notArrived } from '../logic/composer'
import { shown, turnsOf } from '../logic/conversation'
import { wayToNewest } from '../logic/following'
import { nowLine } from '../logic/now-line'
import { copying, sharing, showing } from '../logic/offers'
import type { Rec } from '../logic/records'
import { shortModel } from '../logic/states'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import type { Opened } from '../opened'
import { Avatar } from '../parts/avatar'
import { AgentMark } from '../parts/agent-marks'
import { Cross } from '../parts/icons'
import { StateMark } from '../parts/marks'
import { InChatNote } from '../parts/in-chat'
import { OfferButton } from '../parts/offer-button'
import { Empty, Reading } from '../parts/reading'
import { Composer } from './composer'
import { Conversation } from './conversation'

const SEEN_BY = { private: '只有我能看', people: '指定同事能看', team: '全团队能看' }

/** Where the lists stay in sight beside the session there is no way back to them, but it can be closed. */
const Shut = ({ onClose }: { onClose: () => void }) => html`<button class="icon shut" title="关闭这个会话（Esc）" aria-label="关闭这个会话" onClick=${onClose}><${Cross} /></button>`

export function Session({ app, rec }: { app: App; rec: Rec | undefined }) {
  const { state, acts } = app
  const opened = state.opened
  if (rec && opened?.key === rec.key) return html`<${Open} key=${rec.key} app=${app} rec=${rec} opened=${opened} />`
  return html`
    <div class="head row"><button class="btn sm ghost back" onClick=${acts.closeSession}>← 返回</button><span class="grow"></span><${Shut} onClose=${acts.closeSession} /></div>
    <div class="body">
      ${opened?.conversation.reading
        ? html`<div class="muted small mt8" role="status">正在读取……</div>`
        : html`<${Empty} title="这个会话现在不在列表里">它可能已经停止共享，或者还没读到。回到列表再点一次。<//>`}
    </div>`
}

/** How far the end of what can be scrolled is below what is seen. */
const fromEnd = (box: HTMLElement) => box.scrollHeight - box.scrollTop - box.clientHeight

function Open({ app, rec, opened }: { app: App; rec: Rec; opened: Opened }) {
  const { state, acts } = app
  const me = state.status.value?.me
  const read = opened.conversation.value
  const box = useRef<HTMLElement | null>(null)
  /** Where the reader was when the page was drawn last: the oldest turn on it, and how far from its end they were. */
  const place = useRef({ oldest: '', fromEnd: 0 })
  /** Where the panel itself moved the conversation to last: getting there is not the reader's doing. */
  const ours = useRef(-1)
  const oldest = read ? turnsOf(read)[0]?.id ?? '' : ''

  // After every drawing: who is at the end stays there; who reads back stays where they were, also when an older page came above.
  useLayoutEffect(() => {
    const body = box.current
    if (!body) return
    const end = Math.max(0, body.scrollHeight - body.clientHeight)
    const wanted = opened.following.atNewest ? end : oldest !== place.current.oldest && place.current.oldest ? Math.max(0, end - place.current.fromEnd) : body.scrollTop
    place.current.oldest = oldest
    if (Math.abs(wanted - body.scrollTop) < 1) return
    ours.current = wanted
    body.scrollTop = wanted
  })
  const onScroll = (event: Event) => {
    const body = event.currentTarget as HTMLElement
    place.current.fromEnd = fromEnd(body)
    if (Math.abs(body.scrollTop - ours.current) < 1) ours.current = -1
    else acts.moved({ kind: 'scrolled', fromEnd: place.current.fromEnd })
  }
  /** Something folded was opened or closed: what is below it moved, by the reader's own hand. */
  const onFold = () => box.current && acts.moved({ kind: 'scrolled', fromEnd: fromEnd(box.current) })

  const facts = [
    rec.mine ? `我的会话，${SEEN_BY[rec.visibility]}` : rec.owner, rec.branch ? `${rec.project} / ${rec.branch}` : rec.project,
    rec.messages ? `${rec.messages} 条` : '', shortModel(rec.model), ago(rec.updatedAt, state.now)
  ].filter(Boolean)
  const person = state.people.find(({ id }) => id === rec.ownerId)
  const waiting = useMemo(() => notArrived(state.jobs, rec.id ?? ''), [state.jobs, rec.id])
  // Drawn anew only when something in it changed: not with every key that is typed under it.
  const talk = useMemo(() => read && me && html`
    <${Conversation} shown=${shown(read, rec, me.id)} opened=${opened} rec=${rec} me=${me} now=${state.now} waiting=${waiting} acts=${acts}
      onOlder=${acts.showOlderPage} onLink=${acts.openLink} onFold=${onFold} />`,
  [read, rec.ownerId, rec.owner, rec.mine, rec.state, me?.id, opened.older, opened.replaced, opened.sought, opened.sent, waiting, state.now])
  const way = wayToNewest(opened.following)
  const now = nowLine(rec)
  const share = rec.mine && rec.own ? sharing(app, rec) : null
  const show = showing(app, rec)
  return html`
    <div class="head" ...${menuOn({ kind: 'session', key: rec.key, where: 'page' })}>
      <div class="row gap6 wrap">
        <button class="btn sm ghost back" onClick=${acts.closeSession}>← 返回</button>
        <span class="grow"></span>
        ${share && html`<${OfferButton} offer=${share} look="ghost" />`}
        ${show && html`<${OfferButton} offer=${show} />`}
        <${OfferButton} offer=${copying(app, rec)} look=${show ? 'ghost' : ''} />
        <${Shut} onClose=${acts.closeSession} />
      </div>
      <div class="row gap6 mt8 said">
        <${Avatar} id=${rec.ownerId} name=${rec.owner} size=${26} online=${person?.online} />
        <div class="col grow">
          <div class="row gap6"><span class="strong grow title">${rec.title}</span><${StateMark} rec=${rec} /></div>
          <div class="facts tiny muted"><span class="tool"><${AgentMark} agent=${rec.agent} />${rec.agent.name}</span><span class="title">${facts.join(' · ')}</span></div>
        </div>
      </div>
      <${InChatNote} app=${app} rec=${rec} />
      ${opened.sought.length > 0 && html`
        <div class="row gap6 small mt8">
          <span class="grow title">在找“${opened.sought.join(' ')}”，对话里对上的字标黄了</span>
          <button class="btn sm ghost" onClick=${acts.stopFinding}>不找了</button>
        </div>`}
    </div>
    <div class="talk">
      <div class="body" ref=${box} onScroll=${onScroll}>
        <${Reading} read=${opened.conversation} what="对话" retry=${acts.readConversation}>${() => talk}<//>
      </div>
      ${way && html`<button class=${`tonewest ${opened.following.news ? 'news' : ''}`} onClick=${() => acts.moved({ kind: 'toNewest' })}>${way} ↓</button>`}
    </div>
    <div class="foot">
      ${now?.kind === 'running' && html`<div class="note plain row gap6" role="status"><span class="spin"></span><span class="cut">${now.text}</span></div>`}
      ${now?.kind === 'waiting' && html`<div class="note warn" role="status">${now.text}</div>`}
      ${now?.kind === 'away' && html`<div class="note plain" role="status">${now.text}<div class="tiny muted">${now.note}</div></div>`}
      <${Composer} app=${app} rec=${rec} opened=${opened} />
    </div>`
}
