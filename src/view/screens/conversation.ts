/**
 * A conversation as it is read: what someone said, under it what the agent answered, and folded away what it did to get
 * there. Everything in it is what colleagues and their agents wrote, so all of it is put into the page as text.
 */
import type { Acts } from '../acts'
import type { Child } from '../lib/preact-htm.mjs'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { sentNote, stateOf, type Saying } from '../logic/composer'
import { REPLACED, type Exchange, type Piece, type Said, type ShownCall, type Shown } from '../logic/conversation'
import { markedText } from '../logic/markdown'
import type { Rec } from '../logic/records'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import type { Opened } from '../opened'
import { Avatar } from '../parts/avatar'
import { CLAUDE } from '../../agents'
import { NO_OUTPUT } from '../../protocol'
import { AgentMark } from '../parts/agent-marks'
import { Markdown, Words } from '../parts/markdown'

/** What every piece is drawn with. `onFold`: the reader opened or closed something folded, which moves what is below it. */
type With = { sought: string[]; now: number; onLink: (address: string) => void; onFold: () => void }

const lit = (text: string, sought: string[]): Child => markedText(text, sought).map(({ text: words, hit }) => (hit ? html`<mark>${words}</mark>` : words))
const when = (at: number) => new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** One step with its command and what came of it. */
function CallView({ call, sought, onFold }: { call: ShownCall } & With) {
  const head = html`<b class=${call.failed ? 'bad' : ''}>${call.title}</b><span class="mono cut">${lit(call.about, sought)}</span>`
  const { command, output, outputCut } = call
  return html`
    <div class="step" ...${menuOn({ kind: 'step', command, output, isCut: Boolean(outputCut) })}>${(command !== undefined || output !== NO_OUTPUT) && html`<${More} />`}<${Folded} head=${head} onFold=${onFold}>
      ${call.input && html`<pre class="code">${lit(call.input, sought)}</pre>`}
      <pre class=${`code ${call.failed ? 'failed' : ''}`}>${lit(call.output, sought)}</pre>
    <//></div>`
}

/** `inProcess`: under the fold of all that led to an answer, which says already what these steps were. */
function PieceView({ piece, inProcess, ...how }: { piece: Piece; inProcess: boolean } & With) {
  if (piece.kind === 'text') return html`<${Markdown} text=${piece.text} cut=${piece.cut} sought=${how.sought} onLink=${how.onLink} />`
  const calls = piece.calls.map((call) => html`<${CallView} call=${call} ...${how} />`)
  const open = piece.unfinished && html`<div class="tiny muted">${piece.unfinished}</div>`
  if (inProcess || piece.calls.length === 0) return [calls, open]
  return [html`<${Folded} head=${workHead(piece.title, piece.failed)} onFold=${how.onFold}>${calls}<//>`, open]
}

/** What steps were taken, and how many of them went wrong. */
const workHead = (title: string, failed: string): Child => html`<span class="cut">${title}</span>${failed && html`<span class="bad">${failed}</span>`}`

/** Closed until its head is pressed; what is in it is drawn only then. */
function Folded({ head, onFold, children }: { head: Child; onFold: () => void; children?: Child }) {
  const [open, setOpen] = useState(false)
  const pressed = useRef(false)
  // Told once the page has changed: what is below has moved by then.
  useLayoutEffect(() => {
    if (pressed.current) onFold()
  }, [open])
  const toggle = () => {
    pressed.current = true
    setOpen(!open)
  }
  return html`
    <div class="folded">
      <button class="fold" aria-expanded=${open ? 'true' : 'false'} onClick=${toggle}><span class="tri">${open ? '▾' : '▸'}</span>${head}</button>
      ${open && html`<div class="inner">${children}</div>`}
    </div>`
}

/** A person's words as in a chat, under their picture; what a program sent and a summary are folded, each named as what it is. */
function SaidView({ said, at, sought, now, onLink, onFold }: { said: Said; at: number } & With) {
  if (said.kind !== 'person') {
    if (said.kind === 'earlier') return html`<div class="tiny muted">${said.title}</div>`
    if (said.kind === 'summary') {
      const head = html`<span class="chip">摘要</span><span class="cut">${said.title}</span>`
      return html`<${Folded} head=${head} onFold=${onFold}><${Markdown} text=${said.text} cut=${said.cut} sought=${sought} onLink=${onLink} /><//>`
    }
    const head = html`<span class="chip">${said.title}</span><span class="cut">${said.text.trim().split('\n')[0].slice(0, 60)}</span>`
    return html`<${Folded} head=${head} onFold=${onFold}><div ...${menuOn({ kind: 'words', text: said.text, isCut: Boolean(said.cut) })}><${More} /><${Words} text=${said.text} sought=${sought} /></div><//>`
  }
  const words = said.parts.flatMap((part) => (part.kind === 'words' ? [part.text] : [])).join('\n')
  return html`
    <div class="row gap6 said">
      <${Avatar} id=${said.id} name=${said.name} size=${22} />
      <div class="bubble" ...${menuOn({ kind: 'words', text: words, isCut: Boolean(said.cut) })}>${words && html`<${More} />`}
        <div class="row gap6 tiny muted wrap"><b class="who">${said.isMe ? '我' : said.name}</b>${said.chip && html`<span class="chip">${said.chip}</span>`}<span title=${when(at)}>${ago(at, now)}</span></div>
        ${said.parts.map((part) => (part.kind === 'picture'
          ? html`<div class="picture">［图片］<span class="tiny">图片不上传，这里看不到</span></div>`
          : html`<${Words} text=${part.text} sought=${sought} />`))}
      </div>
    </div>`
}

