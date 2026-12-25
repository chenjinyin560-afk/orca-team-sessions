/** The files of a skill as they are shown: what runs first, then its own words, then the rest. Only shown: nothing of it is run or opened. */
import { type PackageFile, textOf } from '../../host/skills/package.mjs'
import type { ShownFile } from './protocol'

/** Orca lets an answer have 1 MiB, and a page draws no text of a megabyte. */
const [MOST_OF_ONE, MOST_OF_ALL] = [60_000, 260_000]

/** So many letters at a time of one that is longer than a list shows. */
const MORE = 200_000

export function moreOf(files: PackageFile[], path: string, from: number): { text: string; isEnd: boolean } {
  const file = files.find((one) => one.path === path)
  const text = file && textOf(file.data)
  if (typeof text !== 'string') throw new Error('这个文件现在读不到了，重新打开看一眼')
  return { text: text.slice(from, from + MORE), isEnd: from + MORE >= text.length }
}

const rank = ({ path, runs }: PackageFile) => (runs ? 0 : path === 'SKILL.md' ? 1 : 2)

export function shownFiles(files: PackageFile[]): ShownFile[] {
  let left = MOST_OF_ALL
  return files.toSorted((one, other) => rank(one) - rank(other) || (one.path < other.path ? -1 : 1)).map(({ path, data, runs }) => {
    const text = textOf(data)
    const shown = text?.slice(0, Math.min(MOST_OF_ONE, left)) ?? null
    left -= shown?.length ?? 0
    return { path, size: data.length, runs, text: shown, isCut: text !== null && shown !== null && shown.length < text.length }
  })
}
