/**
 * The messages that were sent into a session from here and that its conversation does not show yet: on their way, there
 * already, or not arrived. The box they were written in is empty from the moment they are sent: from then on their words
 * stand under the conversation, with what became of them.
 */
import type { Delivery, Failure, Job, Session, Work } from '../../protocol'
import { isUnshared } from '../../unshared'
import type { State } from '../store'
import type { GivenTurn } from './conversation'
import { isWritable } from './composer'
import { DOING } from './jobs'
import { readAs, type Rec } from './records'
import { isRunning } from './states'

type Say = Extract<Work, { kind: 'say' }>
/**
 * A message, from the moment it is sent. It is told from every other by its `messageId`, whatever its words are: who
 * sends the same words twice has sent two. Sent again, it keeps that, so that a computer types it once.
 */
export type Message = Omit<Say, 'kind'>
/** One that the worker is not known to have. `failure`: it did not say, and may have it all the same. */
export type Begun = Message & { at: number; failure?: Failure }
/**
 * One that is in the session, and not in what was read of its conversation. `after`: the newest turn that this showed when it
 * was sent. `waits`: it is in the queue of the chat, of a session that is on no server: of what waits there, there is no list.
 */
export type Sent = Message & { at: number; after: string | null; waits?: true }

/** The worker's job that sends one. */
export type Saying = Job & { work: Say; result?: Delivery }
export const isSaying = (job: Job): job is Saying => job.work.kind === 'say'

export const messageOf = ({ messageId, id, title, text, now, thread }: Message): Message => ({ messageId, id, title, text, ...(now && { now }), ...(thread && { thread }) })
/** What to have the worker begin. */
export const toSay = (message: Message): Work => ({ kind: 'say', ...messageOf(message) })

/** A message that did not surely arrive. Until its author has decided about it, it stands in its session, read or not. */
export const isUndelivered = (job: Job): boolean => isSaying(job) && job.state === 'failed'

/** Those for this session of which nobody knows whether they arrived. `ids`: what it is called, and was before. */
export const unsureIn = ({ jobs, begun }: Pick<State, 'jobs' | 'begun'>, ids: (string | null | undefined)[]): string[] => [
  ...jobs.filter(isSaying).filter((job) => isUndelivered(job) && isUnsure(job)).map(({ work }) => work),
  ...begun.filter(isUnsure)
].filter(({ id }) => ids.includes(id)).map(({ messageId }) => messageId)

/** All that this person wrote and that did not surely arrive, whichever session it was for. */
export const undelivered = ({ jobs, begun }: Pick<State, 'jobs' | 'begun'>): Message[] => [
  ...jobs.filter(isSaying).filter(isUndelivered).map(({ work }) => work),
  ...begun.filter(({ failure }) => failure)
].map(messageOf)

/** Beside the button that sends one again of which nobody knows. */
export const HEARD_TWICE = '再发一次的话，要是上一句其实进去了，AI 会听到两遍'

/** Sure is only what the session's computer said; with no word from it, the message may be there. */
export const isUnsure = ({ failure, result }: { failure?: Failure; result?: unknown }): boolean => failure?.kind === 'unsure' || (result as Delivery | undefined)?.outcome === 'unsure'

/** One of them as it stands under the conversation. `note` says what became of it. One that `failed`, or of which that is `unsure`, can be sent again, or have its words back. One that `waits` has not left, and need not be sent. */
export type Outgoing = { messageId: string; text: string; at: number; tone: 'going' | 'arrived' | 'failed' | 'unsure'; note: string; waits?: true }
/** What the button is called that sends it once more. Its computer looks first whether it is there, either way. */
export const againWords = ({ tone }: Pick<Outgoing, 'tone'>): string => (tone === 'unsure' ? '再发一次' : '重试')

