/**
 * Requests to Orca's runtime that change something, as it wants them: each with a name of its own, so that it is not done
 * twice, and with a mark that says what exactly was asked for (agent-session-mutation-envelope.ts in its source).
 */
import { createHash, randomUUID } from 'node:crypto'

/** What a message in a chat says, as Orca keeps it, and what Orca notes about where it came from. */
export type Body = { kind: string; role: string; blocks: { type: string; text?: string }[]; command?: unknown; skills?: unknown; from?: unknown; origin?: string }
/** Notes about a message that are not part of what it says (structured-agent-session-send-mutation.ts). */
const NOTES = ['from', 'typedBy', 'quoted', 'origin', 'asker', 'connectorConversation', 'leaveEligible', 'connectorDelivery', 'connectorClaim', 'carriedCards', 'carriedAskers', 'memorySource', 'triggeredBy', 'automationRun', 'itemOwner']

/** @param fence what the chat was said to go by; null for one that is to be made */
export function changeOf(method: string, sessionId: string, fields: Record<string, unknown>, fence: number | null) {
  return { envelope: { sessionId, clientOperationId: `${Date.now()}-${randomUUID().replaceAll('-', '')}`, expectedRuntimeFence: fence, payloadFingerprint: markOf(method, sessionId, fields) }, ...fields }
}

/** By this mark, Orca knows whether a message still says what somebody saw. */
export function markOfWords(sessionId: string, body: Body): string {
  return markOf('agentSession.send', sessionId, { body: Object.fromEntries(Object.entries(body).filter(([name]) => !NOTES.includes(name))) })
}

const markOf = (method: string, sessionId: string, fields: Record<string, unknown>) => createHash('sha256').update(inOrder({ method, sessionId, fields })).digest('hex')

/** JSON with the names of every object in the order of the alphabet, and none that has no value, so that both sides count the same mark. */
function inOrder(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null)
  if (Array.isArray(value)) return `[${value.map(inOrder).join(',')}]`
  const named = Object.entries(value).filter(([, held]) => held !== undefined).toSorted(([one], [other]) => (one < other ? -1 : 1))
  return `{${named.map(([name, held]) => `${JSON.stringify(name)}:${inOrder(held)}`).join(',')}}`
}
