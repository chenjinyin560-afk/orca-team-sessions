/** The box to write into a session: whether there is one and what it says, what a key does there, and what is in it. */
import type { Composer, NoBox, Session } from '../../protocol'
import { isClaude } from '../../agents'
import { asksWords } from './asks-first'
import { readAs, type Rec } from './records'
import { ROLES } from './share-form'
import { SEVERAL, UNKNOWN_TO_ORCA } from '../../../host/not-delivered.mjs'
import { isRunning } from './states'
import { isAsking } from './waiting'

/** `inChat`: it is known to be in a chat of Orca's. `queues`: what is sent now goes to the others that wait, see `goesToQueue`; `waitsForOwner`: and until the owner has a stopped agent go on; `sendsWith`: see `SendsWith`. What the box needs of a session's record. `composer` is the worker's word on what may be written; here it is only put into words. */
export type Written = Pick<Session, 'agent' | 'owner' | 'mine' | 'state' | 'lastState' | 'doing' | 'needsPlace'> & { composer: Composer; mode?: string | null; inChat?: boolean | null; queues?: boolean; waitsForOwner?: boolean; sendsWith?: SendsWith }

/** `warning`: what a message does there at once, to be read before it is sent. */
export type Box = { kind: 'box'; placeholder: string; button: string; hint: string; warning: string } | { kind: 'none'; text: string }

/** @param draft what is typed there and not sent */
export function boxOf(session: Written, draft: string): Box {
  const { agent, composer, owner, mine } = session
  if (composer.kind === 'none') return { kind: 'none', text: noBox(composer.why, session, draft) }
  if (session.needsPlace && session.state === 'closed') return { kind: 'none', text: `这个会话没开着，它原来的文件夹不在了，可能删掉、改名或者挪走了，话送不进去。点上面的“在 Orca 里打开”，它会开在别的工作区里，再到那里接着说；或者把文件夹放回原处。${keptWords(draft)}` }
  const key = keyFor(session)
  const placeholder = `对${mine ? '我' : ` ${owner} `}的 ${agent.name} 说（${key} 发送${key === 'Enter' ? '，Shift+Enter 换行' : ''}）`
  const then = whatBecomesOf(session)
  const lineBreaks = lineBreakNote(draft, isInChat(session))
  if (composer.kind === 'own' && composer.waits) return { kind: 'box', placeholder, button: '发送', hint: `它在等你${isAsking(session.doing) ? '回答' : '批准'}。写了先排着，你处理完它就送进去。`, warning: '' }
  if (composer.kind === 'own') return { kind: 'box', placeholder, button: '发送', hint: then, warning: lineBreaks }
  if (composer.kind === 'ask') return { kind: 'box', placeholder, button: `发送，等 ${owner} 同意`, hint: `在 ${owner} 的电脑上执行，他同意后才送进去。`, warning: lineBreaks }
  if (session.waitsForOwner) return { kind: 'box', placeholder, button: '发送', hint: `${owner} 停止了智能体。发出去先排着，等他点“继续”才会送进去。`, warning: '' }
  return { kind: 'box', placeholder, button: `直接发给 ${owner} 的 ${agent.name}`, hint: session.lastState ? then : `以你的名字发出，${owner} 会收到通知。${then}`, warning: `${session.queues ? '轮到它时，' : ''}${agent.name} 就在 ${owner} 的电脑上动手，用他的额度；${asksThere(session)}${lineBreaks}` }
}

/** Whether something can be written into the session of this record now. */
export const isWritable = (rec: Omit<Written, 'composer'> & { composer?: Composer }): boolean => rec.composer !== undefined && boxOf({ ...rec, composer: rec.composer }, '').kind === 'box'

const keptWords = (draft: string) => (draft.trim() ? '你写了一半的话还留着。' : '')

/** A session of another agent than Claude takes words nowhere else. */
const isInChat = ({ agent, inChat }: Written): boolean => Boolean(inChat) || !isClaude(agent)

/** A terminal gets a message as one line, a chat of Orca's keeps the lines. Where it is not known in which of them the session is, that is said, too. */
const lineBreakNote = (draft: string, inChat = false): string => (!inChat && draft.trim().includes('\n') ? '发到终端里，换行会变成空格。' : '')

function noBox(why: NoBox, { agent, owner, mine, doing }: Written, draft: string): string {
  const kept = keptWords(draft)
  if (why === 'agent') return `这个 ${agent.name} 会话现在只能看：要${mine ? '' : ` ${owner} `}在 Orca 的聊天里开着它，话才送得进去。${kept}`
  if (why === 'terminal') return `这个 ${agent.name} 会话正开在终端里，话送不进终端里的 ${agent.name}。${mine ? '关掉那个终端' : `请 ${owner} 关掉那个终端`}以后就能往里发话，它会自己在 Orca 的聊天里接着。${kept}`
  if (why === 'far') return `这个 ${agent.name} 会话在经 SSH 或 WSL 连着的电脑上，Orca 在那里只能给它开终端，话从这里送不进去。直接到那个终端里说。${kept}`
  if (why === 'program') return '这个会话是程序自己跑的，只能看，不能往里发话。想接着做，点上面的“复制会话”。'
  if (why === 'waiting' && isAsking(doing)) return `${mine ? '到你的会话里回答之后，才能往里发话。' : `只有 ${owner} 本人能回答，别人不能替他选，也不能往里发话。知道答案的话，直接告诉他。`}${kept}`
  if (why === 'waiting') return `${mine ? '到你的会话里确认之后，才能往里发话。' : `只有 ${owner} 本人能确认，别人不能替他点，也不能往里发话。`}${kept}`
  if (why === 'left') return `${owner} 已经离开团队，这个会话停在这里了。你能看；想在自己的电脑上接着做，点上面的“复制会话”。`
  if (why === 'disconnected') return `那台电脑已经断开，话送不到。要发的话，${mine ? '先在“设置和成员 → 我的电脑”里重新连接它' : `请 ${owner} 重新连接那台电脑`}。${kept}`
  if (why === 'outside') return `${UNKNOWN_TO_ORCA.toOwner}。${kept}`
  if (why === 'several') return `${SEVERAL.toOwner}。${kept}`
  return `你只能看这个会话，不能往里发话。要发的话，请 ${owner} 在共享设置里选“${ROLES.edit.label}”。${kept}`
}