/** Of one that was not sent as the session's computer was not connected: how that is by now, as nothing sends it by itself. */
export const whileAway = ({ mine, owner, lastState }: Pick<Session, 'mine' | 'owner' | 'lastState'>): string => {
  const computer = mine ? '那台电脑' : `${owner} 的电脑`
  return lastState ? `没送到：${computer}没连上。不会自己补送，等它连上了再点“重试”。` : `没送到：刚才${mine ? '' : ' '}${computer}没连上。现在连上了，点“重试”就送进去。`
}

/**
 * Of one that did not arrive. `canWrite`: nothing can be written into the session any more, as when its agent came to wait for its owner just
 * when it was sent. Whoever wrote it cannot try again then, and would take it for something that goes by itself later: so
 * it is said that it does not.
 */
function whatBecameOf({ failure, result }: { failure?: Failure; result?: Delivery }, canWrite: boolean, session: Parameters<typeof whileAway>[0]): Pick<Outgoing, 'tone' | 'note'> {
  if (result?.isAway && canWrite) return { tone: 'failed', note: whileAway(session) }
  const why = failure?.text ?? result?.why ?? ''
  if (!isUnsure({ failure, result })) return { tone: 'failed', note: `${canWrite ? result?.isLost ? '没送进去' : '没送到' : '你这句话没有送进去，以后也不会自己补送'}：${why}` }
  if (why.includes('“编辑”')) return { tone: 'unsure', note: `${why}。` } // a computer with an older program has looked, does not send it again, and says what to do
  const said = why.includes('不确定') ? why : `不确定${canWrite ? '' : '你这句话'}送到没有：${why}`
  return { tone: 'unsure', note: `${said}。${canWrite ? `${HEARD_TWICE}。` : '先看一眼上面的对话里有没有它'}` }
}

/**
 * Of one that waits for the agent to rest: Claude asks before it runs something, and an Enter that comes with somebody's
 * words right then would be the owner's yes.
 */
export function waitingNote({ agent, owner, mine }: Pick<Session, 'agent' | 'owner' | 'mine'>): string {
  const whose = mine ? '你' : ` ${owner} `
  return `还没送出去。等${whose}的 ${agent.name} 停下来，会自动送进去：它正在干活，随时可能要${mine ? '你' : '主人'}确认，现在送会被当成点了“同意”。这段时间 Orca 要开着；那台电脑断开的话，就不送了。`
}

/** Of one for which the server cannot be reached. */
const AWAY = { tone: 'going' as const, note: '连不上服务器，网好了自动送。这段时间 Orca 要开着。' }
/** Of one for which the server was away, and is there again before the computer of its session is. */
const notBackYet = ({ owner, mine }: Pick<Session, 'owner' | 'mine'>) => ({ tone: 'going' as const, note: `服务器刚重新开，${mine ? '那台电脑' : `${owner} 的电脑`}还没连上，连上了自动送。这段时间 Orca 要开着。` })
/** Of one of which nobody knows yet whether it arrived: until that is asked, and the conversation is there to be looked at, there is nothing to decide. */
export const LOOKING = { tone: 'going' as const, note: '正在看刚才那句送到没有…' }

type Where = Pick<State, 'jobs' | 'sent' | 'begun'>
/** Those that are on their way into a session, the oldest first. */
export const goingIn = ({ jobs, begun }: Pick<Where, 'jobs' | 'begun'>, id: string): { messageId: string; text: string; at: number }[] => [
  ...jobs.filter(isSaying).filter(({ state }) => state === 'running').map(({ work, startedAt }) => ({ ...work, at: startedAt })),
  ...begun.filter(({ failure }) => !failure)
].filter((one) => one.id === id)

/** Whether the server, or its computer, cannot be reached for one of them, or is only being asked what became of it: they stand in no queue then, as far as anybody knows. */
export const isAwayFrom = (jobs: Job[], id: string): boolean => jobs.some((job) => Boolean(job.away || job.asks) && isSaying(job) && job.work.id === id)

