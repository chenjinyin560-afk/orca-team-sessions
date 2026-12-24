/**
 * What an agent on a computer behind SSH or in WSL would like to have sent, as long as its person has not opened it: the team server is told
 * that there is a draft, and the words lie here. Their Orca asks for them once they open it (src/cli/words-there.ts), and says when
 * it has them; what nobody ever opens goes after a few days.
 */
import { randomBytes } from 'node:crypto'
import { readFileSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { DOORS, namesIn, writePrivately } from './place.mjs'

const FOLDER = path.join(DOORS, 'words')
const KEPT_FOR = 3 * 24 * 3_600_000
/** Only what was made here is a name: it becomes a path. */
const NAME = /^[0-9a-f]{32}$/
const fileOf = (name) => {
  if (typeof name !== 'string' || !NAME.test(name)) throw new Error('没有这一份')
  return path.join(FOLDER, `${name}.json`)
}

/** @param {{ text: string, params: object }} words @returns {string} by what name they are asked for */
export function keepWords(words) {
  for (const one of namesIn(FOLDER)) {
    const file = path.join(FOLDER, one)
    if (Date.now() - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) > KEPT_FOR) rmSync(file, { force: true })
  }
  const name = randomBytes(16).toString('hex')
  writePrivately(fileOf(name), JSON.stringify(words))
  return name
}

/** @returns {{ text: string, params: object }} */
export function wordsOf(name) {
  const file = fileOf(name)
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error('写的字不在那台电脑上了，放了超过 3 天。让 AI 再放一次')
  }
}

export const forgetWords = (name) => rmSync(fileOf(name), { force: true })
