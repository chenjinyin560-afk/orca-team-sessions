/**
 * The list from which Orca installs the plugin (`tools/catalog.mjs`): what may stand in it is read by everybody who gets the
 * link. Review: Codex, accounts, 5 (a token in the address of the repository went into the list and into the link).
 * Orca's own command is a stand-in here, and the tool runs in a folder of its own: it writes the list where it lies.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MANIFEST = JSON.parse(readFileSync(path.join(ROOT, 'orca-plugin.json'), 'utf8'))
const LIST = 'orca-catalog.json'
/** Orca's command goes by another name on each system; as a file without an ending, Windows does not start it. */
const NAME = process.platform === 'linux' ? 'orca-ide' : 'orca'
const isElsewhere = process.platform === 'win32' && 'the stand-in for Orca’s command is a shell script'

let folder
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'team-catalog-'))
  for (const name of ['tools/catalog.mjs', 'orca-plugin.json', LIST]) cpSync(path.join(ROOT, name), path.join(folder, name))
  mkdirSync(path.join(folder, 'bin'))
  release('9.9.9', 'a'.repeat(40))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

/** What Orca's command says of the release that is committed. */
function release(version, commit) {
  const file = path.join(folder, 'bin', NAME)
  writeFileSync(file, `#!/bin/sh\necho "$@" >> '${folder}/asked'\ncat <<'END'\n${JSON.stringify({ ok: true, result: { entry: { version, commit, checksum: 'sha256-x' }, sourcePath: null } })}\nEND\n`)
  chmodSync(file, 0o755)
}
/** @returns {Promise<{ code: number, said: string }>} */
const catalog = (...how) => new Promise((resolve) => execFile(process.execPath, [path.join(folder, 'tools', 'catalog.mjs'), ...how], { env: { ...process.env, PATH: `${path.join(folder, 'bin')}${path.delimiter}${process.env.PATH}` } }, (error, stdout, stderr) => resolve({ code: error?.code ?? 0, said: stdout + stderr })))
const list = () => readFileSync(path.join(folder, LIST), 'utf8')

test('an address with anything in it that lets somebody in is refused, before Orca is asked, and is not said again', { skip: isElsewhere }, async () => {
  const before = list()
  const SECRET = 'glpat-0123456789abcdefghij'
  for (const url of [
    `https://oauth2:${SECRET}@git.example.com/team/plugin.git`, `https://${SECRET}@git.example.com/team/plugin.git`, `http://${SECRET}@git.example.com/team/plugin.git`,
    `https://git.example.com/team/plugin.git?private_token=${SECRET}`, `https://git.example.com/team/plugin.git#${SECRET}`, `ssh://git:${SECRET}@git.example.com/team/plugin.git`
  ]) {
    const { code, said } = await catalog('--source', url)
    assert.deepEqual([code, said.includes('这个地址里带着登录名、密码或令牌'), said.includes(SECRET), list() === before, existsSync(path.join(folder, 'asked'))], [1, true, false, true, false], url)
  }
})

test('an address by which each computer signs in itself goes into the list, and into the link', { skip: isElsewhere }, async () => {
  for (const [url, owner] of [
    ['git@git.example.com:Some.Team/plugin.git', 'some-team'], ['ssh://git@git.example.com:2222/some-team/plugin.git', 'some-team'], ['https://git.example.com/some_team/plugin.git', 'some-team']
  ]) {
    const { code, said } = await catalog('--source', url)
    assert.equal(code, 0, said)
    const { plugins: [plugin], owner: whose } = JSON.parse(list())
    assert.deepEqual([plugin.id, whose, plugin.source.url, plugin.releases[0].version], [`${owner}.${MANIFEST.id}`, owner, url, '9.9.9'])
    assert.ok(said.includes(`orca://plugins/${plugin.id}?catalog=${encodeURIComponent(url)}`), said)
  }
})

test('names that Orca keeps for itself, and an address without anybody’s name, are refused', { skip: isElsewhere }, async () => {
  for (const url of ['https://github.com/orca-tools/plugin', 'https://github.com/anthropic/plugin', 'https://git.example.com/plugin']) assert.equal((await catalog('--source', url)).code, 1, url)
})

test('a version that was given out stays what it was: with another commit it is refused, with the same it stands there once', { skip: isElsewhere }, async () => {
  const url = 'git@git.example.com:team/plugin.git'
  await catalog('--source', url)
  assert.equal((await catalog('--source', url, '--news', '修了登录')).code, 0)
  const releases = () => JSON.parse(list()).plugins.find(({ id }) => id === `team.${MANIFEST.id}`).releases
  assert.deepEqual(releases().map(({ version, changelog }) => [version, changelog]), [['9.9.9', '修了登录']])
  release('9.9.9', 'b'.repeat(40))
  const { code, said } = await catalog('--source', url)
  assert.deepEqual([code, said.includes('发过的一版不能换内容'), releases()[0].commit], [1, true, 'a'.repeat(40)])
  release('9.9.10', 'b'.repeat(40))
  await catalog('--source', url)
  assert.deepEqual(releases().map(({ version }) => version), ['9.9.10', '9.9.9'])
})
