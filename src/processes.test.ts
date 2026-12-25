/** Asked of the system for real, about a program that is started here. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { assert, test } from 'orca/testing'
import { isAnAgentAmong, runsWith } from './processes'

test('a program is found by a word of its command line for as long as it runs', async () => {
  const word = `019f0000-1111-7222-8333-${process.pid}`
  assert.equal(await runsWith(word), false, 'looking for it is not taken for it')
  const program = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000); console.log("up")', word], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  try {
    await once(program.stdout, 'data')
    assert.equal(await runsWith(word), true)
  } finally {
    program.kill()
    await once(program, 'exit')
  }
  assert.equal(await runsWith(word), false)
  const asking = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000); console.log("up")', 'agent', 'show', word, '--json'], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  try {
    await once(asking.stdout, 'data')
    assert.equal(await runsWith(word), false, 'Orca’s command that is asked about the session is not its agent')
  } finally {
    asking.kill()
    await once(asking, 'exit')
  }
})

test('on Windows, the shell that has the agent’s command in its own command line is not taken for the agent; what runs an agent that is a .cmd file is', () => {
  for (const [names, isThere] of [['', false], ['cmd.exe\r\n', false], ['cmd.exe\r\nCMD.EXE\r\n', false], ['cmd.exe\r\nclaude.exe\r\n', true], ['cmd.exe\r\ncmd.exe\r\nnode.exe\r\n', true], ['orca.exe\r\norca-sidecar.exe\r\n', false], ['orca.exe\r\ncodex.exe\r\n', true]] as const) {
    assert.equal(isAnAgentAmong(names), isThere, JSON.stringify(names))
  }
})

// The same for real, on Windows alone.
if (process.platform === 'win32') test('a shell that Orca started an agent with is not found by the agent’s command once the agent has ended', async () => {
  const word = `019f0000-2222-7222-8333-${process.pid}`
  const shell = spawn('cmd.exe', ['/K', `chcp 65001 > nul & echo ${word}`], { stdio: ['pipe', 'pipe', 'inherit'] })
  try {
    await once(shell.stdout, 'data')
    assert.equal(await runsWith(word), false)
  } finally {
    shell.kill()
    await once(shell, 'exit')
  }
})
