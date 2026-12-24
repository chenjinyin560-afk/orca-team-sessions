/** The box to write into a session: whether there is one and what it says, what a key does there, and what became of a message. */
import type { Composer, Delivery, NoBox, NoWayIn, Session } from '../../protocol'
import type { GivenTurn } from './conversation'
import { isRunning } from './now-line'
import { ROLES } from './share-form'

/** What the box needs of a session's record. `composer` is the worker's word on what may be written; here it is only put into words. */
export type Written = Pick<Session, 'owner' | 'mine' | 'state' | 'lastState' | 'noWayIn'> & { composer: Composer }

/** `warning`: what a message does there at once, to be read before it is sent. `folder`: once it is added to Orca, there is a box. */
export type Box = { kind: 'box'; placeholder: string; button: string; hint: string; warning: string } | { kind: 'none'; text: string; folder?: string }

/** @param draft what is typed there and not sent */
export function boxOf(session: Written, draft: string): Box {
  const { composer, owner, mine } = session
  if (composer.kind === 'none') return { kind: 'none', text: noBox(composer.why, session, draft) }
  if (session.noWayIn && session.state === 'closed') return noWayIn(session.noWayIn, draft)
  const placeholder = `对${mine ? '我' : ` ${owner} `}的 Claude 说（Ctrl+Enter 发送）`
  const then = whatBecomesOf(session)
  if (composer.kind === 'own') return { kind: 'box', placeholder, button: '发送', hint: then, warning: '' }
  if (composer.kind === 'ask') return { kind: 'box', placeholder, button: `发送，等 ${owner} 同意`, hint: `在 ${owner} 的电脑上执行，他同意后才送进去。`, warning: '' }
  return { kind: 'box', placeholder, button: `直接发给 ${owner} 的 Claude`, hint: `以你的名字发出，${owner} 会收到通知。${then}`, warning: `马上在 ${owner} 的电脑上执行，他不会先看。` }
}

const keptWords = (draft: string) => (draft.trim() ? '你写了一半的话还留着。' : '')

/** Of one's own session that is closed: what one can do about it. */
function noWayIn({ folder }: NoWayIn, draft: string): Box {
  if (folder) return { kind: 'none', text: `这个会话没开着，它的文件夹 ${folder} 也没有加到 Orca 里，所以开不成聊天，话送不进去。把这个文件夹加到 Orca，就能在这里发话。${keptWords(draft)}`, folder }
  return { kind: 'none', text: `这个会话没开着，Orca 现在也不能把它开成聊天，话送不进去。先更新 Orca 再试；或者点上面的“在 Orca 里打开”，到终端里接着说。${keptWords(draft)}` }
}

function noBox(why: NoBox, { owner, mine }: Written, draft: string): string {
  const kept = keptWords(draft)
  if (why === 'waiting') return `${mine ? '到你的会话里确认之后，才能往里发话。' : `只有 ${owner} 本人能确认，别人不能替他点，也不能往里发话。`}${kept}`
  if (why === 'left') return `${owner} 已经离开团队，这个会话停在这里了。你能看；想在自己的电脑上接着做，点上面的“复制会话”。`
  if (why === 'disconnected') return `那台电脑已经断开，话送不到。要发的话，${mine ? '先在“设置和成员 → 我的电脑”里重新连接它' : `请 ${owner} 重新连接那台电脑`}。${kept}`
  return `你只能看这个会话，不能往里发话。要发的话，请 ${owner} 在共享设置里选“${ROLES.edit.label}”。${kept}`
}

/** Of a message that is sent now. That a session is closed makes no difference, as in a chat of Orca's: it goes on by itself then. */
function whatBecomesOf({ state, lastState }: Written): string {
  if (lastState) return '那台电脑连上以后才能送到。'
  return isRunning(state) ? 'Claude 忙完这一步就会看到。' : ''
}

/**
 * Ctrl+Enter sends, on a Mac Cmd+Enter too. Enter alone is a new line: what is sent runs on someone's computer, so
 * sending by mistake costs more than one more key. An Enter that picks a word while Chinese is typed is neither.
 */
export const sendsOn = ({ key, ctrlKey, metaKey, isComposing }: { key: string; ctrlKey: boolean; metaKey: boolean; isComposing: boolean }): boolean => (
  key === 'Enter' && (ctrlKey || metaKey) && !isComposing
)

/** The server takes twice as much; nobody types that. */
export const MAX_LENGTH = 10_000

