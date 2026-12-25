/**
 * Instead of Orca's `session-scanner-orca-journal-worker.ts`, which has another thread read what is said in Orca's own
 * chats, as `database-client.mjs` is instead of the one for the databases of agents.
 */
import { handleOrcaJournalSqliteRequest } from './session-scanner-orca-journal-sqlite-dispatch'

function ask(request) {
  const answer = handleOrcaJournalSqliteRequest({ id: 0, ...request })
  if (!answer.ok) throw new Error(answer.error)
  return answer.value
}

export async function discoverOrcaJournalRowsViaWorker({ issues, signal: _, ...request }) {
  const { rows, issues: found } = ask({ kind: 'orcaJournalDiscover', ...request })
  issues.push(...found)
  return rows
}
export const parseOrcaJournalSessionViaWorker = async ({ signal: _, ...request }) => ask({ kind: 'orcaJournalParse', ...request })
export const captureOrcaJournalSessionViaWorker = async ({ signal: _, ...request }) => ask({ kind: 'orcaJournalCapture', ...request })
