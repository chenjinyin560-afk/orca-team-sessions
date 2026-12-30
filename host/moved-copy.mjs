/**
 * Has a session go on in another folder, as its own is gone: in a new file of its agent's, under another name, as Orca lets
 * nobody else go on with one that a chat has which it cannot start any more. Whoever has the session takes the new one for the
 * same, see `Library.goesOn`. So all that was said stands in it as the agent wrote it, also what was said before it was
 * compacted, and is not made anew as for somebody who takes a session over (written-copy.mjs). The file from before stays.
 * The same where its folder is there, and only the workspace was taken out of Orca, which that chat needs: then nothing about
 * the session is another, and nothing is said of it in there.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { claudeDirsToWrite } from './agent-homes.mjs'
import { CLAUDE, isClaude, sourceIdOf, sourceOf } from './agents.mjs'
import { CODEX, linesOf } from './codex-files.mjs'
import { writeCodexLines } from './codex-session.mjs'
import { gitState, parse, writeSessionText } from './files.mjs'
import { MOVED, movedWords } from './moved.mjs'
import { nameOfFolder } from './repository.mjs'

const NEW_FOLDER = (before, now) => `（这个会话原来的文件夹 ${before} 不在了，从这里开始在 ${now} 里接着做。之前读过、改过的文件可能和这里不一样，改代码前先看一下 git 状态和文件内容。）`

/** Whether a session of this agent can go on like that. */
export const canMove = ({ kind }) => [CLAUDE.kind, CODEX.kind].includes(kind)

/**
 * @param {{ id: string, file: string, cwd: string, title: string }} session as `describeSession` gives it
 * @param {string | null} folder where it goes on; null: where it is
 * @param {string} place what its owner knows that by
 * @returns {Promise<{ goesOnIn: string, said: string }>} what it is called from now on, see agents.mjs; and what is to be read of that, see moved.mjs: '' where it stays in its folder
 */
export async function writeMoved(session, otherFolder, place) {
  const folder = otherFolder ?? session.cwd
  if (!canMove(sourceOf(session.id).agent)) throw new Error('只有 Claude 和 Codex 的会话能换到别的文件夹里接着用')
  if (!existsSync(folder)) throw new Error(`这台电脑上没有文件夹 ${folder}`)
  const now = randomUUID()
  const moved = otherFolder === null ? null : { from: nameOfFolder(session.cwd), now: place, at: new Date().toISOString() }
  const said = moved ? movedWords(moved) : ''
  if (isClaude(sourceOf(session.id).agent)) {
    const places = claudeDirsToWrite()
    if (places.length === 0) throw new Error('这台电脑上没有找到 Claude Code')
    const { branch } = await gitState(folder)
    await writeSessionText(places, folder, now, claudeText(await readFile(session.file, 'utf8'), session, { now, folder, branch, moved }))
    return { goesOnIn: sourceIdOf(CLAUDE, now), said }
  }
  await writeCodexLines(codexLines(await linesOf(session), sourceOf(session.id).id, { now, folder, moved }), { sessionId: now, title: session.title })
  return { goesOnIn: sourceIdOf(CODEX, now), said }
}

/** Codex tells the model by itself in which folder it is now. A session names itself in its first line, and in what its steps came to. That it was moved stands in the last line that there was: no line is added, as Codex has to know each. */
function codexLines([first, ...rest], id, { now, folder, moved }) {
  const { payload, ...meta } = parse(first)
  const named = (what, names) => ({ ...what, ...Object.fromEntries(names.filter((name) => what[name] === id).map((name) => [name, now])) })
  const lines = [
    JSON.stringify({ ...meta, payload: { ...named(payload, ['id', 'session_id']), cwd: folder } }),
    ...rest.map((line) => {
      const record = line.includes(id) ? parse(line) : null
      return record?.payload?.thread_id === id ? JSON.stringify({ ...record, payload: named(record.payload, ['thread_id']) }) : line
    })
  ]
  if (!moved) return lines
  const last = lines.findLastIndex((line) => parse(line)?.payload)
  lines[last] = JSON.stringify({ ...parse(lines[last]), [MOVED]: moved })
  return lines
}

/** What Claude Code itself writes for `--fork-session` is the same but for the names of the records: those stay here, so that whoever has read them knows them again. */
function claudeText(text, { id, cwd }, { now, folder, branch, moved }) {
  const lines = []
  let last = null
  for (const line of text.split('\n')) {
    const record = parse(line)
    if (!record) continue
    if (record.sessionId === id) record.sessionId = now
    const way = typeof record.cwd === 'string' ? path.relative(cwd, record.cwd) : '..'
    if (!path.isAbsolute(way) && way.split(path.sep)[0] !== '..') record.cwd = path.join(folder, way)
    if (record.uuid && !record.isSidechain) last = record
    lines.push(JSON.stringify(record))
  }
  if (!last) throw new Error('没有读到这个会话的内容')
  if (!moved) return `${lines.join('\n')}\n`
  // Claude reads it, and does not show it as something that a person said.
  const note = {
    parentUuid: last.uuid, isSidechain: false, userType: 'external', cwd: folder, sessionId: now, version: last.version, gitBranch: branch, type: 'user',
    message: { role: 'user', content: NEW_FOLDER(cwd, folder) }, isMeta: true, uuid: randomUUID(), timestamp: moved.at, [MOVED]: moved
  }
  return `${[...lines, JSON.stringify(note)].join('\n')}\n`
}
