/** What to tell about something that took long, once it has ended: the session or computer it was about is named, as this person may be elsewhere by now. */
import type { Delivery, Job, Shared, TakenOver, WorkspaceChoice } from '../../protocol'
import { shareTold } from './share-form'
import { WAITS_FOR_ALL } from './waits-for-all'
import { takenOverTold, type TakingOver } from './take-over-form'

/** `prompt`: for an agent that may not have got it, to be copied. */
export type Told = { tone: 'ok' | 'warn' | 'danger'; text: string; prompt?: string } | null

export const DOING = { share: '正在共享', takeOver: '正在接管', connect: '正在连接', say: '正在送' }

/** What a button says while its job goes on. */
export const doingWords = (job: Job) => (job.work.kind === 'takeOver' && job.waits ? WAITS_FOR_ALL : `${DOING[job.work.kind]}…`)

/** The job that goes on for this thing, if any: its button says so, and no other button does. */
export const goingOn = (jobs: Job[], kind: Job['work']['kind'], about: string) => jobs.find((job) => job.state === 'running' && job.work.kind === kind && job.about === about)

/**
 * null: there is nothing to tell, as the conversation shows a message that arrived.
 * @param choices the workspaces as they were read last, to say by name where a session was copied to
 */
export function wordsOf(job: Job, choices: WorkspaceChoice[] = []): Told {
  const { title } = job.work
  const name = title ? `「${title}」` : ''
  if (job.state === 'failed') {
    const { kind, text } = job.failure ?? { kind: 'failed', text: '没有做成' }
    const tone = kind === 'unsure' ? 'warn' : 'danger'
    if (job.work.kind === 'say') return { tone, text: kind === 'unsure' ? `不确定发到${name}的那句话送到没有：${text}。先看一眼对话，再决定要不要重发` : `发到${name}的那句话没发出去：${text}` }
    if (job.work.kind === 'connect') return { tone, text: `${name}没有连上：${text}` }
    const prompt = job.work.kind === 'takeOver' ? (job.result as TakenOver | undefined)?.handedOff?.prompt : undefined
    return { tone, text: `${name}${text}`, ...(prompt && { prompt }) }
  }
  if (job.work.kind === 'share') {
    const { told, caution } = shareTold(title, job.result as Shared)
    return { tone: caution ? 'warn' : 'ok', text: `${told}${caution}` }
  }
  if (job.work.kind === 'takeOver') {
    const { told, caution, prompt } = takenOverTold({ title }, choices, job as TakingOver)
    return { tone: caution ? 'warn' : 'ok', text: `${told}${caution}`, ...(prompt && { prompt }) }
  }
  if (job.work.kind === 'connect') return { tone: 'ok', text: `${name}已连接。` }
  return (job.result as Delivery).outcome === 'repeated' ? { tone: 'ok', text: `发到${name}的那句话之前已经送到了，没有再送一遍。` } : null
}
