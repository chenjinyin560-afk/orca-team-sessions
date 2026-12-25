/**
 * The keys of providers that OpenCode has in its own settings, `opencode.json` or `opencode.jsonc`: what an agent printed of
 * them must not reach the server. Found on 12-24 by the tests with a made-up key in every place where one of the 26 agents
 * keeps one: only files whose names speak of accounts were looked into, and such a key went out as it was.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { accountOf } from '../account-files.mjs'
import { createCleaner } from '../clean.mjs'

/** What no rule takes for a key by its shape: only who has read the settings knows it. */
const KEY = 'Rt7-Qx81-Lm44-Zp90-Settings'
const environment = { ...process.env }
let home

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-opencode-'))
  for (const name of Object.keys(process.env)) if (/^(?:XDG_|ORCA_|OPENCODE_)/.test(name)) delete process.env[name]
  process.env.HOME = home
})
afterEach(() => {
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

async function shown(kind, words) {
  const cleaner = await createCleaner({ projectRoot: home, home })
  cleaner.learn(await accountOf(kind))
  return cleaner.clean({ id: 'a', kind: 'user', blocks: [{ t: 'text', text: words }] }).item.blocks[0].text
}

for (const kind of ['opencode', 'opencode2']) {
  for (const [name, text] of [
    ['opencode.json', JSON.stringify({ provider: { relay: { options: { baseURL: 'https://relay.example.com/v1', apiKey: KEY } } } }, null, 2)],
    ['opencode.jsonc', `// mine\n{ "provider": { "relay": { "options": { "apiKey": "${KEY}", } } } }\n`]
  ]) {
    test(`${kind}: a key in ${name} is left out wherever it is said, and nothing else of what stands there`, async () => {
      const said = `输出里只有这一个 ${KEY}，前后没说是什么；地址是 https://relay.example.com/v1`
      assert.equal(await shown(kind, said), said, 'without the file nobody can know it')
      const folder = path.join(home, '.config', 'opencode')
      mkdirSync(folder, { recursive: true })
      writeFileSync(path.join(folder, name), text)
      const left = await shown(kind, said)
      assert.ok(!left.includes(KEY) && left.includes('https://relay.example.com/v1'), left)
    })
  }
}
