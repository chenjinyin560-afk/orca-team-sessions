/** What waits to get into the session that is open, in words, and what can be done with it. The words are those of Orca's own list (排队的消息), as far as it has them. */
import { notStarted } from '../../../host/not-delivered.mjs'
import type { Person, Queue, QueueAct, QueueEntry, SessionState } from '../../protocol'
import { isRunning } from './states'

/** The one that is being changed here, and in which session. `seen`: what Orca said it was then. `text`: what is typed. */
export type Editing = { sessionId: string; id: string; editId: string; seen: string; text: string; saving: boolean }
/** The queue as the panel has it. `folded`: null until this person pressed the head: then the room there is decides. `doing`: what goes on with which message. */
export type QueueView = { value: Queue | null; folded: boolean | null; doing: Record<string, QueueAct | 'resume'>; editing: Editing | null }
export const NO_QUEUE: QueueView = { value: null, folded: null, doing: {}, editing: null }

/** Narrower than this, the list takes one line until it is opened. 0: nobody knows how wide it is. */
const ROOMY = 480
const PAUSED = { stopped: '有人停止了智能体', failed: '上一轮出错了', restarted: 'Orca 重新打开过' }

export const entriesOf = (queue: Queue | null): QueueEntry[] => (queue && 'entries' in queue ? queue.entries : [])
/** After the owner stopped the agent, what others write waits for them. */
export const waitsForOwner = (queue: Queue | null): boolean => queue?.kind === 'listed' && Boolean(queue.waitsForOwner)
/** Only a chat of Orca's has a queue that can be told of. */
export const isInChat = (queue: Queue | null): boolean => queue?.kind === 'listed' && !queue.outside
/** Whether Orca tells of the queue, so that a message can go before others. */
export const isTold = (queue: Queue | null): boolean => isInChat(queue) && !(queue as Extract<Queue, { kind: 'listed' }>).away
/** Of those that do not go by themselves any more, their author has to see why. */
const goesOn = ({ stuck }: QueueEntry): boolean => !stuck
export const isFolded = ({ folded, value }: QueueView, width: number): boolean => folded ?? (width > 0 && width < ROOMY && entriesOf(value).every(goesOn))

/**
 * Whether a message that is sent now goes to the others that wait, and is shown among them from the first moment, as Orca does
 * it. Where nothing waits and the agent rests, it goes straight into the conversation, and stands there.
 */
export const goesToQueue = (queue: Queue | null, state: SessionState): boolean => isTold(queue) && (isRunning(state) || state === 'waiting' || waitsForOwner(queue) || entriesOf(queue).some((entry) => entry.place === 'queue' && goesOn(entry)))

/**
 * The list as this person sees it: with what they just sent from here, before anybody else has heard of that; or without what
 * they sent, where that stands in the conversation already.
 * @param going their messages that are on their way, see `goingIn`
 */
export function shownEntries(queue: Queue | null, going: { messageId: string; text: string; at: number }[], me: Person, state: SessionState): QueueEntry[] {
  const isOnItsWay = ({ by, place }: QueueEntry) => by?.id === me.id && !['queue', 'stopped'].includes(place)
  if (!goesToQueue(queue, state)) return entriesOf(queue).filter((entry) => !isOnItsWay(entry))
  const known = entriesOf(queue).filter(isOnItsWay).map(({ text }) => text)
  const ids = entriesOf(queue).map(({ sentAs }) => sentAs)
  const unheard = going.filter(({ messageId, text }) => !ids.includes(messageId) && !known.includes(text.trim()))
  return [...entriesOf(queue), ...unheard.map(({ messageId, text, at }): QueueEntry => ({ id: messageId, place: 'way', by: me, text, at, may: [] }))]
}

/** What the session is at, whose it is, and what its agent is called. */
export type About = { owner: string; mine: boolean; state: SessionState; agent?: string }
/** The head of the list: Orca says how many wait only while the list is folded. Those that nothing sends any more do not wait. */
export function headOf(queue: Queue, count: number, folded: boolean): { title: string; paused: string } {
  const paused = queue.kind === 'listed' && queue.paused ? `已暂停：${PAUSED[queue.paused]}` : ''
  const isOver = count > 0 && entriesOf(queue).filter((entry) => !goesOn(entry)).length === count
  if (isOver) return { title: folded ? `${count} 条没送进去` : '没送进去的消息', paused }
  return { title: folded || count === 0 ? `${count} 条排队中` : '排队的消息', paused }
}

/** Why none of them goes in at the moment, whoever wrote it; '' when the agent simply is at work. */
export function whyAllWait(queue: Queue, { owner, mine, state }: About): string {
  const whose = mine ? '你' : ` ${owner} `
  const decides = `智能体在等${whose}批准或者回答，处理完之前谁的话都送不进去`
  if (queue.kind === 'terminal') return state === 'waiting' ? decides : isRunning(state) ? '智能体在终端里干活，停下来以后按顺序送进去' : ''
  if (queue.kind !== 'listed') return ''
  if (queue.outside) return `这个会话现在开在聊天外面（比如终端里）。这些是以前排在聊天里的，${mine ? '你' : `${owner} `}回到那个聊天以前不会送`
  if (queue.away) return `${mine ? '你' : `${owner} `}的 Orca 现在没连上，这是最后看到的样子。连上以后才能动`
  if (state === 'waiting') return decides
  if (queue.paused && !queue.mayResume) return `要${whose}点“继续”，才会接着送`
  return ''
}

/**
 * Of what its owner has waiting in a terminal, Orca tells nothing: that is for whoever sees no queue there while the agent is at work. What the team wrote is
 * listed, and is not to be contradicted by it; and the owner sees their terminal.
 */
