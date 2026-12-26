/** What the team server asks of this Orca: to open a session for a teammate's message, to tell of the messages that wait in one, or to say that it is there. */
import { logged, wentWrong } from '../../host/reports/why.mjs'
import { isOurs, sentenceOf } from '../../host/sentences.mjs'
import { NotReadyError } from '../computers'
import { NoWayInError } from '../session-opener'
import { NotHereError } from '../queue-keeper'
import type { HostCall } from '../team'
import { BegunError } from './begun'
import { callOf } from './pages'
import type { Parts } from './parts'
import { answerAboutQueue, CLAIM_LIMIT, isAboutQueues } from './queue-requests'

export async function answerServer(parts: Parts, { callId, method, params }: HostCall): Promise<void> {
  const { orca, team, computers } = parts
  const ofPage = callOf(method, parts)
  let answer
  try {
    let value: unknown = null
    if (isAboutQueues(method)) value = await answerAboutQueue(parts, method, params, callId)
    else if (method === 'open') value = await computers.open(params.hostId, params.sessionId, { isOwners: Boolean(params.addsFolder) })
    else if (ofPage) value = await ofPage(params, () => team.link.call('POST', `/api/calls/${callId}/claim`, {}, { timeout: CLAIM_LIMIT }))
    else if (method !== 'ping') throw new Error(`这个版本不认识 ${method}，请更新插件`)
    answer = { value: value ?? null }
  } catch (error) {
    answer = { error: { code: error instanceof NotReadyError || error instanceof NoWayInError || error instanceof NotHereError || error instanceof BegunError ? error.code : 'failed', message: sentenceOf(error as Error) } }
    if (!isOurs(error as Error)) logged(orca.log, `${method}：${(error as Error).stack}`, { what: method, error })
  }
  await team.link.call('POST', `/api/calls/${callId}`, answer).catch((error: Error) => wentWrong(orca.log, `回复 ${method} 失败`, error))
}
