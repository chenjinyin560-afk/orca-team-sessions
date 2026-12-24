/**
 * Leaves a conversation on this computer for an agent of any kind to go on with: a file, and the prompt that points to
 * it. What is older than a week is deleted: whoever went on with it has long read it.
 */
import { readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { handOffPrompt } from './hand-off-prompt.mjs'
import { recordFolder, recordName } from './record-file.mjs'
import { entriesOf, recordOf, timeOf } from './record.mjs'
import { savePrivately } from './state-file.mjs'

const HOUR = 3_600_000
const KEPT_FOR = 7 * 24 * HOUR

/**
 * @param {object[]} items the conversation, with the folders of this computer in it
 * @param {{ gets: 'latest' | 'full', session: object, agent: string, people?: string[], isMine: boolean, project: string, warnings: string[], isSameFolder: boolean, asks?: string }} how
 *   `session`: what the server says of it; `agent`: the name of the one that it is a session of; `people`: who is in the
 *   team; `isSameFolder`: it was in the folder where it is to go on; `asks`: what its owner says is still to do. The others are said by whoever asks, see `record` in src/hand-offs.ts
 * @param {(name: string) => Promise<unknown>} [beforeWritten] hears what the file will be called
 * @returns {Promise<{ file: string, prompt: string, hasAsks: boolean }>}
 */
export async function handOff(items, { gets, session: { owner, title, remote, branch, commit }, agent, people, isMine, project, warnings, isSameFolder, asks = '' }, beforeWritten = async () => {}) {
  const session = { owner, isMine, agent, title, project: remote || project, branch, commit }
  const entries = entriesOf(items, { owner, agent, people })
  const facts = [['会话的主人', owner], ['AI 工具', agent], ['项目', session.project], ['分支', branch], ['提交', commit], ['保存于', timeOf(Date.now())]]
  const { text, ...record } = recordOf(entries, { title, facts, asks })
  const name = recordName(project)
  const file = path.join(recordFolder(), name)
  await beforeWritten(name)
  await savePrivately(file, text)
  return { file, prompt: handOffPrompt({ gets, file, record, entries, session, warnings, isSameFolder, asks }), hasAsks: asks !== '' }
}

/** Until `signal` aborts: a program can run for months, and nobody may copy a session to its computer again. */
export function keepRecordsTidy(signal) {
  const looking = setInterval(removeOldRecords, HOUR).unref()
  signal.addEventListener('abort', () => clearInterval(looking), { once: true })
  return removeOldRecords()
}

/** One that cannot be deleted now, as something has it open on Windows, is deleted another time. */
async function removeOldRecords() {
  const names = await readdir(recordFolder()).catch(() => [])
  await Promise.all(names.map(async (name) => {
    const file = path.join(recordFolder(), name)
    const info = await stat(file).catch(() => null)
    if (info?.isFile() && Date.now() - info.mtimeMs > KEPT_FOR) await rm(file, { force: true }).catch(() => {})
  }))
}