export const inTerminal = (queue: Queue, { owner, mine, state }: About): string => (queue.kind === 'terminal' && !mine && isRunning(state) ? `${owner} 自己在终端里排着的，这里看不到。` : '')

/** What stands under one message, besides who wrote it and when. */
export function noteOf(entry: QueueEntry, { owner, mine, agent = 'AI' }: About): { text: string; tone: 'muted' | 'warn' | 'danger' } | null {
  const muted = (text: string) => ({ text, tone: 'muted' as const })
  if (entry.stuck) {
    const { toOwner, toColleague } = notStarted(entry.whyStuck ?? '', agent)
    const why = entry.whyStuck ? `：${mine ? toOwner : toColleague.replaceAll('主人', () => ` ${owner} `)}` : ''
    return { text: `${entry.stuck === 'returned' ? '没送进去' : '发送失败'}，不会自己再送${why}`, tone: 'danger' }
  }
  if (entry.editedBy) return muted(`${entry.editedBy} 正在改这条，改完之前，它和后面的都先等着`)
  if (entry.place === 'opening') return muted(`会话没开着，${mine ? '你' : `${owner} `}的 Orca 正在打开它，开好就送`)
  if (entry.place === 'way' || entry.place === 'in') return muted('正在送过去…')
  if (entry.passed) return { text: entry.passed.how === 'now' ? `${entry.passed.by} 让这条先走，智能体一能收就送` : `${entry.passed.by} 把这条移到了前面`, tone: 'warn' }
  return null
}

/** Who wrote it, for whoever reads the list. */
export const authorOf = ({ by, from }: QueueEntry, me: string): string => (by ? (by.id === me ? '我' : by.name) : from === 'automation' ? '自动化' : '别的智能体')

/** What it says; one whose words are not told says so. */
export const wordsOf = ({ text }: QueueEntry, { owner, mine }: About): string => text ?? `${mine ? '你' : `${owner} `}在 Orca 里写的，送进去以后才看得到内容`

/** A message that somebody had go before the others, which nobody would understand who still waits. */
export const wentFirstWords = ({ by, of }: { by: string; of: string | null }): string => `${by} 让${of ? ` ${of} 的那条` : '自己的一条'}先走了`

/** What Claude does with one that goes into its turn: it ends the step it is at, and carries on in the same turn with these words (`priority: now` in Orca's claude-structured-dispatch.ts). */
export const NOW_HINT = '马上送进去，不等前面排着的。智能体手上这一步会停下，先看这句，再接着做；它这会儿收不了的，就排到最前面'

/** The button that sends it now. While the agent rests, nothing is passed by that, as in Orca. */
export const nowWords = (state: SessionState): { label: string; hint: string } => (isRunning(state) || state === 'waiting'
  ? { label: '立即发送', hint: NOW_HINT }
  : { label: '发送', hint: '立即发送此消息' })

/** What the box says of the queue, before something is sent and after: which place one's own message has, or would get. */
export function placeWords(queue: Queue | null, me: string, draft: string, state: SessionState): string {
  if (!isTold(queue)) return ''
  const waiting = entriesOf(queue).filter(goesOn)
  if (draft.trim() === '') {
    const mine = waiting.flatMap(({ by }, at) => (by?.id === me ? [at + 1] : []))
    return mine.length === 0 ? '' : mine.length === 1 ? `你的话排在第 ${mine[0]} 个。` : `你有 ${mine.length} 条在排，最前面的排在第 ${mine[0]} 个。`
  }
  return isRunning(state) || state === 'waiting' || waiting.length > 0 || waitsForOwner(queue) ? `发出去会排在第 ${waiting.length + 1} 个。` : ''
}

/** The one that Ctrl+Shift+Enter sends while nothing is typed: the first that this person may have go. */
export const firstToGo = (queue: Queue | null): string | null => (isTold(queue) ? entriesOf(queue).find(({ may }) => may.includes('now'))?.id ?? null : null)

/** Ctrl+Shift+Enter, on a Mac Cmd+Shift+Enter, is what Orca has for 立即发送. */
export const sendsNowOn = ({ key, ctrlKey, metaKey, shiftKey, isComposing }: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; isComposing: boolean }): boolean => (
  key === 'Enter' && shiftKey && (ctrlKey || metaKey) && !isComposing
)

/** Where a message goes to with one press of an arrow key, or dropped on another one; null when it stays. */
export function besides(entries: QueueEntry[], id: string, where: 'up' | 'down' | { on: string }): { before: string } | { after: string } | null {
  // What waits on the server for the owner goes in behind all that waits in Orca: each only changes places with its own kind.
  const kind = entries.find((one) => one.id === id)?.place
  const movable = entries.filter(({ place }) => place === kind && ['queue', 'stopped'].includes(place))
  const at = movable.findIndex((one) => one.id === id)
  const to = typeof where === 'object' ? movable.findIndex((one) => one.id === where.on) : at + (where === 'up' ? -1 : 1)
  const neighbour = movable[to]
  if (at === -1 || !neighbour || to === at) return null
  return to < at ? { before: neighbour.id } : { after: neighbour.id }
}

/** Whether somebody is still to be asked whether a message may be changed: it is in the list, as it was. */
export const isStillThere = (queue: Queue | null, { id }: Editing): boolean => queue?.kind !== 'listed' || entriesOf(queue).some((entry) => entry.id === id)

/** Orca's own words for what becomes of what was typed when the message was sent, or changed by somebody else, meanwhile. */
export const LOST_EDIT = {
  gone: '此消息已发送或移除，你编辑的内容已放入聊天输入框',
  changed: '你编辑时此消息已更改，你编辑的内容已放入聊天输入框'
}