/** All of them for a session, in the order in which they reached it. */
export function outgoingIn(all: Where, { id, state, agent, owner, mine, lastState }: { id: string } & Pick<Session, 'state' | 'agent' | 'owner' | 'mine' | 'lastState'>, canWrite: boolean): Outgoing[] {
  const ARRIVED = { tone: 'arrived' as const, note: isRunning(state) ? `已送进会话。${agent.name} 忙完手上这一步才会看到，正在做的不会停。` : `已送进会话，等 ${agent.name} 回答。` }
  const IN_QUEUE = { tone: 'going' as const, note: '排在它的聊天里，轮到它就送进去。没有送成的话，会连同原因回到这里。' }
  const first = goingIn(all, id)[0]?.messageId
  const shown = (message: Message, at: number, how: Pick<Outgoing, 'tone' | 'note' | 'waits'>): Outgoing[] => (message.id === id ? [{ messageId: message.messageId, text: message.text, at, ...how }] : [])
  const going = ({ messageId }: Message) => ({ tone: 'going' as const, note: messageId === first ? `${DOING.say}…` : '排队中，等上一条送到' })
  const WAITS = { tone: 'going' as const, note: waitingNote({ agent, owner, mine }), waits: true as const }
  const isLong = isAwayFrom(all.jobs, id)
  const onTheWay = ({ work, waits, away, asks, behind }: Saying) => (away ? { ...(away === 'server' ? AWAY : notBackYet({ owner, mine })), ...(waits && { waits: true as const }) } : asks ? LOOKING : waits ? WAITS : { ...going(work), ...(behind && isLong && { waits: true as const }) })
  return [
    ...all.sent.flatMap((one) => shown(one, one.at, one.waits ? IN_QUEUE : ARRIVED)),
    ...all.jobs.filter(isSaying).flatMap((job) => (job.state === 'done' ? [] : shown(job.work, job.startedAt, job.state === 'running' ? onTheWay(job) : whatBecameOf(job, canWrite, { mine, owner, lastState })))),
    ...all.begun.flatMap((one) => shown(one, one.at, one.failure ? whatBecameOf(one, canWrite, { mine, owner, lastState }) : going(one)))
  ]
}

/** The same of a session as this panel knows it: what was sent before it was shared, or while it was, goes by the name from then. */
export function allOutgoingIn(all: Where, rec: Rec): Outgoing[] {
  const id = readAs(rec)
  if (!id) return []
  return [...rec.ownId && rec.ownId !== id ? outgoingIn(all, { ...rec, id: rec.ownId }, isWritable(rec)) : [], ...outgoingIn(all, { ...rec, id }, isWritable(rec))]
}

/** Whether some of that is in the panel alone: it did not arrive, or nobody knows whether it did, or it has not left yet. */
export const isLeftHere = (all: Where, rec: Rec): boolean => allOutgoingIn(all, rec).some(({ tone, waits }) => tone === 'failed' || tone === 'unsure' || waits === true)

const WAIT_FOR_SENT = 10 * 60_000

/**
 * The messages that the conversations still do not show, now that this one was read. Each turn in it that this person
 * wrote from the panel, or in one that is on no server anything that they said, after what was newest when a message was sent, is one of them, the oldest first. Nobody waits
 * longer than ten minutes: its computer may never have said so. Only one that waits in a chat stands for as long as it does.
 * @param id the session's
 * @param turns all that is read of its conversation, oldest first
 */
export function stillSent(sent: Sent[], id: string, turns: GivenTurn[], me: string, now: number): Sent[] {
  let used = -1
  return sent.filter((one) => {
    if (one.id !== id) return true
    const first = Math.max(used, turns.findIndex((turn) => turn.id === one.after)) + 1
    const arrived = turns.findIndex((turn, index) => index >= first && turn.from === 'person' && (turn.by ? turn.by.id === me : isUnshared(id)))
    if (arrived !== -1) used = arrived
    return arrived === -1 && (one.waits === true || now - one.at < WAIT_FOR_SENT)
  })
}
