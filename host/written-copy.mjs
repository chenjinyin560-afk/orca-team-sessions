/**
 * Writes a conversation into an agent's own files on this computer, so that the agent goes on with it as it is, like with
 * one of its own. Which agents that can be done for, is known here alone; for any other the conversation is left as a
 * record, see hand-off.mjs.
 */
import { homedir } from 'node:os'
import { claudeDirsToWrite, codexHomeToWrite } from './agent-homes.mjs'
import { localize } from './clean.mjs'
import { writeCodexSession } from './codex-session.mjs'
import { buildSession } from './conversation.mjs'
import { projectFolders, writeSession } from './files.mjs'

/**
 * @typedef {{ sessionId: string, cwd: string, branch: string, version: string, title: string, note: string }} Copy
 *   `version`: of the program that wrote the session; `note`: what the agent is told last of what is different here
 */

/** By kind. `places`: the folders in which it keeps its sessions here. */
const WRITERS = {
  claude: { places: claudeDirsToWrite, write: writeForClaude },
  codex: { places: () => [codexHomeToWrite()].filter(Boolean), write: ([home], items, copy) => writeCodexSession(home, localize(items, { projectRoot: copy.cwd, home: homedir() }), copy) }
}

/** @param {{ kind: string }} agent @returns {null | ((items: object[], copy: Copy) => Promise<void>)} null: not for this agent, or it has no folder here */
export function writerFor({ kind }) {
  const { places, write } = WRITERS[kind] ?? {}
  const there = places?.() ?? []
  return there.length === 0 ? null : (items, copy) => write(there, items, copy)
}

async function writeForClaude(dirs, items, copy) {
  const { sessionId, cwd } = copy
  const places = { projectRoot: cwd, home: homedir(), storeDir: (await projectFolders(dirs, cwd))[0] }
  await writeSession(dirs, cwd, sessionId, buildSession(localize(items, places), copy))
}
