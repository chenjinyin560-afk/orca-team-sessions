import { assert, test } from 'orca/testing'
import { isShellBack } from './agent-ended'

const PROMPT = 'PS D:\\work\\别处 的项目>'
const COMMAND = `${PROMPT} codex '--dangerously-bypass-approvals-and-san`

test('an agent has ended when the shell that it was started in shows its prompt again', () => {
  assert.ok(isShellBack(['PowerShell 7.5.4', COMMAND, 'dbox\'', 'codex cannot be started', `${PROMPT} `, '', '']))
  assert.ok(isShellBack(['D:\\work>codex', 'not found', 'D:\\work>']) && isShellBack(['mike@box:~/web$ claude --continue', 'Not logged in', 'mike@box:~/web$']), 'in any shell')
  assert.ok(isShellBack(['~/web main', '❯ claude', 'Not logged in', '~/web main', '❯']), 'a prompt of two lines, too')
})

test('it has not while the shell only begins, the agent starts, or it waits for an answer or for something to do', () => {
  assert.equal(isShellBack([]), false)
  assert.equal(isShellBack(['', `${PROMPT} `, '']), false)
  assert.equal(isShellBack([COMMAND, 'dbox\'', '']), false)
  assert.equal(isShellBack([COMMAND, 'Do you trust the files in this folder?', '  1. Yes  2. No']), false)
  assert.equal(isShellBack([COMMAND, '╭──────╮', '│ ❯    │', '╰──────╯', '  ? for shortcuts']), false)
})