/** Whether its agent asks the owner before it does what the message says. Of a computer that is away nobody knows whether the session is open. */
const asksThere = ({ state, lastState, mode }: Written): string => asksWords(lastState ? null : { isOpen: state !== 'closed' && state !== 'unknown', mode: mode ?? '' }, '他')

/** Of a message that is sent now. That a session is closed makes no difference, as in a chat of Orca's: it goes on by itself then. */
function whatBecomesOf(session: Written): string {
  const { agent, state, lastState, queues } = session
  if (lastState) return '那台电脑没连上，现在送不到。' // and nothing sends it later
  if (queues) return '这一轮做完以后，按顺序送进去。'
  if (!isRunning(state)) return ''
  return isInChat(session) ? `${agent.name} 忙完这一步就会看到。` : `${agent.name} 正在干活，可能要等它停下来才送进去。`
}

/**
 * Which key sends in a session of one's own. Orca has the same choice for its chats (nativeChatSendShortcut), with `enter`
 * for whoever never chose, and tells nobody outside its window of it: so it is chosen here once more.
 */
export type SendsWith = 'enter' | 'mod-enter'
/** Into a colleague's session nothing is sent with Enter alone: it runs on their computer, and a mistake costs more than one more key. */
export const keyFor = ({ mine, sendsWith = 'mod-enter' }: { mine: boolean; sendsWith?: SendsWith }): 'Enter' | 'Ctrl+Enter' => (mine && sendsWith === 'enter' ? 'Enter' : 'Ctrl+Enter')

/**
 * Ctrl+Enter sends everywhere, on a Mac Cmd+Enter too; Enter alone where that was chosen, and else it is a new line, as it
 * is with Shift. An Enter that picks a word while Chinese is typed is neither.
 */
export const sendsOn = ({ key, ctrlKey, metaKey, shiftKey = false, altKey = false, isComposing }: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey?: boolean; altKey?: boolean; isComposing: boolean }, sends: ReturnType<typeof keyFor> = 'Ctrl+Enter'): boolean => (
  key === 'Enter' && !isComposing && (ctrlKey || metaKey || (sends === 'Enter' && !shiftKey && !altKey))
)

/** The server takes twice as much. */
export const MAX_LENGTH = 10_000

/** Why words that are too many cannot be sent: none is taken away without a word, whoever wrote them shortens them. */
export const tooLong = (draft: string): string => (draft.length > MAX_LENGTH ? `超过一万字了，多了 ${draft.length - MAX_LENGTH} 个字。删掉一些才能发。` : '')

export const canSend = (draft: string): boolean => draft.trim() !== '' && draft.length <= MAX_LENGTH

/** What was typed and not sent. `fromBefore`: on an earlier visit, and not touched since. */
export type Draft = { text: string; fromBefore: boolean }
export const draftOpened = (kept = ''): Draft => ({ text: kept, fromBefore: kept !== '' })
export const draftTyped = (text: string): Draft => ({ text, fromBefore: false })
export const draftNote = ({ fromBefore }: Draft): string => (fromBefore ? '这是你上次写了没发的话。' : '')

/**
 * What the words in the box of a session are kept under. Begun while it was on no server, they stay under the name that it
 * had then: so it is known for as long as they stand there that they were written for nobody else, see `wasPrivate`.
 */
export function draftUnder(drafts: Record<string, string>, rec: Pick<Rec, 'id' | 'ownId'>): string | null {
  const id = readAs(rec)
  return rec.ownId && id !== null && id !== rec.ownId && drafts[id] === undefined && drafts[rec.ownId] !== undefined ? rec.ownId : id
}
export const draftIn = (drafts: Record<string, string>, rec: Pick<Rec, 'id' | 'ownId'>): string => drafts[draftUnder(drafts, rec) ?? ''] ?? ''
/** What stands in the box was begun while its owner alone knew of the session, which is on the server by now. */
export const wasPrivate = (drafts: Record<string, string>, rec: Pick<Rec, 'id' | 'ownId'>): boolean => draftUnder(drafts, rec) !== readAs(rec)

/** The drafts of all sessions, by session, as they are kept: one that is empty is none. */
export function withDraft(drafts: Record<string, string>, sessionId: string, text: string): Record<string, string> {
  const { [sessionId]: _, ...others } = drafts
  return text === '' ? others : { ...others, [sessionId]: text }
}

/** Words that were sent and did not arrive are in the box again, under what was typed there meanwhile, unless that is the same. */
export const withWordsBack = (draft: string, words: string): string => (['', words.trim()].includes(draft.trim()) ? words : `${draft.trimEnd()}\n\n${words}`)
