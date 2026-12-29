/** For whoever sends words of a session to somewhere else than to the team: what takes the secrets of this computer out of them. */
import { homedir } from 'node:os'
import { accountOf } from './account-files.mjs'
import { sourceOf } from './agents.mjs'
import { createCleaner, storeOf } from './clean.mjs'

/**
 * Knows the passwords of the projects that the session has been in, and the account that its agent runs with.
 * @param {{ id: string, cwd: string, file: string, folders: string[], accountRecords: object[] }} session as `describeSession` gives it
 */
export async function cleanerOf(session) {
  const cleaner = await createCleaner({ projectRoot: session.cwd, folders: session.folders, home: homedir(), storeDir: storeOf(session) })
  for (const record of [...session.accountRecords, await accountOf(sourceOf(session.id).agent.kind)]) cleaner.learn(record)
  return cleaner
}
