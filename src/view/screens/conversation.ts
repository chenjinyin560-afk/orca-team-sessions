/**
 * A conversation as it is read: what someone said, under it what the agent answered, and folded away what it did to get
 * there. Everything in it is what colleagues and their agents wrote, so all of it is put into the page as text.
 */
import type { Child } from '../lib/preact-htm.mjs'
import { html } from '../lib/preact-htm.mjs'
import { REPLACED, wordsWithoutAnswer, type Exchange, type Piece, type Said, type ShownCall, type Shown } from '../logic/conversation'
import { markedText } from '../logic/markdown'
import { ago, inFull } from '../logic/time'
import type { NewFrom } from '../logic/what-is-new'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { Avatar } from '../parts/avatar'
import { Folded } from '../parts/folded'
import { Markdown, Words } from '../parts/markdown'
import { NO_OUTPUT, type Agent, type Failure } from '../../protocol'
import { NoAnswerView } from './no-answer'
import { Code, has, LongWords, Rest, type Texts } from './texts'

/** What every piece is drawn with. `again`: see `NoAnswerView`. */
type With = { agent: Agent; texts: Texts; now: number; again?: () => void }

const lit = (text: string, sought: string[]): Child => markedText(text, sought).map(({ text: words, hit }) => (hit ? html`<mark>${words}</mark>` : words))

const callHas = ({ input, output }: ShownCall, finding: string) => has(input, finding) || has(output, finding)
const pieceHas = (piece: Piece, finding: string) => (piece.kind === 'calls' ? piece.calls.some((call) => callHas(call, finding)) : has(piece.text, finding))

/** One step with its command and what came of it. */
function CallView({ call, texts }: { call: ShownCall } & With) {
  const { id, title, about, command, input, inputCut, output, outputCut, failed } = call
  const head = html`<b class=${failed ? 'bad' : ''}>${title}</b><span class="mono cut" title=${about}>${lit(about, texts.sought)}</span>`
  return html`
    <div class="step" ...${menuOn({ kind: 'step', command, output, isCut: Boolean(outputCut) })}>${(command !== undefined || output !== NO_OUTPUT) && html`<${More} />`}<${Folded} name=${id} head=${head} isWanted=${callHas(call, texts.finding)} folding=${texts}>
      ${input && html`<${Code} name=${`${id} input`} text=${input} cut=${inputCut} texts=${texts} />`}
      <${Code} name=${`${id} output`} text=${output} cut=${outputCut} failed=${failed} texts=${texts} />
    <//></div>`
}

/** `inProcess`: under the fold of all that led to an answer, which says already what these steps were. */
function PieceView({ piece, inProcess, ...how }: { piece: Piece; inProcess: boolean } & With) {
  const { texts } = how
  if (piece.kind === 'text') return html`<${Markdown} text=${piece.text} cut=${piece.cut} sought=${texts.sought} onLink=${texts.onLink} /><${Rest} cut=${piece.cut} texts=${texts} />`
  if (piece.kind === 'failed') return html`<${NoAnswerView} piece=${piece} agent=${how.agent.name} texts=${texts} now=${how.now} again=${how.again} />`
  const calls = piece.calls.map((call) => html`<${CallView} key=${call.id} call=${call} ...${how} />`)
  const open = piece.unfinished && html`<div class="tiny muted">${piece.unfinished}</div>`
  if (inProcess || piece.calls.length === 0) return [calls, open]
  return [html`<${Folded} name=${`${piece.calls[0].id} and after`} head=${workHead(piece.title, piece.failed)} isWanted=${pieceHas(piece, texts.finding)} folding=${texts}>${calls}<//>`, open]
}

/** What steps were taken, and how many of them came to nothing: that alone, where nothing was done. */
const workHead = (title: string, failed: string): Child => html`${title && html`<span class="cut" title=${title}>${title}</span>`}${failed && html`<span class="bad">${failed}</span>`}`

