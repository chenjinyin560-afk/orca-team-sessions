/**
 * A session's conversation as far as it was read, and how it is shown: what someone said, what the agent answered, and
 * what it did to get there.
 */
import { workIn } from './work'
import { PICTURE } from '../../protocol'
import type { Call, Cut, Session, Shortened, Step, Turn } from '../../protocol'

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
export const REPLACED = '这个会话的内容刚重新传了一遍，现在看到的是最新的一页。要看更早的，再点“更早的对话”。'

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

export type Part = { kind: 'words'; text: string } | { kind: 'picture' }
/** `chip`: written beside the name of whoever wrote from the panel. `earlier`: the end of a turn that began before what was read. */
export type Said =
  | { kind: 'person'; id: string; name: string; isMe: boolean; chip: string; parts: Part[]; cut?: Cut }
  | { kind: 'program' | 'summary' | 'earlier'; title: string } & Shortened
export type ShownCall = Call & { title: string }
/** Calls that follow each other, under what they were. `calls` have a result; `unfinished` says of the others that they have none, unless they still go on. */
export type CallGroup = { kind: 'calls'; title: string; failed: string; calls: ShownCall[]; unfinished: string }
/** `text` is Markdown. */
export type Piece = { kind: 'text' } & Shortened | CallGroup
/** What led to an answer; closed until someone wants to see it. */
export type Process = { title: string; failed: string; pieces: Piece[] }
/** What someone said and what came of it. `answer`: the agent's last words, Markdown. `after`: what it did after them. */
export type Exchange = { id: string; at: number; said: Said; process: Process | null; answer: Shortened | null; after: Piece[] }
/** `hasOlder`: there is a page before these. `nothing`: what to write where nothing was said at all. */
export type Shown = { hasOlder: boolean; exchanges: Exchange[]; nothing: string }

type Read = Pick<Session, 'ownerId' | 'owner' | 'mine' | 'state'>

/** @param me this person's id, to tell their own messages from the panel */
export function shown(conversation: Conversation, session: Read, me: string | null): Shown {
  const turns = turnsOf(conversation)
  const hasOlder = olderFrom(conversation) !== null
  // What the agent is at right now is said once, under the conversation; a step of a closed session got no result.
  const goesOn = (at: number) => session.state !== 'closed' && at === turns.length - 1
  return {
    hasOlder,
    exchanges: turns.map((turn, at) => exchangeOf(turn, session, me, goesOn(at))),
    nothing: turns.length === 0 && !hasOlder ? '这个会话还没有对话内容。' : ''
  }
}

function exchangeOf(turn: GivenTurn, session: Read, me: string | null, goesOn: boolean): Exchange {
  const { id, at, steps } = turn
  const answerAt = steps.findLastIndex((step) => step.kind === 'text')
  const [before, answer, after] = [steps.slice(0, Math.max(answerAt, 0)), steps[answerAt], steps.slice(answerAt + 1)]
  return {
    id, at, said: saidIn(turn, session, me),
    process: before.length > 0 ? processOf(before) : null,
    answer: answer?.kind === 'text' ? answer : null,
    after: after.flatMap((step, index) => piecesOf(step, goesOn && index === after.length - 1))
  }
}

function saidIn({ from, text, cut, by }: GivenTurn, { ownerId, owner, mine }: Read, me: string | null): Said {
  if (from === 'program') return { kind: 'program', title: '自动消息', text, ...(cut && { cut }) }
  if (from === 'summary') return { kind: 'summary', title: '之前的对话太长，已压缩成摘要', text, ...(cut && { cut }) }
  if (from === 'earlier') return { kind: 'earlier', title: '接着更早的内容', text: '' }
  const who = by ? { id: by.id, name: by.name, isMe: by.id === me } : { id: ownerId, name: owner, isMe: mine }
  return { kind: 'person', ...who, chip: by ? '从团队会话发的' : '', parts: partsOf(text), ...(cut && { cut }) }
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
const failedIn = (calls: Call[]) => {
  const count = calls.filter(({ failed }) => failed).length
  return count > 0 ? `${count} 步出错` : ''
}

function processOf(steps: Step[]): Process {
  const calls = callsIn(steps)
  return { title: workIn(calls) || `${steps.length} 段说明`, failed: failedIn(calls), pieces: steps.flatMap((step) => piecesOf(step, false)) }
}

/** One piece, or none: of calls that still go on there is nothing to show here. */
function piecesOf(step: Step, goesOn: boolean): Piece[] {
  if (step.kind === 'text') return [step]
  const done = step.calls.filter(({ output }) => output !== '')
  const open = step.calls.filter(({ output }) => output === '')
  const unfinished = open.length > 0 && !goesOn ? `${workIn(open)}，没有结果` : ''
  if (done.length === 0 && !unfinished) return []
  const calls = done.map((call) => ({ ...call, title: call.failed ? `${call.name}（出错）` : call.name }))
  return [{ kind: 'calls', title: workIn(done), failed: failedIn(done), calls, unfinished }]
}
