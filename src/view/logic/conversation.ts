/**
 * A session's conversation as far as it was read, and how it is shown: what someone said, what the agent answered, and
 * what it did to get there.
 */
import type { NotAnswered } from './no-answer'
import { isAsking } from './waiting'
import { workIn } from './work'
import { noAnswerIn } from '../../../host/no-answer.mjs'
import { PICTURE } from '../../protocol'
import type { Call, Cut, Session, Shortened, Step, TextPlace, Turn } from '../../protocol'
import type { Read } from '../store'

/** Who wrote a message into a session from the panel, as the worker says. What has none, the session's owner typed there. */
export type Sender = { id: string; name: string }
/** `text` of a message from the panel is what was said, without the name in front of it. */
export type GivenTurn = Turn & { by?: Sender }
/** A page as `session.page` gives it: `turns` newest first, `before` leads to the older ones. */
export type GivenPage = { turns: GivenTurn[]; before: number | null }

/**
 * The newest page first. Each of the others was read with the `before` of the one in front of it, so that nothing is
 * between two of them and nothing is in both.
 */
export type Conversation = { pages: GivenPage[] }

export const opened = (newest: GivenPage): Conversation => ({ pages: [newest] })

/** What to ask for the page before the oldest one with; null where the conversation begins. */
export const olderFrom = ({ pages }: Conversation): number | null => pages.at(-1)!.before

/**
 * The newest page as it is now. The older ones stay while they still end where it begins. Once it has moved on, what
 * lies between them could only be guessed: the conversation is this page again, and leads on from there.
 */
export function withNewest({ pages: [was, ...older] }: Conversation, newest: GivenPage): Conversation {
  return { pages: newest.before === was.before ? [newest, ...older] : [newest] }
}

/**
 * The page that was asked for with `askedWith`. An answer for another place than where the conversation ends by now
 * came too late and changes nothing. An empty page where more was to come: the server has the conversation anew,
 * under other numbers, and what is read here may be its old words. Then the newest page is to be read again, and
 * the conversation begins with it.
 */
export function withOlder(now: Conversation, askedWith: number, page: GivenPage): Conversation | 'replaced' {
  if (askedWith !== olderFrom(now)) return now
  if (page.turns.length === 0 && page.before === null) return 'replaced'
  return { pages: [...now.pages, page] }
}

/** Said where a conversation was read again from its newest page because the server has it anew. */
export const REPLACED = '这个会话的内容刚重新传了一遍，现在看到的是最新的一页。要看更早的，往上翻。'

/** All that was read, oldest first. A turn that one page ends in and the next one goes on with is one turn. */
export function turnsOf({ pages }: Conversation): GivenTurn[] {
  return pages.reduce<GivenTurn[]>((newer, page) => joined(page.turns.toReversed(), newer), [])
}

function joined(older: GivenTurn[], newer: GivenTurn[]): GivenTurn[] {
  const [last, [first, ...rest]] = [older.at(-1), newer]
  if (!last || first?.from !== 'earlier') return [...older, ...newer]
  return [...older.slice(0, -1), { ...last, steps: stepsJoined(last.steps, first.steps) }, ...rest]
}

/** Calls that follow each other are one step, also where a page ended between them. */
function stepsJoined(older: Step[], newer: Step[]): Step[] {
  const [last, first] = [older.at(-1), newer[0]]
  if (last?.kind !== 'calls' || first?.kind !== 'calls') return [...older, ...newer]
  return [...older.slice(0, -1), { kind: 'calls', calls: [...last.calls, ...first.calls] }, ...newer.slice(1)]
}

/** What came, or is on its way, of the texts that a page has only the beginning of, by the place where each stands. */
export type Wholes = Record<string, Read<Shortened>>
/** Of a session that is only on a computer, another record can stand in the same place by now: after its chat was rewound. */
export const nameOf = ({ seq, item, block }: TextPlace): string => `${seq} ${item} ${block ?? ''}`

/** All of a text where that was asked for and has come. */
function whole<T extends Shortened>(text: T, wholes: Wholes): T {
  const all = text.cut && wholes[nameOf(text.cut.of)]?.value
  return all ? { ...text, text: all.text, cut: all.cut } : text
}

const withWholes = (turns: GivenTurn[], wholes: Wholes): GivenTurn[] => turns.map((turn) => ({
  ...whole(turn, wholes),
  steps: turn.steps.map((step): Step => (step.kind === 'text' ? whole(step, wholes) : { kind: 'calls', calls: step.calls.map((call) => callWhole(call, wholes)) }))
}))

