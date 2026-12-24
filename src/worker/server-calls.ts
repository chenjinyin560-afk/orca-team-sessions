/** What the team server asks of this Orca: to open a session for a teammate's message, or to say that it is there. */
import { NotReadyError } from '../computers'
import { NoWayInError } from '../session-opener'
import type { HostCall } from '../team'
import type { Parts } from './parts'

export async function answerServer({ orca, team, computers }: Parts, { callId, method, params }: HostCall): Promise<void> {
  let answer
  try {
    if (method === 'open') await computers.open(params.hostId, params.sessionId)
    else if (method !== 'ping') throw new Error(`这个版本不认识 ${method}，请更新插件`)
    answer = { value: null }
  } catch (error) {
    answer = { error: { code: error instanceof NotReadyError || error instanceof NoWayInError ? error.code : 'failed', message: (error as Error).message } }
  }
  await team.link.call('POST', `/api/calls/${callId}`, answer).catch((error: Error) => orca.log(`回复 ${method} 失败：${error.message}`))
}
