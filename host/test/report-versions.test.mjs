/** Which versions of the agents' programs there are is read from what lies beside them, and nothing is started for it. */
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { agentVersions } from '../reports/versions.mjs'

let home
beforeEach(() => { home = mkdtempSync(path.join(tmpdir(), 'versions-')) })
afterEach(() => { rmSync(home, { recursive: true, force: true }) })

/** A program that leaves a mark when somebody starts it. */
function put(...parts) {
  const file = path.join(home, ...parts)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `#!/bin/sh\ntouch ${home}/started\n`)
  chmodSync(file, 0o755)
  return file
}
const link = (to, ...parts) => {
  mkdirSync(path.join(home, ...parts.slice(0, -1)), { recursive: true })
  symlinkSync(to, path.join(home, ...parts))
}

test('by the folder that it lies in, by its package, or that nobody knows', { skip: process.platform === 'win32' }, async () => {
  link(put('.local', 'share', 'claude', 'versions', '2.1.358'), 'bin', 'claude')
  link(put('lib', 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), 'bin', 'codex')
  writeFileSync(path.join(home, 'lib', 'node_modules', '@openai', 'codex', 'package.json'), JSON.stringify({ name: '@openai/codex', version: '0.180.0' }))
  const env = { PATH: path.join(home, 'bin') }
  const { claude, codex } = await agentVersions(env, home)
  assert.deepEqual([claude, codex], ['2.1.358', '0.180.0'])
  put('bin', 'gemini')
  assert.equal((await agentVersions(env, home)).gemini, '?')
})

test('what is not there has none', async () => {
  const all = await agentVersions({ PATH: '' }, home)
  assert.deepEqual(Object.keys(all), ['claude', 'codex', 'gemini'])
})
