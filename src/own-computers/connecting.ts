/**
 * Has a computer that Orca reaches run the small program which connects it to the team. That goes through a terminal of a
 * workspace there, or, in a WSL of this computer, without either: Windows runs a line in it by itself. How far it is, and
 * why it did not work, the program there says: in the title of its terminal (host/connect-titles.mjs), or in what it writes.
 */
import { spawn } from 'node:child_process'
import type { OrcaWorkerApi } from 'orca/worker'
import { ASKING, CONNECTED, DONE, FAILED, JOINING, LOADING } from '../../host/connect-titles.mjs'
import { until } from '../until'
import type { ConnectStep } from './protocol'

const LIMIT = 40_000
/** What the program writes when it does not work, up to what to do next, which the panel knows better. */
const SAID = /团队会话：没有连上。([^\n]+?)(?:。?处理好以后|，然后回到 Orca)/
/**
 * One that has been there for so long is connected, also where nothing said so: a program from before has no word for it.
 * The server has a computer at once when its program finds it, and that can still fail then to keep its login.
 */
const SETTLED = 8_000
const STEPS_IN: [title: string, step: ConnectStep][] = [[LOADING, 'loading'], [ASKING, 'asking'], [JOINING, 'joining']]
const LOST = '在限定的时间里没有连上，也没有说为什么'

/** `isThere`: whether the server has the computer connected, with the program of now. `at`: called with each step that is reached. */
type Way = { isThere(): Promise<unknown>; at(step: ConnectStep): void }

/** @returns why it did not work; '' if nothing says so, and null when it is connected. If it did not work the terminal stays, with all that was written */
export async function throughTerminal(orca: OrcaWorkerApi, workspaceId: string, { command, isThere, at }: Way & { command: string }): Promise<string | null> {
  at('opening')
  // No title of ours: it would stand in the place of the one that the program there gives it.
  const { terminalId } = await orca.host.call('terminal.create', { workspaceId, command })
  const hasSettled = lasting(isThere)
  let [why, isAsking, wasShown, connected] = ['', false, false, false]
  // Whoever is asked something there has all the time that they need for it.
  do {
    connected = await until(LIMIT, async () => {
      const title = await titleOf(orca, workspaceId, terminalId)
      for (const [words, step] of STEPS_IN) if (title.includes(words)) at(step)
      isAsking = title.includes(ASKING)
      if (isAsking && !wasShown) {
        wasShown = true
        await orca.host.call('terminal.focus', { terminalId })
      }
      if (title.startsWith(FAILED)) why = title.slice(FAILED.length)
      return why || title.includes(CONNECTED) || (!isAsking && await hasSettled())
    })
  } while (!connected && isAsking)
  if (connected && !why) {
    await orca.host.call('terminal.close', { terminalId })
    return null
  }
  if (!why) await orca.host.call('terminal.focus', { terminalId })
  return why
}

/** Whether it has been so for a while without a break. */
function lasting(isSo: () => Promise<unknown>): () => Promise<boolean> {
  let since: number | null = null
  return async () => {
    since = await isSo() ? since ?? performance.now() : null
    return since !== null && performance.now() - since >= SETTLED
  }
}

/** Empty where Orca does not say. */
async function titleOf(orca: OrcaWorkerApi, workspaceId: string, terminalId: string): Promise<string> {
  const listed = await orca.host.call('terminal.list', { workspaceId }).catch(() => null)
  return listed?.terminals?.find(({ id }) => id === terminalId)?.title ?? ''
}

/** @param distribution as Windows calls it @param way.script what its `sh` reads @returns as `throughTerminal` */
export async function intoWsl(distribution: string, { script, isThere, at }: Way & { script: string }): Promise<string | null> {
  at('opening')
  // It is read from the input, so that no program on the way takes quotes and signs for its own, and nobody sees the code.
  const child = spawn('wsl.exe', ['-d', distribution, '--', 'sh', '-s'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, WSL_UTF8: '1' } })
  let [said, why] = ['', null as string | null]
  const heard = (piece: Buffer) => { said = `${said}${piece}`.slice(-8_000) }
  child.stdout.on('data', heard)
  child.stderr.on('data', heard)
  child.stdin.on('error', () => {}) // it has ended already, which is noticed below
  child.stdin.end(script)
  const ended = new Promise<number | null>((resolve) => {
    child.on('error', (error) => {
      why = `这台电脑上的 WSL 没有启动：${error.message}`
      resolve(1)
    })
    child.on('close', resolve)
  })
  at('loading')
  let isDone = false
  void ended.then((code) => {
    if (code === 0) isDone = true
    else why ??= SAID.exec(said)?.[1] ?? ''
  })
  const hasSettled = lasting(isThere)
  const connected = await until(LIMIT, async () => why !== null || isDone || said.includes(DONE) || await hasSettled())
  // What goes on there in the background is not its child any more.
  child.kill()
  return connected && why === null ? null : why || LOST
}
