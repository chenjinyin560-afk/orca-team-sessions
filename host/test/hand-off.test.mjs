/** Records are deleted once they are old, also where nobody copies a session or starts the program anew for a long time. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { keepRecordsTidy } from '../hand-off.mjs'
import { recordFolder } from '../record-file.mjs'

const [HOUR, DAY] = [3_600_000, 86_400_000]

test('a record goes once it is a week old, for as long as the program runs', async (t) => {
  const { HOME } = process.env
  const home = process.env.HOME = mkdtempSync(path.join(tmpdir(), 'team-records-'))
  const stop = new AbortController()
  t.after(() => {
    stop.abort()
    process.env.HOME = HOME
    rmSync(home, { recursive: true, force: true })
  })
  const put = (name, days) => {
    writeFileSync(path.join(recordFolder(), name), 'x')
    utimesSync(path.join(recordFolder(), name), new Date(), new Date(Date.now() - days * DAY))
  }
  const names = () => readdirSync(recordFolder()).sort()
  /** Until these are the ones that are left. */
  const left = async (...wanted) => {
    for (const end = Date.now() + 5_000; Date.now() < end && String(names()) !== String(wanted); await sleep(10));
    assert.deepEqual(names(), wanted)
  }

  t.mock.timers.enable({ apis: ['setInterval'] })
  await keepRecordsTidy(stop.signal) // there is no folder yet
  mkdirSync(recordFolder(), { recursive: true })
  for (const [name, days] of [['old.md', 8], ['recent.md', 6]]) put(name, days)
  // One look at a time: of many at once, one that is still under way would delete what is put there for the next.
  t.mock.timers.tick(HOUR)
  await left('recent.md')
  mkdirSync(path.join(recordFolder(), 'old')) // the pictures of one
  put(path.join('old', 'picture-1.png'), 8)
  utimesSync(path.join(recordFolder(), 'old'), new Date(), new Date(Date.now() - 8 * DAY))
  put('old.md', 8)
  t.mock.timers.tick(HOUR)
  await left('recent.md')

  stop.abort()
  put('old.md', 8)
  t.mock.timers.tick(HOUR)
  await sleep(200)
  await left('old.md', 'recent.md')
})