function ExchangeView({ exchange, ...how }: { exchange: Exchange } & With) {
  const { said, at, process, answer, after } = exchange
  const pieces = (all: Piece[], inProcess: boolean) => all.map((piece) => html`<${PieceView} piece=${piece} inProcess=${inProcess} ...${how} />`)
  return html`
    <div class="turn">
      <${SaidView} said=${said} at=${at} ...${how} />
      ${(process || answer !== null || after.length > 0) && html`
        <div class="ans">
          <div class="tool"><${AgentMark} agent=${CLAUDE} />${CLAUDE.name}</div>
          ${process && html`<${Folded} head=${workHead(process.title, process.failed)} onFold=${how.onFold}>${pieces(process.pieces, true)}<//>`}
          ${answer !== null && html`<${Markdown} text=${answer.text} cut=${answer.cut} sought=${how.sought} onLink=${how.onLink} />`}
          ${pieces(after, false)}
        </div>`}
    </div>`
}

/** A message of this person's that the conversation does not show yet; under it, what is to be said of it. */
function OwnView({ text, at, me, now, children }: { text: string; at: number; me: { id: string; name: string }; now: number; children?: Child }) {
  return html`
    <div class="turn">
      <div class="row gap6 said">
        <${Avatar} id=${me.id} name=${me.name} size=${22} />
        <div class="bubble" ...${menuOn({ kind: 'words', text })}><${More} />
          <div class="row gap6 tiny muted"><b class="who">我</b><span>${ago(at, now)}</span></div>
          <${Words} text=${text} sought=${[]} />
          ${children}
        </div>
      </div>
    </div>`
}

const TONES = { plain: 'muted', danger: 'dangerfg', warn: 'warnfg' }

/** One that is on its way, or that did not surely arrive: then this person says what becomes of it, in the words of Orca's own chats. */
function NotArrived({ saying, isFirst, me, now, acts }: { saying: Saying; isFirst: boolean; me: { id: string; name: string }; now: number; acts: MessageActs }) {
  const { tone, text } = stateOf(saying, isFirst)
  return html`
    <${OwnView} text=${saying.work.text} at=${saying.startedAt} me=${me} now=${now}>
      <div class=${`tiny mt4 anywhere ${TONES[tone]}`} role=${tone === 'plain' ? 'status' : 'alert'}>${text}</div>
      ${tone !== 'plain' && html`
        <div class="row gap6 mt4">
          <button class="btn sm" onClick=${() => acts.resend(saying.id)}>重试</button>
          <button class="btn sm ghost" onClick=${() => acts.editMessage(saying.id)}>编辑</button>
          <button class="btn sm ghost" onClick=${() => acts.dropMessage(saying.id)}>删除</button>
        </div>`}
    <//>`
}

/** What can be done about a message that did not arrive. */
export type MessageActs = Pick<Acts, 'resend' | 'editMessage' | 'dropMessage'>

type Props = {
  shown: Shown
  opened: Opened
  rec: Rec
  me: { id: string; name: string }
  now: number
  /** This person's messages that have not arrived, the oldest first. */
  waiting: Saying[]
  acts: MessageActs
  onOlder: () => void
  onLink: (address: string) => void
  onFold: () => void
}

/** Oldest at the top. Above it the way to what was said before; under it what was sent from here and is not in it yet. */
export function Conversation({ shown, opened, rec, me, now, waiting, acts, onOlder, onLink, onFold }: Props) {
  const { older, replaced, sought, sent } = opened
  const how: With = { sought, now, onLink, onFold }
  return html`
    ${replaced && html`<div class="note info" role="status">${REPLACED}</div>`}
    ${older.failure && html`<div class="note danger" role="alert">没读到更早的对话：${older.failure.text}</div>`}
    ${shown.hasOlder && html`<div class="row mt4"><button class="btn sm" disabled=${older.reading} onClick=${onOlder}>${older.reading ? '正在读取…' : '更早的对话'}</button></div>`}
    ${shown.nothing && sent.length + waiting.length === 0 && html`<div class="muted small mt8">${shown.nothing}</div>`}
    ${shown.exchanges.map((exchange) => html`<${ExchangeView} key=${exchange.id} exchange=${exchange} ...${how} />`)}
    ${sent.map((one) => html`<${OwnView} key=${one.at} ...${one} me=${me} now=${now}><div class="tiny okfg mt4">${sentNote(rec)}</div><//>`)}
    ${waiting.map((one, nth) => html`<${NotArrived} key=${one.id} saying=${one} isFirst=${nth === waiting.findIndex(({ state }) => state === 'running')} me=${me} now=${now} acts=${acts} />`)}`
}
