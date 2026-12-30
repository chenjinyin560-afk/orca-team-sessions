/**
 * One session in the panel, as one that Orca cannot open from here: its head, the conversation, and at the bottom what
 * goes on in it now and what can be written into it. It opens at what was said last and stays there while more comes
 * in; who goes back to read keeps their place.
 */
import type { Acts, App } from '../acts'
import { AnswersIn } from '../feishu/bot/in-session'
import { html, useLayoutEffect, useMemo, useRef, useState } from '../lib/preact-htm.mjs'
import { isSaidBy, olderFrom, shown, turnsOf } from '../logic/conversation'
import { wayToNewest } from '../logic/following'
import { begunAt, newestOf, nowLine, quietSince, stepAtEnd } from '../logic/now-line'
import { confirming, whereElse } from '../logic/offers'
import { questionsIn } from '../logic/questions'
import { saidBy } from '../logic/recall'
import type { Rec } from '../logic/records'
import { passedOnWords, twinWords } from '../logic/shared-with'
import { isRunning } from '../logic/states'
import { lasting } from '../logic/time'
import { newFrom } from '../logic/what-is-new'
import { menuOn } from '../menus/asking'
import type { Opened } from '../opened'
import { DraftsOfSession } from '../agent-drafts/card'
import { InChatNote } from '../parts/in-chat'
import { NotDone } from '../parts/not-done'
import { OfferButton } from '../parts/offer-button'
import { byItself, Empty, Reading } from '../parts/reading'
import { DetailHead } from '../ui/detail'
import { Composer, isOnlyFiles } from './composer'
import { Conversation } from './conversation'
import { FindBar, type FindBarHandle } from './find'
import { useSessionKeys } from './keys'
import { mayGoAgain, OutgoingView, outgoingOf } from './outgoing'
import { Questions } from './questions'
import { QueueList } from './queue'
import { SessionHead } from './session-head'
import { useScrolling } from './scrolling'
import type { Texts } from './texts'

