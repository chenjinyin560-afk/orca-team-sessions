/** What goes over the line between the panel and the worker about what waits for this person at the server; see `server/session-circle/`. */
import type { Answer, Person } from '../protocol'

/**
 * What waits for this person at the server. `block` and `kind` say what it is, and with that what its row looks like.
 * `sessionId`: by what the server calls it. `quote`: what was said, or what else there is to know. `isNews`: nothing is
 * to be done about it.
 */
export type InboxItem = { id: number; key: string; block: string; kind: string; by: Person | null; sessionId: string | null; at: number; text: string; quote: string; about: Record<string, unknown>; isNews: boolean }

declare module 'orca' {
  interface PluginRequests {
    /** The newest first. */
    'session-circle.inbox': { output: Answer<InboxItem[]> }
    /** They were read, or are not to be there any more. */
    'session-circle.away': { input: { ids: number[] }; output: Answer<null> }
  }
}
