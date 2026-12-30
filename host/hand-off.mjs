/**
 * Leaves a conversation on this computer for an agent of any kind to go on with: a file, its pictures beside it, and the
 * prompt that points to it. What is older than a week is deleted: whoever went on with it has long read it.
 */
import { readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { handOffPrompt } from './hand-off-prompt.mjs'
import { leftBehind } from './left-behind.mjs'
import { savePictures } from './pictures.mjs'
import { recordFolder, recordName } from './record-file.mjs'
import { entriesOf, recordOf, timeOf } from './record.mjs'
import { savePrivately } from './state-file.mjs'

const HOUR = 3_600_000
const KEPT_FOR = 7 * 24 * HOUR

/**
 * @param {{ items: object[], earlier: object[], pictures: Map<string, object[]> }} said the conversation, with the folders of this
 *   computer in it: what the agent had in mind last, and what was before. `pictures`: those that are on this computer, see pictures.mjs
 * @param {{ session: object, agent: string, people?: string[], isMine: boolean, project: string, warnings: string[], isSameFolder: boolean }} how
 *   `session`: what the server says of it; `agent`: the name of the one that it is a session of; `people`: who is in the
 *   team; `isSameFolder`: it was in the folder where it is to go on. The others are said by whoever asks, see `record` in src/hand-offs.ts
 * @param {(name: string) => Promise<unknown>} [beforeWritten] hears what the file will be called
 * @returns {Promise<{ file: string, prompt: string }>}
 */
export async function handOff({ items, earlier, pictures }, { session: { owner, title, remote, branch, commit }, agent, people, isMine, project, warnings, isSameFolder }, beforeWritten = async () => {}) {
  const session = { owner, isMine, agent, title, project: remote || project, branch, commit }
  const name = recordName(project)
  const file = path.join(recordFolder(), name)
  const beside = path.join(recordFolder(), path.parse(name).name)
  await beforeWritten(name)
  const { items: all, saved } = await savePictures([...earlier, ...items], pictures, beside)
  const entries = entriesOf(all, { owner, agent, people })
  const currentFrom = entriesOf(all.slice(0, earlier.length), { owner, agent, people }).length
  const facts = [['会话的主人', owner], ['AI 工具', agent], ['项目', session.project], ['分支', branch], ['提交', commit], ['保存于', timeOf(Date.now())]]
  const { text, ...record } = recordOf(entries, { title, facts, notes: [...(saved > 0 ? [`图片在旁边的文件夹里：${beside}`] : []), ...lackingWords(leftBehind(all))], currentFrom })
  await savePrivately(file, text)
  return { file, prompt: handOffPrompt({ file, pictures: saved > 0 ? beside : null, record, entries, session, warnings, isSameFolder }) }
}

/** What an agent would look for in vain: where it was, that is said, too. */
function lackingWords({ pictures, cut }) {
  const lacks = [pictures > 0 && `${pictures} 张图片`, cut > 0 && `${cut} 处太长的内容后面的部分`].filter(Boolean)
  return lacks.length > 0 ? [`没有带过来的：${lacks.join('，')}。原来的位置写着。`] : []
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
    if (info && Date.now() - info.mtimeMs > KEPT_FOR) await rm(file, { recursive: true, force: true }).catch(() => {})
  }))
}
