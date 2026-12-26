/**
 * Instead of Orca's `session-scanner-opencode-sqlite-shared-client.ts`, which has another thread read the databases of
 * agents. Our program asks Orca's reader itself: it reads one session at a time, and few people have large ones.
 */
import { handleOpenCodeSqliteRequest } from './session-scanner-opencode-sqlite-dispatch'

async function ask(request) {
  const answer = await handleOpenCodeSqliteRequest({ id: 0, ...request })
  if (!answer.ok) throw new Error(answer.error)
  return answer.value
}

const CLIENT = {
  async list({ issues, signal: _, limit, ...request }) {
    const { candidates, issues: found } = await ask({ kind: 'list', limit: Number.isFinite(limit) ? limit : null, ...request })
    issues.push(...found)
    return candidates
  },
  parse: ({ signal: _, ...request }) => ask({ kind: 'parse', ...request }),
  capture: ({ signal: _, ...request }) => ask({ kind: 'capture', ...request }),
  readNativeChat: ask,
  readStoredSessionIds: (request) => ask({ kind: 'stored-session-ids', ...request }),
  readAntigravitySummaryWorkspaces: (request) => ask({ kind: 'antigravity-summary-workspaces', ...request }),
  readAntigravitySummaryTitles: (request) => ask({ kind: 'antigravity-summary-titles', ...request }),
  closeAntigravitySummaryWorkspaces: (dbPath) => ask({ kind: 'antigravity-summary-workspaces-close', dbPath })
}

export const getNativeOpenCodeSqliteClient = async () => CLIENT
