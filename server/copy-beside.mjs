/**
 * All data is copied into one file beside the one that it is in, for whoever wants to go back to it: before something is
 * deleted that may be nowhere else. It has everything in it, and only whoever runs the server may read it. It gets its name
 * once it is whole. Until then it is called as each of them is, so that no more than one half of a copy can ever lie there.
 */
import { execFile } from 'node:child_process'
import { closeSync, fsyncSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const PROGRAM = fileURLToPath(new URL('./copy-now.mjs', import.meta.url))
const halfOf = (file) => path.join(path.dirname(file), 'team-sessions.half-a-copy')

/** @param {string} file the data; '' where it is in none @param {string} before what it is made before, as its name says */
function placeBeside(file, before) {
  if (!file) throw new Error('数据不在文件里')
  return path.join(path.dirname(file), `team-sessions.before-${before}-${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}.db`)
}

/** Nothing else is done until it is there: for before the server listens. @returns {string} where it is */
export function copyBeside(file, before) {
  const place = placeBeside(file, before)
  copyTo(file, place)
  return place
}

/**
 * In a process of its own, as the server has to answer meanwhile: 1 GB takes from 10 seconds to 40. What is written in that time may
 * be in it, or not. The online backup of SQLite is no way: it begins anew whenever another connection has written something.
 * @returns {{ copied: Promise<string>, stop: () => void }} where it is
 */
export function copyMeanwhile(file, before) {
  const place = placeBeside(file, before)
  let program
  const copied = new Promise((resolve, reject) => {
    program = execFile(process.execPath, ['--no-warnings', PROGRAM, file, place], (error, _, said) => {
      if (!error) return resolve(place)
      dropHalf(file) // it was stopped, and could not do that itself
      reject(new Error(said.trim() || '中途停下来了'))
    })
  })
  return { copied, stop: () => void program.kill() }
}

/** What there is of a copy that did not come to its end, as the power failed. */
export function dropHalf(file) {
  for (const end of ['', '-journal']) rmSync(halfOf(file) + end, { force: true })
}

export function copyTo(file, place) {
  const half = halfOf(file)
  dropHalf(file)
  writeFileSync(half, '', { flag: 'wx', mode: 0o600 }) // before there is anything in it, nobody else may read it
  try {
    reading(file, (data) => data.prepare('VACUUM INTO ?').run(half))
    if (reading(half, (copy) => copy.prepare('PRAGMA quick_check').get().quick_check) !== 'ok') throw new Error('存下来的不完整')
    toDisk(half, 'r+')
    renameSync(half, place)
    if (process.platform !== 'win32') toDisk(path.dirname(place), 'r') // its name; Windows opens no folder for that
  } catch (error) {
    dropHalf(file)
    throw error
  }
}

/** Whatever was written there is not only in memory any more. */
function toDisk(place, how) {
  const opened = openSync(place, how)
  try {
    fsyncSync(opened)
  } finally {
    closeSync(opened)
  }
}

/** Reads from this file, and changes nothing in it. @template T @param {(data: DatabaseSync) => T} work @returns {T} */
export function reading(file, work) {
  const data = new DatabaseSync(file, { readOnly: true })
  try {
    return work(data)
  } finally {
    data.close()
  }
}
