/** The server tells by its release how old the plugin or the program is that asks: every release has to count one more. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fingerprintOf, knownPrograms } from '../host/program-files.mjs'
import { RELEASE, RELEASED_PROGRAMS } from '../host/release.mjs'
import { startProgram } from '../server/test/team-server.mjs'
import { needsReleased, RELEASED, releasedInto } from './released.mjs'

const run = promisify(execFile)
const HERE = fileURLToPath(new URL('..', import.meta.url))

test('what comes next is a later release than what people have now', needsReleased, async () => {
  // What was released before releases were counted has no such file.
  const said = await run('git', ['-C', HERE, 'show', `${RELEASED}:host/release.mjs`]).then(({ stdout }) => stdout, () => 'RELEASE = 0')
  const released = Number(/RELEASE = (\d+)/.exec(said)[1])
  assert.ok(RELEASE > released, `${RELEASED} is release ${released}: add one to RELEASE in host/release.mjs`)
})

test('the plugin knows the program that the released server hands out, and the one that comes with it', needsReleased, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'team-release-'))
  await releasedInto(path.join(root, 'released'))
  const server = await startProgram(path.join(root, 'released'), path.join(root, 'data'))
  try {
    const print = fingerprintOf(await (await fetch(`${server.address}/host-files.json`)).json())
    assert.ok(RELEASED_PROGRAMS.includes(print), `${RELEASED} hands out the program ${print}: add it to RELEASED_PROGRAMS in host/release.mjs`)
    assert.ok(RELEASED_PROGRAMS.every((one) => knownPrograms().includes(one)) && knownPrograms().length > RELEASED_PROGRAMS.length)
  } finally {
    await server.end()
    await rm(root, { recursive: true, force: true })
  }
})
