/** What is known of an agent's account from its own files, in each way that they are written. */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import files from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { accountFrom, accountOf } from '../agent-accounts.mjs'
import { createCleaner } from '../clean.mjs'
import { parseLooseJson } from '../loose-json.mjs'

let home

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-accounts-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

/** What is left of a text for one who runs an agent with this account. */
async function shown(account, text) {
  const cleaner = await createCleaner({ projectRoot: home, home, storeDir: path.join(home, 'store') })
  cleaner.learn({ type: 'agent_account', ...account })
  return cleaner.clean({ id: 'a', kind: 'user', blocks: [{ t: 'text', text }] }).item.blocks[0].text
}
/** Which of these a step may show all the same, standing there alone. */
async function left(content, values) {
  const texts = await Promise.all(values.map((value) => shown(accountOf(content), `它是 ${value} 吧`)))
  return values.filter((value, at) => texts[at].includes(value))
}

test('reads JSON with comments and with a comma after the last, and leaves what only looks like them in a text', () => {
  assert.deepEqual(parseLooseJson('// by the agent\n{\n  "url": "https://a.example/*x*/", // where\n  /* two\n  lines */ "list": ["a,]", "b\\"//", ],\n}\n'), { url: 'https://a.example/*x*/', list: ['a,]', 'b"//'] })
  assert.throws(() => parseLooseJson('{ "a": 1 "b": 2 }'), SyntaxError)
})

test('knows the keys in an agent’s file however it is written: as JSON with comments, TOML, YAML, variables, or nothing but a key', async () => {
  const keys = ['gho_aB3dE5fG7hJ9kL1mN3pQ', 'relay-key-of-ann-7', 'q7Rt-refresh-31337', 'correct, horse battery 9']
  const [token, relay, refresh, phrase] = keys
  const files = {
    'JSON with comments': `// User settings belong in settings.json.\n// This file is managed automatically.\n{\n  "copilotTokens": { "https://github.com:ann": "${token}", },\n  "apiKey": "${relay}", // the relay\n  "login": { "refreshToken": "${refresh}", "passphrase_secret": "${phrase}" },\n}\n`,
    'JSON that is broken off': `{ "accessToken": "${token}", "apiKey": "${relay}",\n  "refresh_token": "${refresh}",\n  "secret": "${phrase}",\n  "last": "`,
    TOML: `model = "gpt-6"\n[model_providers.relay]\nexperimental_bearer_token = "${relay}" # hers\nhttp_headers = { "Authorization" = "Bearer ${token}", "X-Team" = "web" }\n[mcp_servers.docs]\nurl = "https://docs.example/mcp?api_key=${refresh}&team=web"\n[mcp_servers.docs.env]\nDOCS_PASSWORD = '${phrase}'\n`,
    YAML: `github.com:\n    oauth_token: ${token}\n    user: ann\nkeys:\n  - api_key: "${relay}"\n    refresh_token: ${refresh} # new\n    password: ${phrase}\n`,
    variables: `export GH_TOKEN=${token}\nRELAY_API_KEY='${relay}'\nREFRESH_TOKEN="${refresh}"\nDB_PASSWORD=${phrase}\n`
  }
  for (const [kind, content] of Object.entries(files)) for (const text of [content, content.replaceAll('\n', '\r\n')]) assert.deepEqual(await left(text, keys), [], kind)
  assert.deepEqual(await left(`${relay}\n`, [relay]), [], 'nothing but a key')
})

test('leaves what every conversation has, though it stands beside the keys', async () => {
  const plain = ['gpt-6-codex-max-2026-11-19', '2026-12-24T08:11:22.123456789Z', 'OPENAI_API_KEY', 'https://auth.example.com/oauth/token2', 'chatgpt-login', '@modelcontextprotocol/server-postgres@1.2.3', 'workspace-write']
  const [model, at, name, address, how, server, sandbox] = plain
  assert.deepEqual(await left(JSON.stringify({ auth_mode: how, last_refresh: at, tokens: { model, issued_at: at }, token_endpoint: address }), plain), plain)
  assert.deepEqual(await left(`model = "${model}"\nsandbox_mode = "${sandbox}"\n[model_providers.x]\nenv_key = "${name}"\nauth_method = "${how}"\ntoken_url = "${address}"\n[mcp_servers.db]\nargs = ["-y", "${server}"]\n`, plain), plain)
})

test('a long line without any name takes no time', () => {
  for (const long of ['a', ' ', '"', "'", 'a ', '\\"', 'a: ', '/* ', '- ', 'a@b.', '&a=']) {
    const begun = performance.now()
    accountOf(`{ ${long.repeat(200_000)}\n`)
    assert.ok(performance.now() - begun < 3_000, JSON.stringify(long))
  }
})

test('reads a file as editors on Windows save it, and again when it is another', async () => {
  const file = path.join(home, 'auth.json')
  const keyIn = async () => (await accountFrom([file, path.join(home, 'none.json')])).keys.map(({ value }) => value)
  const content = (key) => JSON.stringify({ apiKey: key })
  writeFileSync(file, `\uFEFF${content('first-key-1')}`)
  assert.deepEqual(await keyIn(), ['first-key-1'])
  writeFileSync(file, `\uFEFF${content('the-second-key-2')}`, 'utf16le')
  assert.deepEqual(await keyIn(), ['the-second-key-2'])
})

test('says so when a file is there and cannot be read, until it can; not when there is none', async () => {
  const file = path.join(home, 'auth.json')
  writeFileSync(file, '{"apiKey":"the-key-of-ann-1"}')
  const isUnread = async () => (await accountFrom([file])).isUnread
  const real = files.stat
  const told = []
  for (const code of ['EACCES', 'EPERM', 'EBUSY', 'EIO', 'ENOENT', 'ENOTDIR']) {
    files.stat = async () => { throw Object.assign(new Error(code), { code }) }
    syncBuiltinESMExports()
    try {
      if (await isUnread()) told.push(code)
    } finally {
      files.stat = real
      syncBuiltinESMExports()
    }
  }
  assert.deepEqual([told, await isUnread(), (await accountFrom([file])).keys.length], [['EACCES', 'EPERM', 'EBUSY', 'EIO'], false, 1])
})
