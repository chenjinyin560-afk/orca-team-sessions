/** The panel keeps what this person wrote and did not send by itself. That a login has ended only the worker knows for sure. */
import type { OrcaWorkerApi } from 'orca/worker'
import { DRAFT } from '../protocol'

/** With the login goes what was written into the team's sessions. */
export async function forgetDrafts({ storage }: OrcaWorkerApi): Promise<void> {
  for (const key of await storage.keys()) {
    if (key.startsWith(DRAFT)) await storage.delete(key)
  }
}