function callWhole(call: Call, wholes: Wholes): Call {
  const [input, output] = [whole({ text: call.input, cut: call.inputCut }, wholes), whole({ text: call.output, cut: call.outputCut }, wholes)]
  return { ...call, input: input.text, inputCut: input.cut, output: output.text, outputCut: output.cut }
}

/** So much of what a person said is on screen at once, as in Orca's chat; of more, the beginning until all of it is asked for. */
const [MOST_LETTERS, MOST_LINES] = [600, 8]
export const isLong = (text: string): boolean => text.length > MOST_LETTERS || text.split('\n', MOST_LINES + 1).length > MOST_LINES

export type Part = { kind: 'words'; text: string } | { kind: 'picture' }
/**
 * `isLong`: only its beginning is to be shown at first.
 * `earlier`: the end of a turn that began before what was read.
 */
export type Said =
  | { kind: 'person'; id: string; name: string; isMe: boolean; parts: Part[]; isLong: boolean; cut?: Cut }
  | { kind: 'program' | 'summary' | 'earlier' | 'anew' | 'moved'; title: string } & Shortened
export type ShownCall = Call & { title: string }
/** Calls that follow each other, under what was done; `failed`: what came to nothing, and whose doing that was. `calls` have a result; `unfinished` says of the others that they have none, unless they still go on. */
export type CallGroup = { kind: 'calls'; title: string; failed: string; calls: ShownCall[]; unfinished: string }
/** `text` is Markdown. */
export type Piece = { kind: 'text' } & Shortened | CallGroup | NotAnswered
/** What led to an answer; closed until someone wants to see it. */
export type Process = { title: string; failed: string; pieces: Piece[] }
/** What someone said and what came of it. `answer`: the agent's last words, Markdown. `after`: what it did after them, and why it came to no answer. */
export type Exchange = { id: string; at: number; said: Said; process: Process | null; answer: Shortened | null; after: Piece[] }
/** `hasOlder`: there is a page before these. `nothing`: what to write where nothing was said at all. */
export type Shown = { hasOlder: boolean; exchanges: Exchange[]; nothing: string }

type Facts = Pick<Session, 'ownerId' | 'owner' | 'mine' | 'state'>
/** Why the agent gave no answer, where only Orca said so and the conversation does not have it: see `Preview`. */
type Ended = { text: string; at: number; resetsAt?: number }

/** @param me this person's id, to tell their own messages from the panel */
export function shown(conversation: Conversation, session: Facts, me: string | null, wholes: Wholes = {}, ended: Ended | null = null): Shown {
  const turns = withWholes(turnsOf(conversation), wholes)
  const hasOlder = olderFrom(conversation) !== null
  // What the agent is at right now is said once, under the conversation; a step of a session that nobody knows to be open got no result.
  const goesOn = (at: number) => !['closed', 'unknown'].includes(session.state) && at === turns.length - 1
  return {
    hasOlder,
    exchanges: turns.map((turn, at) => exchangeOf(at === turns.length - 1 && ended ? withEnd(turn, ended) : turn, session, me, goesOn(at))),
    nothing: turns.length === 0 && !hasOlder ? '这个会话还没有对话内容。' : ''
  }
}

function withEnd(turn: GivenTurn, { text, at, resetsAt }: Ended): GivenTurn {
  const last = turn.steps.at(-1)
  return last?.kind === 'text' && last.failed ? turn : { ...turn, steps: [...turn.steps, { kind: 'text', at, text, failed: noAnswerIn(text, at, { resetsAt }) }] }
}

function exchangeOf(turn: GivenTurn, session: Facts, me: string | null, goesOn: boolean): Exchange {
  const { id, at, steps } = turn
  const who = session.mine ? '你' : session.owner
  const answerAt = steps.findLastIndex((step) => step.kind === 'text' && !step.failed)
  const [before, answer, after] = [steps.slice(0, Math.max(answerAt, 0)), steps[answerAt], steps.slice(answerAt + 1)]
  return {
    id, at, said: saidIn(turn, session, me),
    process: before.length > 0 ? processOf(before, who) : null,
    answer: answer?.kind === 'text' ? answer : null,
    after: after.flatMap((step, index) => piecesOf(step, goesOn && index === after.length - 1, who))
  }
}

/** Whether this person said it: from the panel, or in a session of their own. */
export const isSaidBy = ({ from, by }: GivenTurn, me: string | null, isOwner: boolean): boolean => from === 'person' && (by ? by.id === me : isOwner)