/** What was typed and not sent. `fromBefore`: on an earlier visit, and not touched since. */
export type Draft = { text: string; fromBefore: boolean }
export const draftOpened = (kept = ''): Draft => ({ text: kept, fromBefore: kept !== '' })
export const draftTyped = (text: string): Draft => ({ text, fromBefore: false })
export const draftNote = ({ fromBefore }: Draft): string => (fromBefore ? '这是你上次写了没发的话。' : '')

/** The drafts of all sessions, by session, as they are kept: one that is empty is none. */
export function withDraft(drafts: Record<string, string>, sessionId: string, text: string): Record<string, string> {
  const { [sessionId]: _, ...others } = drafts
  return text === '' ? others : { ...others, [sessionId]: text }
}

/** One thing the worker is doing or has done, kept there until what became of it was read; as far as it is read here. */
type Kept = { id: string; startedAt: number; state: 'running' | 'done' | 'failed'; read?: boolean; work: { kind: string }; failure?: { kind: string; text: string } }
/**
 * A message into a session: the worker's job that sends it. The worker also names it, and gives the same words their
 * name again as long as they did not surely arrive, so that a computer types them once. The panel names nothing.
 */
export type Saying = Kept & { work: { kind: 'say'; id: string; text: string }; result?: Delivery }

/** Every message into a session that has not arrived, as far as the worker knows, the oldest first: those on their way, and those that this person has to decide about. */
export function notArrived<J extends Kept>(jobs: J[], sessionId: string): (J & Saying)[] {
  return jobs.filter((job): job is J & Saying => job.work.kind === 'say' && (job as J & Saying).work.id === sessionId && (job.state === 'running' || (job.state === 'failed' && !job.read)))
    .toSorted((one, other) => one.startedAt - other.startedAt)
}

export const canSend = (draft: string): boolean => draft.trim() !== '' && draft.length <= MAX_LENGTH

/** What to have the worker begin. Sent again as they are, words that did not surely arrive are the same message to it. */
export const toSay = ({ id, title }: Pick<Session, 'id' | 'title'>, draft: string) => ({ kind: 'say' as const, title, id, text: draft })

/** Sure only of what the session's computer said; with no word from it, the message may be there. */
const isUnsure = ({ failure, result }: Saying) => failure?.kind === 'unsure' || result?.outcome === 'unsure'
const whyOf = ({ failure, result }: Saying) => failure?.text ?? result?.why ?? ''

/** What stands under a message that has not arrived. `isFirst`: no other one is on its way before it. */
export function stateOf(saying: Saying, isFirst: boolean): { tone: 'plain' | 'danger' | 'warn'; text: string } {
  if (saying.state === 'running') return { tone: 'plain', text: isFirst ? '正在送…' : '排队中，等上一条送到' }
  if (!isUnsure(saying)) return { tone: 'danger', text: `没送到：${whyOf(saying)}` }
  const why = whyOf(saying)
  return { tone: 'warn', text: `${why.includes('不确定') ? why : `不确定送到没有：${why}`}。先看一眼上面的对话：已经有这条就删掉它，没有就重试` }
}

/** A message that is in the session, and that the conversation does not show yet. */
export type Sent = { text: string; at: number; after: string | null }

/** What is left in the box once these words were sent from it: what was typed behind them meanwhile, or all of it if they are not there any more. */
export const withoutSent = (draft: string, text: string): string => (draft.startsWith(text) ? draft.slice(text.length) : draft)

/** Under a message that is in the session and not in the conversation yet. */
export const sentNote = ({ state }: Pick<Session, 'state'>): string => (
  isRunning(state) ? '已送进会话。Claude 忙完手上这一步才会看到，正在做的不会停。' : '已送进会话，等 Claude 回答。'
)

const WAIT_FOR_SENT = 10 * 60_000

/**
 * The messages that the conversation still does not show. Each turn that this person wrote from the panel, after what
 * was newest when a message was sent, is one of them, the oldest first. Nobody waits longer than ten minutes: its
 * computer may never have said so.
 * @param turns all that is read of the conversation, oldest first
 */
export function stillSent(sent: Sent[], turns: GivenTurn[], me: string, now: number): Sent[] {
  let used = -1
  return sent.filter(({ at, after }) => {
    const first = Math.max(used, turns.findIndex(({ id }) => id === after)) + 1
    const arrived = turns.findIndex((turn, index) => index >= first && turn.from === 'person' && turn.by?.id === me)
    if (arrived !== -1) used = arrived
    return arrived === -1 && now - at < WAIT_FOR_SENT
  })
}
