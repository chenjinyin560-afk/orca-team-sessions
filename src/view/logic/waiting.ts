/**
 * What a session that waits for its owner waits for, in words: that they allow a step, or that they answer what its agent
 * asks. Of one whose step nobody told of, only that it waits is known.
 */
import { isClaude } from '../../agents'
import type { Doing, Question, Session } from '../../protocol'
import { inSentences } from './sentences'
import { ago } from './time'
import { activity, isDelegated } from './work'

/** `inChat`: whether it runs in a chat of Orca's or in a terminal there; nothing where that is not known. */
type Waiting = Pick<Session, 'agent' | 'mine' | 'owner' | 'doing'> & { inChat?: boolean | null }

/** The step with which Claude Code asks: there is nothing to allow. */
export const isAsking = (step: { name: string } | null | undefined): boolean => step?.name === 'AskUserQuestion'
const nameOf = ({ mine, owner }: Pick<Waiting, 'mine' | 'owner'>) => (mine ? '你' : owner)

/**
 * The step that it waits at. Claude Code notes itself that it waits, and stops at a step for that. Of another agent only
 * Orca knows it, and only that it needs a person: neither that this is to allow the step that is open, nor since when.
 */
const waitsAt = ({ agent, doing }: Pick<Waiting, 'agent' | 'doing'>) => (isClaude(agent) ? doing : null)

/** The sign on its row. */
export function waitsWords(session: Waiting): string {
  const [who, step] = [nameOf(session), waitsAt(session)]
  if (!step) return `在等${who}`
  return isAsking(step) ? `AI 在问${who}` : `要${who}本人批准`
}

/** For whoever points at that sign: who can go on with it, and where. */
export function waitsHint(session: Waiting): string {
  const [{ mine, owner, inChat }, step] = [session, waitsAt(session)]
  const there = typeof inChat === 'boolean' ? `到这个会话的${inChat ? '聊天' : '终端'}里` : '到 Orca 的这个会话里'
  if (isAsking(step)) return mine ? `${there}回答，它才往下做。` : `只有 ${owner} 能在自己的电脑上回答。知道答案的话，直接告诉他。`
  if (!step) return mine ? `${there}看它在等什么。` : `只有 ${owner} 能在自己的电脑上处理，别人不能替。`
  return mine ? `${there}点同意，它才往下做。` : `只有 ${owner} 能在自己的电脑上点同意，别人不能替。`
}

/** Several questions at once are told apart by numbers. */
const numbered = (words: string[]): string => (words.length > 1 ? words.map((one, at) => `${at + 1}. ${one}`).join(' ') : words[0] ?? '')
const asked = (asks: Question[]): string => numbered(asks.map(({ text }) => text).filter(Boolean))

/** Since when. Not known where a subagent has come to a step of its own: only when that one was sent off is told. */
export function waitsSince(session: Pick<Waiting, 'agent' | 'doing'>): number | undefined {
  const step = waitsAt(session)
  return step && !isDelegated(step) ? step.at : undefined
}

/** What it waits for, in one line of a list: what is asked, or what is to be allowed. */
export function waitsFor(doing: Doing): string {
  const question = asked(doing.asks ?? [])
  return question ? `问：${question}` : activity(doing, true)
}

/** The same under its conversation, and as `note` what can be chosen from and since when it waits. */
export function waitingLine(session: Waiting, now: number): { text: string; note: string } {
  const [who, { agent, doing }] = [nameOf(session), session]
  const [asks, at] = [doing?.asks ?? [], waitsSince(session)]
  const question = asked(asks)
  const choices = asks.every(({ options }) => options.length > 0) ? numbered(asks.map(({ options }) => options.join(' / '))) : ''
  return {
    text: question ? `AI 在问${who}：${question}` : isAsking(doing) ? `AI 有问题要问${who}` : `${isClaude(agent) ? `等${who}本人确认` : `在等${who}本人`}${doing ? `：${activity(doing, true)}` : ''}`,
    note: inSentences([choices && `可以选：${choices}`, at && `${ago(at, now)}开始等的`])
  }
}
