/** What is different between two versions of a skill: which files, and in each the lines that went and those that came. */
import { markOf, textOf } from './package.mjs'

/** How many lines of one file are told; how many of both sides together may be compared one with the other. */
const [MOST_TOLD, MOST_COMPARED] = [200, 4_000_000]

/**
 * `how`: in words, as 改了 6 行. `lines`: each begins with `+`, `-` or a blank; none for a file that is no text. `isCut`: there are more.
 * @typedef {{ path: string, how: string, runs: boolean, lines: string[], isCut: boolean }} FileChange
 */

/**
 * @param {import('./package.mjs').PackageFile[]} before @param {import('./package.mjs').PackageFile[]} after
 * @returns {FileChange[]} what runs stands first
 */
export function changesBetween(before, after) {
  const [old, now] = [before, after].map((files) => new Map(files.map((file) => [file.path, file])))
  const names = [...new Set([...now.keys(), ...old.keys()])].filter((name) => {
    const [was, is] = [old.get(name), now.get(name)]
    return !was || !is || markOf(was.data) !== markOf(is.data)
  })
  const changes = names.map((path) => {
    const [was, is] = [old.get(path), now.get(path)]
    const [one, other] = [was, is].map((file) => (file ? textOf(file.data) : ''))
    const runs = Boolean((is ?? was)?.runs)
    if (one === null || other === null) return { path, how: !was ? '新加的' : !is ? '删掉了' : '换掉了', runs, lines: [], isCut: false }
    const lines = linesBetween(one.split(/\r\n?|\n/), other.split(/\r\n?|\n/))
    const [added, gone] = ['+', '-'].map((sign) => lines.filter((line) => line[0] === sign).length)
    const how = !was ? '新加的' : !is ? '删掉了' : gone === 0 ? `加了 ${added} 行` : added === 0 ? `去掉 ${gone} 行` : `改了 ${Math.max(added, gone)} 行`
    return { path, how, runs, lines: lines.slice(0, MOST_TOLD), isCut: lines.length > MOST_TOLD }
  })
  return changes.sort((one, other) => Number(other.runs) - Number(one.runs) || (one.path < other.path ? -1 : 1))
}

/** The lines that differ, with one that stays before and after each group of them. */
function linesBetween(before, after) {
  let [start, end] = [0, 0]
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  const [old, now] = [before.slice(start, before.length - end), after.slice(start, after.length - end)]
  const middle = old.length * now.length > MOST_COMPARED ? [...old.map((line) => `-${line}`), ...now.map((line) => `+${line}`)] : compared(old, now)
  const all = [...(start > 0 ? [` ${before[start - 1]}`] : []), ...middle, ...(end > 0 ? [` ${before[before.length - end]}`] : [])]
  return all.filter((line, at) => line[0] !== ' ' || [all[at - 1], all[at + 1]].some((next) => next !== undefined && next[0] !== ' '))
}

/** By the longest run of lines that both have in the same order. */
function compared(old, now) {
  const width = now.length + 1
  const same = new Uint32Array((old.length + 1) * width)
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = now.length - 1; j >= 0; j--) same[i * width + j] = old[i] === now[j] ? same[(i + 1) * width + j + 1] + 1 : Math.max(same[(i + 1) * width + j], same[i * width + j + 1])
  }
  const lines = []
  let [i, j] = [0, 0]
  while (i < old.length || j < now.length) {
    if (i < old.length && j < now.length && old[i] === now[j]) {
      lines.push(` ${old[i++]}`)
      j++
    } else if (j === now.length || (i < old.length && same[(i + 1) * width + j] >= same[i * width + j + 1])) lines.push(`-${old[i++]}`)
    else lines.push(`+${now[j++]}`)
  }
  return lines
}