/** A person's words as in a chat, under their picture; what a program sent and a summary are folded, each named as what it is. */
function SaidView({ id, said, at, texts, now }: { id: string; said: Said; at: number } & With) {
  const { sought, onLink, finding } = texts
  if (said.kind !== 'person') {
    if (['earlier', 'anew', 'moved'].includes(said.kind)) return html`<div class="tiny muted">${said.title}</div>`
    const [chip, first] = said.kind === 'summary' ? ['摘要', said.title] : [said.title, said.text.trim().split('\n')[0].slice(0, 60)]
    const head = html`<span class="chip">${chip}</span><span class="cut">${first}</span>`
    return html`
      <${Folded} name=${`${id} said`} head=${head} isWanted=${has(said.text, finding)} folding=${texts}>
        ${said.kind === 'summary' ? html`<${Markdown} text=${said.text} cut=${said.cut} sought=${sought} onLink=${onLink} />`
          : html`<div ...${menuOn({ kind: 'words', text: said.text, isCut: Boolean(said.cut) })}><${More} /><${Words} text=${said.text} sought=${sought} onLink=${onLink} /></div>`}
        <${Rest} cut=${said.cut} texts=${texts} />
      <//>`
  }
  const words = said.parts.map((part) => (part.kind === 'picture'
    ? html`<div class="picture">［图片］<span class="tiny">图片不上传，这里看不到</span></div>`
    : html`<${Words} text=${part.text} sought=${sought} onLink=${onLink} />`))
  const all = said.parts.flatMap((part) => (part.kind === 'words' ? [part.text] : [])).join('\n')
  return html`
    <div class="row gap6 said">
      <${Avatar} id=${said.id} name=${said.name} size=${22} />
      <div class="bubble" ...${menuOn({ kind: 'words', text: all, isCut: Boolean(said.cut) })}>${all && html`<${More} />`}
        <div class="row gap6 tiny muted wrap"><b class="who">${said.isMe ? '我' : said.name}</b><span title=${inFull(at)}>${ago(at, now)}</span></div>
        ${said.isLong ? html`<${LongWords} name=${`${id} words`} text=${all} cut=${said.cut} texts=${texts}>${words}<//>` : words}
      </div>
    </div>`
}

/** What follows came while its reader was away. */
const NewLine = () => html`<div class="newline" role="separator" aria-label="以下是新的">以下是新的</div>`

/** `newOver`: what in it is new begins there. */
function ExchangeView({ exchange, newOver, ...how }: { exchange: Exchange; newOver: NewFrom['over'] | null } & With) {
  const { id, said, at, process, answer, after } = exchange
  const { agent, texts } = how
  const pieces = (all: Piece[], inProcess: boolean) => all.map((piece) => html`<${PieceView} piece=${piece} inProcess=${inProcess} ...${how} />`)
  return html`
    ${newOver === 'turn' && html`<${NewLine} />`}
    <div class="turn" data-at=${at}>
      <${SaidView} id=${id} said=${said} at=${at} ...${how} />
      ${(process || answer !== null || after.length > 0) && html`
        <div class="ans">
          ${process && html`
            <${Folded} name=${`${id} process`} head=${workHead(process.title && `${agent.name} ${process.title}`, process.failed)} isWanted=${process.pieces.some((piece) => pieceHas(piece, texts.finding))} folding=${texts}>${pieces(process.pieces, true)}<//>`}
          ${newOver === 'answer' && html`<${NewLine} />`}
          ${answer && html`<${Markdown} text=${answer.text} cut=${answer.cut} sought=${texts.sought} onLink=${texts.onLink} /><${Rest} cut=${answer.cut} texts=${texts} />`}
          ${pieces(after, false)}
        </div>`}
    </div>`
}

/** The way to the page before. It is read by itself before one gets here; this is for when that did not work, and says so. It is always as high, so that nothing below it moves. */
function Older({ older: { reading, failure, waits }, onOlder }: { older: Props['older']; onOlder: () => void }) {
  const button = (words: string) => html`<button class="btn sm" onClick=${onOlder}>${words}</button>`
  if (failure) return html`<div class="older row gap6 tiny"><span class="cut dangerfg" role="alert" title=${failure.text}>没读到更早的对话：${failure.text}</span>${button('重试')}</div>`
  if (waits) return html`<div class="older row gap6 tiny"><span class="muted" role="status">更早的还在传，传到了自己接在这里</span></div>`
  return html`<div class="older row gap6 tiny">${reading ? html`<span class="muted" role="status">正在读取更早的对话…</span>` : button('更早的对话')}</div>`
}

type Props = {
  shown: Shown
  agent: Agent
  older: { reading: boolean; failure: Failure | null; waits?: true }
  /** What was said before the oldest that is shown is not on the server, as there was no more room for it. */
  isCutOff: boolean
  replaced: boolean
  /** Where what is new begins, for who was away. */
  newFrom: NewFrom | null
  /** Something was sent into it from here, and stands under what is shown here. */
  hasOutgoing: boolean
  now: number
  onOlder: () => void
  /** Sends words into it once more; null where nothing can be written now. */
  onAgain: ((text: string) => void) | null
  texts: Texts
}

/** Oldest at the top. Above it the way to what was said before. */
export function Conversation({ shown, agent, older, isCutOff, replaced, newFrom, hasOutgoing, now, onOlder, onAgain, texts }: Props) {
  const unanswered = hasOutgoing ? null : wordsWithoutAnswer(shown.exchanges.at(-1))
  return html`
    ${replaced && html`<div class="note info" role="status">${REPLACED}</div>`}
    ${shown.hasOlder && html`<${Older} older=${older} onOlder=${onOlder} />`}
    ${isCutOff && !shown.hasOlder && shown.exchanges.length > 0 && html`<div class="older tiny muted">更早的没有存：这个会话太长，到了团队服务器的上限。这里从 ${inFull(shown.exchanges[0].at)} 开始。</div>`}
    ${shown.nothing && !hasOutgoing && html`<div class="muted small mt8">${shown.nothing}</div>`}
    ${shown.exchanges.map((exchange) => html`<${ExchangeView} key=${exchange.id} exchange=${exchange} newOver=${newFrom?.turn === exchange.id ? newFrom.over : null} agent=${agent} texts=${texts} now=${now} again=${onAgain && unanswered !== null && exchange === shown.exchanges.at(-1) ? () => onAgain(unanswered) : undefined} />`)}`
}