function saidIn(turn: GivenTurn, { ownerId, owner, mine }: Facts, me: string | null): Said {
  const { from, text, cut, by } = turn
  if (from === 'program') return { kind: 'program', title: '自动消息', text, ...(cut && { cut }) }
  if (from === 'summary') return { kind: 'summary', title: '之前的对话太长，已压缩成摘要', text, ...(cut && { cut }) }
  if (from === 'earlier') return { kind: 'earlier', title: '接着更早的内容', text: '' }
  if (from === 'anew') return { kind: 'anew', title: `${mine ? '你' : owner}回到了开头，还没有接着说`, text: '' }
  if (from === 'moved') return { kind: 'moved', title: text, text: '' }
  const who = by ?? { id: ownerId, name: owner }
  return { kind: 'person', id: who.id, name: who.name, isMe: isSaidBy(turn, me, mine), parts: partsOf(text), isLong: isLong(text), ...(cut && { cut }) }
}

/** What this person said last, all of it, if the last thing that came of it is why there is no answer. A picture was never here, so it cannot go once more. */
export function wordsWithoutAnswer(last: Exchange | undefined): string | null {
  if (last?.after.at(-1)?.kind !== 'failed' || last.said.kind !== 'person' || !last.said.isMe || last.said.cut) return null
  const words = last.said.parts.map((part) => (part.kind === 'words' ? part.text : null))
  return words.includes(null) ? null : words.join('\n')
}

function partsOf(text: string): Part[] {
  const parts: Part[] = []
  for (const line of text.split('\n')) {
    const last = parts.at(-1)
    if (line === PICTURE) parts.push({ kind: 'picture' })
    else if (last?.kind === 'words') last.text += `\n${line}`
    else parts.push({ kind: 'words', text: line })
  }
  return parts
}

const callsIn = (steps: Step[]) => steps.flatMap((step) => (step.kind === 'calls' ? step.calls : []))

/** What the owner did about a step that came to nothing by that; null for every other one. That they did not allow it is only known where they said why. */
const ownersDoing = (call: Call) => (!call.refusal ? null : isAsking(call) ? '没有回答' : call.refusal.words ? '没有同意' : '叫停了')

/** Of steps that came to nothing: how many the owner did not want, and how many went wrong. @param who the owner, for whoever reads it */
function failedIn(calls: Call[], who: string): string {
  const doings = calls.flatMap((call) => ownersDoing(call) ?? [])
  const errors = calls.filter(({ failed, refusal }) => failed && !refusal).length
  return [...[...new Set(doings)].map((one) => `${who}${one} ${doings.filter((other) => other === one).length} 步`), ...(errors > 0 ? [`${errors} 步出错`] : [])].join('，')
}

/** What a step is called, and what came of it: of one that the owner did not want, that, in the place of what their agent was told. */
function shownCall(call: Call, who: string): ShownCall {
  const doing = ownersDoing(call)
  if (!doing) return { ...call, title: call.failed ? `${call.name}（出错）` : call.name }
  const { words } = call.refusal!
  const rest = isAsking(call) ? '' : words ? '，这一步没有做' : '，可能没有做，也可能做了一部分'
  return { ...call, title: `${call.name}（${who}${doing}）`, outputCut: undefined, output: `${who}${doing}${rest}。${words && `${who}说：${words}`}` }
}

/** What was not allowed was not done, and of what was stopped nobody knows. */
const doneIn = (calls: Call[]) => workIn(calls.filter(({ refusal }) => !refusal))

function processOf(steps: Step[], who: string): Process {
  const calls = callsIn(steps)
  return { title: calls.length > 0 ? doneIn(calls) : `${steps.length} 段说明`, failed: failedIn(calls, who), pieces: steps.flatMap((step) => piecesOf(step, false, who)) }
}

/** One piece, or none: of calls that still go on there is nothing to show here. */
function piecesOf(step: Step, goesOn: boolean, who: string): Piece[] {
  if (step.kind === 'text') return [step.failed ? { ...step, kind: 'failed', id: `${step.at}`, why: step.failed, owner: who === '你' ? '' : who } : step]
  const done = step.calls.filter(({ output }) => output !== '')
  const open = step.calls.filter(({ output }) => output === '')
  const unfinished = open.length > 0 && !goesOn ? `${workIn(open)}，没有结果` : ''
  if (done.length === 0 && !unfinished) return []
  return [{ kind: 'calls', title: doneIn(done), failed: failedIn(done, who), calls: done.map((call) => shownCall(call, who)), unfinished }]
}
