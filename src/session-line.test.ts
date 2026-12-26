/** The lines that terminals are given: whatever a folder is called, its name stays one word. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { isPlainId, lineForPowerShell, lineForSh } from './session-line'

const ID = '019f0000-1111-7222-8333-444444444444'
const RESUME = ['codex', '-c', 'tui.resume_cwd=current', 'resume', ID]

test('in sh, a session goes on in its folder and nothing in the folder’s name runs', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'team-sessions-line-'))
  const [bin, ran] = [path.join(root, 'bin'), path.join(root, 'ran')]
  mkdirSync(bin)
  writeFileSync(path.join(bin, 'codex'), `#!/bin/sh\nprintf '%s\\n' "$PWD" "$CODEX_HOME" "$@" > '${ran}'\n`, { mode: 0o755 })
  const type = (line: string) => execFileSync('sh', ['-c', line], { cwd: root, env: { PATH: `${bin}:/usr/bin:/bin` }, stdio: 'pipe' })
  try {
    for (const name of ['web', '别处 的项目', 'it\'s', '$(touch pwned)', '`touch pwned`', 'a\'; touch pwned; \'', '"; touch pwned; "', '-rf', '& touch pwned &', '~', '*']) {
      const folder = path.join(root, 'work', name)
      mkdirSync(folder, { recursive: true })
      type(lineForSh({ folder, words: RESUME })!)
      assert.deepEqual(readFileSync(ran, 'utf8').split('\n').slice(0, -1), [folder, '', '-c', 'tui.resume_cwd=current', 'resume', ID], name)
    }
    const folder = path.join(root, 'work', 'web')
    type(lineForSh({ folder, words: RESUME, codexHome: `${root}/an account's home` })!)
    assert.equal(readFileSync(ran, 'utf8').split('\n')[1], `${root}/an account's home`)
    rmSync(ran)
    assert.throws(() => type(lineForSh({ folder: path.join(root, 'gone'), words: RESUME })!))
    assert.equal(existsSync(ran), false, 'where the folder is gone, nothing starts in another one')
    assert.deepEqual(readdirSync(root, { recursive: true }).filter((way) => String(way).endsWith('/pwned') || way === 'pwned'), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// Lines like these were given to Windows PowerShell 5.1 on a Windows computer, with folders of such names: each went to its folder, and none made a file.
test('in PowerShell, too: blanks, Chinese letters, and the quotes that end a word there, the typographic ones among them', () => {
  const line = (folder: string) => lineForPowerShell({ folder, words: RESUME })
  const goesTo = (word: string) => `Set-Location -LiteralPath ${word} -ErrorAction Stop; codex -c 'tui.resume_cwd=current' resume ${ID}`
  assert.equal(line('D:\\我的项目 一\\web'), goesTo('\'D:\\我的项目 一\\web\''))
  assert.equal(line('C:\\it\'s; New-Item pwned; \''), goesTo('\'C:\\it\'\'s; New-Item pwned; \'\'\''))
  assert.equal(line('C:\\a’; New-Item pwned; ‘'), goesTo('\'C:\\a’’; New-Item pwned; ‘‘\''))
  assert.equal(line('C:\\$(New-Item pwned) %PATH% & `x'), goesTo('\'C:\\$(New-Item pwned) %PATH% & `x\''))
  assert.equal(
    lineForPowerShell({ folder: 'D:\\web', words: ['pi', '--session', 'C:\\Users\\陈 工\\a.jsonl'], codexHome: 'C:\\o\'k' }),
    'Set-Location -LiteralPath \'D:\\web\' -ErrorAction Stop; $env:CODEX_HOME = \'C:\\o\'\'k\'; pi --session \'C:\\Users\\陈 工\\a.jsonl\''
  )
})

test('there is no line for what a terminal takes for a key or for the end of a line, nor in sh for a backslash, which not every shell reads the same way', () => {
  for (const folder of ['/a\nb', '/a\rb', '/a\u0003', '/a\u001b[A', '/a\tb', '/a\u2028b', '/a\u0085b']) {
    assert.deepEqual([lineForSh({ folder, words: RESUME }), lineForPowerShell({ folder, words: RESUME })], [null, null], JSON.stringify(folder))
  }
  assert.equal(lineForSh({ folder: '/a\\', words: RESUME }), null)
  assert.equal(lineForSh({ folder: '/a', words: ['pi', '--session', '/b\n.jsonl'] }), null)
  assert.equal(lineForPowerShell({ folder: 'C:\\a', words: RESUME, codexHome: 'C:\\b\n' }), null)
})

test('an id is a name: no option, and nothing that a shell would read', () => {
  assert.deepEqual([ID, 'ses_1a2B', '-rf', '--last', 'a b', 'a;b', 'a$b', '', 'a\n'].map(isPlainId), [true, true, false, false, false, false, false, false, false])
})
