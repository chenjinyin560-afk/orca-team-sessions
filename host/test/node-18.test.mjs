/**
 * What is in host/ runs on every computer of theirs, with the Node that is there: 18.17 is enough. What only a newer one has fails
 * there in the middle of something, long after all was well here. `versions.test.mjs` goes the usual way with a real one; this
 * looks at all of the code, also at what that way does not come by.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const HOST = fileURLToPath(new URL('..', import.meta.url))
const NEWER = /\.(?:toSorted|toReversed|toSpliced|isSubsetOf|isSupersetOf|isDisjointFrom|symmetricDifference)\(|\b(?:Object|Map)\.groupBy\b|\bPromise\.(?:withResolvers|try)\b|\bArray\.fromAsync\b|\bimport\.meta\.(?:dirname|filename)\b|\bnavigator\./
/** Read whole from Orca, and only opened for what is in a database, which needs a newer Node anyway; and what only the plugin itself opens, in Orca, with Orca's own Node. */
const [NOT_OURS, ONLY_IN_ORCA] = [['vendor', 'test'], 'orca-side']

test('nothing in the program and in the command `team` needs a newer Node than 18.17', () => {
  const files = readdirSync(HOST, { recursive: true }).filter((file) => file.endsWith('.mjs') && ![...NOT_OURS, ONLY_IN_ORCA].includes(file.split(path.sep)[0]))
  assert.ok(files.length > 100, 'all of them are looked at')
  assert.deepEqual(files.filter((file) => readFileSync(path.join(HOST, file), 'utf8').includes(`${ONLY_IN_ORCA}/`)), [], 'what is for Orca alone nothing else opens')
  const newer = files.flatMap((file) => readFileSync(path.join(HOST, file), 'utf8').split('\n').flatMap((line, at) => (NEWER.test(line) ? [`${file}:${at + 1}: ${line.trim()}`] : [])))
  assert.deepEqual(newer, [])
})
