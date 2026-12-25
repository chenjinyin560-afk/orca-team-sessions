/** What is said of a command that failed: which one it was and how it ended, and nothing of what stood behind it or of what it printed. The number in brackets is that of the review of 我的 over all computers. */
import assert from 'node:assert/strict'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { codeIn, howItEnded } from '../command-failure.mjs'
import { askOrca, bringThrough } from '../orca-command.mjs'

test('it names the command by its first words, and how it ended (7)', () => {
  assert.equal(howItEnded('orca', ['agent', 'send', 'orca_session_id:chat-7', '--text', '私下的话'], { code: 1 }, 'agent_unknown'), 'orca agent send：退出码 1，它说的是 agent_unknown')
  assert.equal(howItEnded('orca', ['terminal', 'send', '--text', '私下的话'], { killed: true, code: null }), 'orca terminal send：没有在时限内结束')
  assert.equal(howItEnded('claude', [], { code: 'ENOENT' }), 'claude：没能运行（ENOENT）')
  assert.equal(howItEnded('orca', ['agent', '私下的话'], {}), 'orca agent：没有成', 'a word that is no name of a command is somebody’s')
})

test('of what Orca printed only its code counts, and only if that is one (7)', () => {
  assert.equal(codeIn(JSON.stringify({ ok: false, error: { code: 'operation_unknown', message: '私下的话' } })), 'operation_unknown')
  assert.equal(codeIn('error: unknown command \'agent\''), 'unknown command')
  for (const said of ['', undefined, '私下的话', '{"error":{"code":"私下 的话"}}', 'null', '{}']) assert.equal(codeIn(said), '', String(said))
})

test('an error of Orca’s command has nothing of the words that it was to bring, in none of its properties (7)', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'orca-command-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const orca = path.join(folder, 'orca')
  const failsWith = async (script) => {
    await writeFile(orca, `#!/bin/sh\n${script}\n`)
    await chmod(orca, 0o755)
  }
  const everythingOf = (error) => [error.message, error.stack, ...Object.getOwnPropertyNames(error).map((name) => String(error[name]))].join('\n')
  const words = 'zebrawords of mine'
  for (const script of ['echo "$@" >&2; exit 1', 'echo "$@"; exit 3', 'exit 7']) {
    await failsWith(script)
    for (const ask of [askOrca, bringThrough]) {
      const error = await ask({ orca }, ['agent', 'send', 'orca_session_id:chat-7', '--text', words, '--json']).then(() => assert.fail(), (failure) => failure)
      assert.equal(everythingOf(error).includes('zebrawords'), false, `${script}: ${everythingOf(error)}`)
      assert.match(error.detail, /^orca agent send：退出码 \d$/)
    }
  }
  // What brings nobody's words can say what Orca answered: which chat has a session stands there.
  await failsWith('echo "Address it as orca_session_id:chat-7." >&2; exit 1')
  const refused = await askOrca({ orca }, ['agent', 'show', 's', '--json']).then(() => assert.fail(), (failure) => failure)
  assert.match(refused.said, /orca_session_id:chat-7/)
  const none = await askOrca({ orca: path.join(folder, 'gone') }, ['agent', 'send', 'x', '--text', words]).then(() => assert.fail(), (failure) => failure)
  assert.equal(none.detail, 'orca agent send：没能运行（ENOENT）')
  assert.equal(everythingOf(none).includes('zebrawords'), false)
})
