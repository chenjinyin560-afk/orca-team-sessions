/**
 * How the plugin follows the connecting of a computer: by the title of a terminal, or by what a WSL writes. Orca and
 * `wsl.exe` are stand-ins. Reviews: Codex, accounts, 9 (it was said to be connected when the server had it for a moment, and why
 * its login was not kept after that went with the terminal) and 10 (while somebody was asked something there, it was said to
 * have failed). The times are the ones of the real thing, and only the clocks are moved.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { ASKING, CONNECTED, DONE, FAILED, JOINING, LOADING } from '../../host/connect-titles.mjs'
import { intoWsl, throughTerminal } from './connecting'

const { now } = Date
const environment = { ...process.env }
let folder: string
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'ts-connecting-'))
})
afterEach(() => {
  Date.now = now
  delete (performance as { now?: unknown }).now
  Object.assign(process.env, environment)
  rmSync(folder, { recursive: true, force: true })
})

/** From here on it is so much later, on both clocks. */
function later(milliseconds: number): void {
  const [wall, steady] = [Date.now, performance.now.bind(performance)]
  Date.now = () => wall() + milliseconds
  Object.defineProperty(performance, 'now', { value: () => steady() + milliseconds, configurable: true })
}

/**
 * Connects through a terminal that Orca gives these titles, one each time that it is looked: the last one stays. What is a
 * function is called in its place, and the title before it stays. `isThere`: whether the server has the computer.
 */
async function through(titles: (string | (() => void))[], isThere: () => boolean = () => false) {
  const calls: [string, object][] = []
  let title = ''
  const orca = {
    host: {
      call: async (method: string, params: object) => {
        if (method !== 'terminal.list') calls.push([method, params])
        if (method === 'terminal.create') return { terminalId: 't1' }
        if (method !== 'terminal.list') return {}
        const next = titles.shift()
        if (typeof next === 'function') next()
        else title = next ?? title
        return { terminals: [{ id: 'other', title: CONNECTED }, { id: 't1', title }], truncated: false }
      }
    }
  } as unknown as OrcaWorkerApi
  const steps: string[] = []
  const why = await throughTerminal(orca, 'there', { command: 'connect', isThere: async () => isThere(), at: (step) => { if (steps.at(-1) !== step) steps.push(step) } })
  return { why, steps, calls: calls.slice(1).map(([method]) => method), created: calls[0] }
}

test('each step is told as the title says it, and once it is connected the terminal closes', async () => {
  const { why, steps, calls, created } = await through(['', LOADING, `⠋ ${JOINING}`, CONNECTED])
  assert.deepEqual([why, steps, calls], [null, ['opening', 'loading', 'joining'], ['terminal.close']])
  assert.deepEqual(created, ['terminal.create', { workspaceId: 'there', command: 'connect' }], 'it is given no title of ours, which would stand in the place of the others')
})

test('why it did not work comes from the title, and the terminal stays as it is, with all that was written', async () => {
  const { why, calls } = await through([LOADING, `${FAILED}连接码不对或已过期`])
  assert.deepEqual([why, calls], ['连接码不对或已过期', []])
})

test('that the server has it for a moment is not enough: the program there can still fail to keep its login', async () => {
  const { why } = await through([JOINING, JOINING, `${FAILED}后台程序没能连上：EACCES`], () => true)
  assert.equal(why, '后台程序没能连上：EACCES')
})

test('of a program from before, which has no word for it, eight seconds without a break count as connected', async () => {
  const late: { why: string | null } = await through(['', () => later(7_000), () => later(2_000)], () => true)
  assert.equal(late.why, null)
  let looked = 0
  const broken = await through(['', () => later(9_000), '', `${FAILED}断了`], () => ++looked !== 2)
  assert.equal(broken.why, '断了', 'one that was away meanwhile begins anew')
})

test('whoever is asked something in the terminal gets it in front once, and has all the time that they need', async () => {
  const minute = () => later(60_000)
  const { why, steps, calls } = await through([LOADING, ASKING, minute, ASKING, minute, ASKING, JOINING, CONNECTED])
  assert.deepEqual([why, steps, calls], [null, ['opening', 'loading', 'asking', 'joining'], ['terminal.focus', 'terminal.close']])
})

test('while somebody is asked, a computer that the server has from before does not count as connected', async () => {
  const { why } = await through([ASKING, () => later(20_000), ASKING, `${FAILED}你没有确认，这台电脑上什么都没动`], () => true)
  assert.equal(why, '你没有确认，这台电脑上什么都没动')
})

test('where nothing is said for forty seconds, the terminal comes to the front: the reason can only be there', async () => {
  assert.deepEqual(await through([LOADING, () => later(41_000)]).then(({ why, calls }) => [why, calls]), ['', ['terminal.focus']])
})

/** `wsl.exe` does this, after it has written down with which words it was called, and what it was given to read. */
function wslDoes(script: string): void {
  writeFileSync(path.join(folder, 'wsl.exe'), `#!/bin/sh\nprintf '%s\\n' "$@" > '${folder}/words'\ncat > '${folder}/read'\n${script}\n`, { mode: 0o755 })
  process.env.PATH = `${folder}:/usr/bin:/bin`
}
const into = (isThere = () => false) => intoWsl('Ubuntu-24.04', { script: 'TEAM_SESSIONS_CODE=the-code\n', isThere: async () => isThere(), at: () => {} })
const written = (name: string) => readFileSync(path.join(folder, name), 'utf8')

test('a WSL without a terminal gets the command to read, so that the code is in no list of processes', async () => {
  wslDoes(`echo '${DONE}，可以关掉这个终端了。'`)
  assert.equal(await into(), null)
  assert.deepEqual([written('words').trim().split('\n'), written('read')], [['-d', 'Ubuntu-24.04', '--', 'sh', '-s'], 'TEAM_SESSIONS_CODE=the-code\n'])
})

test('it is connected once it says so, also where the shell there does not end', async () => {
  wslDoes(`echo '${DONE}，可以关掉这个终端了。'\nexec sleep 30`)
  const began = now()
  assert.equal(await into(), null)
  assert.ok(now() - began < 5_000)
})

test('what it writes when it does not work is the reason, without what to do next, which the panel knows better', async () => {
  const failsWith = async (words: string) => {
    wslDoes(`printf '%s\\n' '${words}' >&2\nexit 1`)
    return into()
  }
  assert.equal(await failsWith('团队会话：没有连上。连接码不对或已过期。处理好以后，回到 Orca 再点一次“连接”或“更新”。'), '连接码不对或已过期')
  assert.match((await failsWith('团队会话：没有连上。服务器上的程序比你的插件新，先更新插件：在 Orca 的“设置 → 插件”里更新，然后回到 Orca 再点一次“连接”或“更新”。'))!, /^服务器上的程序比你的插件新，先更新插件/)
  assert.equal(await failsWith('sh: 1: odd: not found'), '在限定的时间里没有连上，也没有说为什么')
})

test('where Windows has no WSL, that is said', async () => {
  process.env.PATH = folder
  assert.match((await into())!, /^这台电脑上的 WSL 没有启动：.*ENOENT/)
})
