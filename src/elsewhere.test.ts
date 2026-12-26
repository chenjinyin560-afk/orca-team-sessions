/** Sessions that are open in a program outside Orca, by what each agent leaves of that on the disk. The folders are made up; the processes are real. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { elsewhere } from './elsewhere'

/** In no other command line on this computer. */
const ID = `019f0000-1111-7222-8333-${String(process.pid).padStart(12, '0')}`
let home: string

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'elsewhere-'))
  process.env.HOME = process.env.USERPROFILE = home
  process.env.ORCA_USER_DATA_PATH = path.join(home, 'orca')
  delete process.env.CLAUDE_CONFIG_DIR
})
afterEach(() => {
  rmSync(home, { recursive: true, force: true })
  delete process.env.ORCA_USER_DATA_PATH
})

/** A process that is there for as long as `work` takes. */
async function during<T>(words: string[], work: (pid: number) => Promise<T>): Promise<T> {
  const child = spawn(words[0], words.slice(1), { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  await once(child.stdout, 'data')
  try {
    return await work(child.pid!)
  } finally {
    child.kill()
    await once(child, 'exit')
  }
}
const SAYS_SO = [process.execPath, '-e', 'console.log("here"); setInterval(() => {}, 1000)']

test('Claude says itself in what it runs: VS Code, a terminal, or a chat of Orca’s, which is not elsewhere', async () => {
  const folder = path.join(home, '.claude', 'sessions')
  for (const one of ['projects', 'sessions']) mkdirSync(path.join(home, '.claude', one), { recursive: true })
  const claude = { agent: 'claude', sessionId: ID }
  assert.equal(await elsewhere(claude, true), null)
  await during(SAYS_SO, async (pid) => {
    const runsIn = async (entrypoint?: string) => {
      writeFileSync(path.join(folder, `${pid}.json`), JSON.stringify({ pid, sessionId: ID, status: 'idle', entrypoint }))
      return elsewhere(claude, true)
    }
    assert.deepEqual(await runsIn('claude-vscode'), { program: ' VS Code ' })
    assert.deepEqual(await runsIn('sdk-ts'), { program: '别的程序' })
    for (const entrypoint of ['cli', undefined]) assert.deepEqual(await runsIn(entrypoint), { program: undefined }, 'whose terminal it is, it does not say')
    assert.equal(await runsIn('orca'), null)
    assert.deepEqual(await elsewhere(claude, false), { isInOrca: true }, 'where no chat of this Orca has it, it is one of another Orca’s, which uses the same folders (Codex, accounts, 4)')
    writeFileSync(path.join(folder, '1.json'), JSON.stringify({ pid: process.pid, sessionId: ID, status: 'idle', entrypoint: 'claude-vscode' }))
    assert.deepEqual(await elsewhere(claude, true), { program: ' VS Code ' }, 'it is open twice already')
  })
  rmSync(path.join(folder, '1.json'))
  assert.equal(await elsewhere(claude, true), null, 'its note is there after it has ended')
})

// With the program that takes such a lock on Linux.
if (process.platform === 'linux') test('Codex locks what it has open; the file of a lock that nobody has any more says nothing', async () => {
  const locks = path.join(home, '.codex', 'thread-writer-locks')
  mkdirSync(locks, { recursive: true })
  const [codex, lock] = [{ agent: 'codex', sessionId: ID }, path.join(locks, `${ID}.lock`)]
  assert.equal(await elsewhere(codex, false), null)
  await during(['flock', '--no-fork', lock, ...SAYS_SO], async () => {
    assert.deepEqual(await elsewhere(codex, false), { program: '别处的 Codex ' })
    assert.equal(await elsewhere(codex, true), null, 'the chat that has it locks it as well')
    assert.equal(await elsewhere({ ...codex, sessionId: ID.replace('019f', '019e') }, false), null)
  })
  assert.equal(await elsewhere(codex, false), null, 'after a crash the file stays')
})

test('of an older Codex and of all other agents there is only the name of the session in a command line', async () => {
  for (const agent of ['codex', 'gemini']) {
    assert.equal(await elsewhere({ agent, sessionId: ID }, false), null)
    await during([...SAYS_SO, 'resume', ID], async () => {
      assert.deepEqual(await elsewhere({ agent, sessionId: ID }, false), {})
      assert.equal(await elsewhere({ agent, sessionId: ID }, true), null)
    })
  }
})