export function Session({ app, rec }: { app: App; rec: Rec | undefined }) {
  const { state, acts } = app
  const opened = state.opened
  if (rec && opened?.key === rec.key) return html`<${Open} key=${rec.key} app=${app} rec=${rec} opened=${opened} />`
  return html`
    <${DetailHead} title=${rec?.title ?? '会话'} back=${acts.closeSession} close=${acts.closeSession} />
    <div class="body">
      ${opened?.conversation.reading
        ? html`<div class="muted small mt8" role="status">正在读取……</div>`
        : html`<${Empty} title="这个会话现在不在列表里">它可能已经停止共享，或者还没读到。回到列表再点一次。<div class="mt12"><button class="btn sm" onClick=${acts.closeSession}>回到列表</button></div><//>`}
    </div>`
}

/** How long it goes on already. It is only to be seen: read out every second, nobody would hear anything else. */
function Lasting({ since, acts }: { since: number; acts: Acts }) {
  const [now, setNow] = useState(since)
  useLayoutEffect(() => acts.everySecond(setNow), [])
  return html`<span class="muted lasting" aria-hidden="true">${lasting(since, now)}</span>`
}

/** What goes on in it. That nothing has come for a while is said to the second; read out, it is said once. */
function Running({ rec, since, begin, acts }: { rec: Rec; since: number | null; begin: number; acts: Acts }) {
  const [time, setTime] = useState(begin)
  useLayoutEffect(() => acts.everySecond(setTime), [])
  const now = nowLine(rec, time)
  return now?.kind === 'running' && html`
    <div class="note plain row gap6" role="status"><span class="spin"></span>
      <span class="col grow">
        <span class="cut" title=${`${now.lasts ?? ''}${now.text}`}>${now.lasts && html`<span aria-hidden="true">${now.lasts}</span>`}${now.text}</span>
        ${now.note && html`<span class="tiny muted">${now.note}</span>`}
      </span>
      ${since && html`<${Lasting} since=${since} acts=${acts} />`}
    </div>`
}

/** What this person's computers are called is read with 我的 and with the settings: whoever comes to a session of their own from 团队 may have been at neither. */
function useNames({ state, acts }: App, isElsewhere: boolean): void {
  const isWanted = isElsewhere && state.computers.value === null && !state.computers.reading
  // Once this drawing is done: reading changes the store, which draws anew.
  useLayoutEffect(() => { if (isWanted) void Promise.resolve().then(acts.settings.readComputers) }, [isElsewhere])
}

function Open({ app, rec, opened }: { app: App; rec: Rec; opened: Opened }) {
  const { state, acts } = app
  const me = state.status.value?.me
  const read = opened.conversation.value
  const field = useRef<HTMLTextAreaElement | null>(null)
  const turns = useMemo(() => (read ? turnsOf(read) : []), [read])
  const hasOlder = read !== null && olderFrom(read) !== null
  const { box, timeAt, nearest, onOlder, onScroll, byHand, bringUp } = useScrolling({ opened, oldest: turns[0]?.id ?? '', hasOlder, acts })
  const findBar = useRef<FindBarHandle | null>(null)
  const { find } = opened
  useSessionKeys({
    box, field, isFinding: find.isOpen, onBack: acts.closeSession,
    onFind: () => (findBar.current ? findBar.current.focus() : acts.find()), onFound: () => findBar.current?.close()
  })

  const outgoing = outgoingOf(app, rec)
  const hasOutgoing = outgoing.length > 0
  const mayAgain = mayGoAgain(app, rec)
  // Drawn anew only when something in it changed: not with every key that is typed under it.
  const ended = opened.following.atNewest && rec.preview?.failed && !(rec.preview.retry && isRunning(rec.state)) ? rec.preview : null
  const all = useMemo(() => (read && me ? shown(read, rec, me.id, opened.wholes, ended && { ...ended, at: rec.updatedAt }) : null), [read, rec.ownerId, rec.owner, rec.mine, rec.state, me?.id, opened.wholes, ended?.text])
  const questions = useMemo(() => questionsIn(all?.exchanges ?? []), [all])
  const talk = useMemo(() => {
    const texts: Texts = {
      sought: opened.sought, finding: find.isOpen ? find.words : '', wholes: opened.wholes, folds: opened.folds, onLink: acts.openLink, onWhole: acts.readWhole,
      onFold: (name, isOpen, whole) => byHand(whole, () => acts.folded(name, isOpen))
    }
    const line = me && opened.line !== null ? newFrom(turns, opened.line, (turn) => isSaidBy(turn, me.id, rec.mine), hasOlder) : null
    return all && html`
      <${Conversation} shown=${all} agent=${rec.agent} older=${opened.older} isCutOff=${rec.earlier === 'full'} replaced=${opened.replaced} newFrom=${line} hasOutgoing=${hasOutgoing} now=${state.now}
        onOlder=${onOlder} onAgain=${mayAgain ? acts.sayOnceMore : null} texts=${texts} />`
  }, [all, rec.agent.kind, rec.earlier, opened.older, opened.replaced, opened.line, opened.sought, find.isOpen && find.words, opened.wholes, opened.folds, hasOutgoing, mayAgain, state.now])
  const said = () => saidBy(me?.id ?? '', rec.mine, turns, outgoing.map(({ text }) => text))
  // A file that is dropped somewhere here is meant for the box, which cannot take it: that is better said than nothing.
  const onDrag = (event: DragEvent) => {
    if (!isOnlyFiles(event.dataTransfer) || !field.current) return
    event.preventDefault()
    if (event.type === 'drop') acts.wantFiles()
  }
  const way = wayToNewest(opened.following)
  const toNewest = () => acts.moved({ kind: 'toNewest' })
  const at = { ...rec, updatedAt: quietSince(newestOf(rec, turns), opened), doing: rec.id || rec.state === 'waiting' ? rec.doing : stepAtEnd(opened.following.atNewest ? turns : null) }
  const now = nowLine(at, state.now)
  // Who reads back has the conversation as it was when they left its end.
  const since = opened.following.atNewest ? begunAt(turns, at.doing) : null
  const confirm = confirming(app, rec)
  const [elsewhere, passedOn] = [whereElse(app, rec), passedOnWords(rec)]
  useNames(app, elsewhere !== '')
  useLayoutEffect(() => { if (opened.toBox > 0) field.current?.focus() }, [opened.toBox])
  return html`
    <div ...${menuOn({ kind: 'session', key: rec.key, where: 'page' })}><${SessionHead} app=${app} rec=${rec}>
      ${passedOn && html`<div class="tiny muted">${passedOn}。</div>`}
      ${twinWords(rec) && html`<div class="tiny warnfg">${twinWords(rec)}。</div>`}
      <${NotDone} what="没有在 Orca 里打开" failure=${state.notShown[rec.key]} />
      <${InChatNote} app=${app} rec=${rec} />
      <${AnswersIn} app=${app} rec=${rec} />
      ${opened.sought.length > 0 && html`
        <div class="row gap6 small mt8">
          <span class="grow title">在找“${opened.sought.join(' ')}”，对话里对上的字标黄了</span>
          <button class="btn sm ghost" onClick=${acts.stopFinding}>不找了</button>
        </div>`}
    <//></div>
    <div class="talk" ondragover=${onDrag} ondrop=${onDrag}>
      <div class="body" ref=${box} tabindex="0" role="region" aria-label="对话" onScroll=${onScroll}>
        <${Reading} read=${byItself(opened.conversation)} what="对话" retry=${acts.readConversation}>${() => talk}<//>
        ${outgoing.map((one) => html`<${OutgoingView} key=${one.messageId} app=${app} rec=${rec} one=${one} onEdit=${() => field.current?.focus()} />`)}
        ${acts.pagesNow().map((page) => page.onSession(app, rec))}
        <${DraftsOfSession} app=${app} rec=${rec} />
      </div>
      ${find.isOpen && html`<${FindBar} box=${box} drawn=${talk} words=${find.words} hasOlder=${hasOlder} handle=${findBar} onType=${acts.find} onClose=${acts.endFinding} bringUp=${bringUp} />`}
      <${Questions} box=${box} timeAt=${timeAt} nearest=${nearest} questions=${questions} isAtEnd=${opened.following.atNewest} now=${state.now} onGo=${acts.goTo} onOlder=${onOlder} onEnd=${toNewest} />
      ${way && html`<button class=${`tonewest ${opened.following.news ? 'news' : ''}`} onMouseDown=${(event: Event) => event.preventDefault()} onClick=${toNewest}>${way} ↓</button>`}
    </div>
    <div class="foot" ondragover=${onDrag} ondrop=${onDrag}>
      ${now?.kind === 'running' && html`<${Running} rec=${at} since=${since} begin=${state.now} acts=${acts} />`}
      ${now?.kind === 'waiting' && html`<div class="note warn row gap6"><span class="grow" role="status">${now.text}${now.note && html`<div class="tiny muted">${now.note}</div>`}</span>${confirm && html`<${OfferButton} offer=${confirm} />`}</div>`}
      ${now?.kind === 'away' && html`<div class="note plain" role="status">${now.text}<div class="tiny muted">${now.note}</div></div>`}
      <${QueueList} app=${app} rec=${rec} />
      <${Composer} app=${app} rec=${rec} opened=${opened} field=${field} said=${said} />
    </div>`
}
