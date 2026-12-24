/**
 * How often the skills that came from the team, or were given to it, are used on this computer: a number for each day, and
 * nothing else. In which session that was, by whom, and what was said there, is not kept, not even here.
 *
 * Claude Code writes a step `Skill` with the name of the skill when its agent takes one, and the name of the command when
 * a person types it; Codex puts the skill itself into the conversation, with its name in front. Of other agents nobody
 * writes it down, so that they are not counted.
 */
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { claudeDirs, filesBelow, FileFollower } from '../files.mjs'

const DAY = 86_400_000
/** What was not written to since so long has been counted, or is from before anybody counted. */
const RECENT = 2 * DAY
/** A session of many megabytes is not read as a whole for this; what is new in it is. */
const MOST_AT_ONCE = 32 * 1024 * 1024
const MOST_KNOWN = 2_000

/** The names in one line of a session's file. @returns {string[]} */
export function namesUsedIn(line) {
  if (line.includes('"Skill"')) {
    try {
      const { message } = JSON.parse(line)
      return Array.isArray(message?.content) ? message.content.flatMap((block) => (block?.type === 'tool_use' && block.name === 'Skill' ? String(block.input?.skill ?? block.input?.command ?? '') : [])) : []
    } catch {
      return []
    }
  }
  const [, typed] = line.includes('"type":"user"') ? /<command-name>\/([\w.-]+)<\/command-name>/.exec(line) ?? [] : []
  const [, given] = /<skill>\\n<name>([\w.-]+)<\/name>/.exec(line) ?? []
  return [typed ?? given ?? []].flat()
}

/**
 * Reads what was added to the sessions since it looked last.
 * @param {Record<string, number>} counted how far each file was read, by its name, and under '' when that was; it is brought up to date
 * @param {Map<string, string>} wanted the skills that count, by the names that agents know them by: what the team server calls each
 * @returns {Promise<{ id: string, day: number, count: number }[]>}
 */
export async function countUses(counted, wanted, { env = process.env, home = homedir() } = {}) {
  const [since, lookedAt] = [Date.now() - RECENT, counted[''] ?? Date.now()]
  const folders = [...claudeDirs(env, home).map((dir) => path.join(dir, 'projects')), path.join(env.CODEX_HOME || path.join(home, '.codex'), 'sessions')]
  /** @type {Map<string, number>} */
  const uses = new Map()
  for (const folder of folders) {
    for (const file of await filesBelow(folder)) {
      if (!file.endsWith('.jsonl')) continue
      const info = await stat(file).catch(() => null)
      if (!info || info.mtimeMs < since) continue
      // One that was begun since the last look counts as a whole. Any other that was not known counts from now on: what was said in it before is from before anybody counted.
      const from = counted[file] ?? (info.birthtimeMs > lookedAt ? 0 : info.size)
      counted[file] = info.size
      if (from >= info.size || wanted.size === 0) continue
      const reader = new FileFollower(file, { from: Math.max(from, info.size - MOST_AT_ONCE), end: info.size })
      const day = Math.floor(info.mtimeMs / DAY)
      while (reader.behind) {
        const lines = await reader.read().catch(() => null)
        if (lines === null) break
        for (const line of lines) {
          for (const name of namesUsedIn(line)) {
            const id = wanted.get(name)
            if (id) uses.set(`${id} ${day}`, (uses.get(`${id} ${day}`) ?? 0) + 1)
          }
        }
      }
    }
  }
  delete counted['']
  for (const file of Object.keys(counted).slice(0, -MOST_KNOWN)) delete counted[file]
  counted[''] = Date.now()
  return [...uses].map(([key, count]) => ({ id: key.split(' ')[0], day: Number(key.split(' ')[1]), count }))
}
