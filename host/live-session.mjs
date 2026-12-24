/** Finds the running Claude Code processes, and types messages into their sessions through Orca. */
import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { parse } from './files.mjs'
import { inputOnScreen, onOneLine, signed } from './message.mjs'

const run = promisify(execFile)
const STATES = { busy: 'working', idle: 'idle', waiting: 'waiting' }
const START_LIMIT = 20_000
/** Whether a message can be typed into a terminal: on Windows nothing tells whether Claude is in front in it. */
export const TYPES_INTO_TERMINALS = process.platform !== 'win32'
const UNSURE = '对方电脑上的 Orca 没有及时回应，不确定送到没有'
const NOT_TAKEN = '对方电脑上的 Orca 没有接受这条消息'
/** What Orca answers when it cannot say itself whether a chat took a message. */
const MAYBE_TAKEN = 'operation_unknown'
/** Until what was typed shows on the screen. */
const REDRAW = 300
/** What Claude writes down of the program that started it, where that is a chat of Orca's (claude-chat-entrypoint.ts in Orca's source, since 1.4.274). */
const ORCAS_CHAT = 'orca'
/** The same of a terminal, whosever that is, and of programs that people know by a name; to stand between other words. */
const [A_TERMINAL, PROGRAMS] = ['cli', { 'claude-vscode': ' VS Code ' }]

/**
 * `code` says why: `closed`, `not_in_orca`, `busy` (it cannot take words right now), `not_claimed` or `failed`;
 * only with `unsure` the words may be there all the same.
 * The message is for the teammate; `detail` stays on this computer.
 */
export class DeliveryError extends Error {
  constructor(code, message, detail = '') {
    super(message)
    this.code = code
    this.detail = detail
  }
}

/**
 * The sessions that are open now. Claude Code keeps `sessions/<pid>.json` for each of its processes.
 * @typedef {{ pid: number, state: 'starting' | 'working' | 'idle' | 'waiting', entrypoint?: string }} Running `entrypoint`: in what; older ones do not say
 * @returns {Promise<Map<string, Running>>} of one that is open twice, the one outside Orca's chats
 */
export async function runningSessions(claudeDirs) {
  const found = new Map()
  for (const dir of claudeDirs) {
    const folder = path.join(dir, 'sessions')
    const names = (await readdir(folder).catch(() => [])).filter((name) => /^\d+\.json$/.test(name))
    for (const name of names) {
      const entry = parse(await readFile(path.join(folder, name), 'utf8').catch(() => ''))
      if (!entry || !await isStillRunning(entry)) continue
      const { sessionId, pid, status, entrypoint } = entry
      if (entrypoint !== ORCAS_CHAT || !found.has(sessionId)) found.set(sessionId, { pid, state: STATES[status] ?? 'starting', entrypoint })
    }
  }
  return found
}

/**
 * Whether a process is, for all that is known, none of a chat of Orca's.
 * @param {Running | undefined} running
 */
export const isOutsideChats = (running) => running !== undefined && running.entrypoint !== ORCAS_CHAT
/**
 * The program outside Orca that has it open, for a sentence; undefined for a terminal, which may be Orca's, and where that is not known.
 * @param {Running} running
 */
export const programOf = ({ entrypoint }) => (!entrypoint || [ORCAS_CHAT, A_TERMINAL].includes(entrypoint) ? undefined : PROGRAMS[entrypoint] ?? '别的程序')

/** After a crash the file stays, and its process number may belong to something else by now. */
async function isStillRunning({ pid, procStart }) {
  try {
    process.kill(pid, 0)
  } catch {
    return false
  }
  if (process.platform !== 'linux') return true
  const stat = await readFile(`/proc/${pid}/stat`, 'utf8').catch(() => '')
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
  const [state, startedAt] = [fields[0], fields[19]]
  return state !== 'Z' && (!procStart || startedAt === procStart)
}

/**
 * Where Orca has the session that this process runs. A chat keeps its place when it is closed.
 * @returns {Promise<{ chat?: string, terminal?: string, orca: string }>} `orca` is its command line
 */
export async function placeInOrca(pid) {
  const env = await environmentOf(pid)
  const orca = env.ORCA_CLI_COMMAND || (env.ORCA_CLI_BIN_DIR && path.join(env.ORCA_CLI_BIN_DIR, 'orca')) || 'orca'
  // In tmux or screen, Orca's terminal may be showing something else.
  if (env.ORCA_STRUCTURED_SESSION !== '1') return { orca, ...(!env.TMUX && !env.STY && { terminal: env.ORCA_TERMINAL_HANDLE }) }
  return (await isStartedByOrca(pid)) ? { chat: env.ORCA_AGENT_SESSION_ID, orca } : { orca }
}

/**
 * What can ask Orca itself about its chats, as the plugin's worker can: where a process of a chat does not show which one
 * that is, as on Windows, and where no process runs, that is the way to know.
 * @typedef {{ find(sessionId: string): Promise<{ id: string } | null>, say(chat: { id: string }, words: string): Promise<unknown> }} Chats
 */

/**
 * Where Orca has the session that this process runs, or that no process runs. One that `chats` knows of has no command line.
 * They also know a chat that had the session once: when somebody goes on with it outside Orca, that is not where it is.
 * `lastPlace`: the chat that had it when it ran last. That one can be at another session by now, as it is after /clear, and
 * what is sent there gets into that: so Orca is asked which chat has this one, if any.
 */
export async function placeOf(sessionId, { running, lastPlace, chats }) {
  const place = running ? await placeInOrca(running.pid) : {}
  if (place.chat || place.terminal || isOutsideChats(running)) return place
  if (chats) {
    const chat = await chats.find(sessionId)
    return chat ? { chat: chat.id } : place
  }
  const chat = !running && lastPlace?.chat ? await chatOf(lastPlace.orca, sessionId) : null
  return chat ? { chat, orca: lastPlace.orca } : place
}

/** The same as `chats` find, where there is only the command line that Orca gave the chat, as on a computer behind SSH and in WSL: Orca refuses the agent's own name of a session, and says which chat to name instead. */
async function chatOf(orca, sessionId) {
  const said = await command(orca, ['agent', 'show', sessionId, '--json']).then(() => '', (error) => error.said)
  const [, chat = null] = /orca_session_id:([\w-]+)/.exec(said) ?? []
  if (chat || said.includes('agent_unknown')) return chat
  throw new DeliveryError('failed', '没能问出这个会话现在在 Orca 的哪个聊天里，所以没有送，免得送进别的会话。稍后再发一次', said.slice(0, 500))
}

/** What an agent in a chat starts inherits the chat's environment, but it is not that chat. */
async function isStartedByOrca(pid) {
  const ps = (field, of) => run('ps', ['-o', `${field}=`, '-p', of]).then(({ stdout }) => stdout.trim(), () => '')
  return /orca/i.test(path.basename(await ps('comm', await ps('ppid', String(pid)))))
}

/**
 * Sends `text` to the session as if its owner had typed it.
 * @param {{ text: string, from: string }} message
 * @param {{ lastPlace?: { chat?: string, orca?: string }, claim: () => Promise<unknown>, chats?: Chats }} how `lastPlace`:
 *   where it ran before, if it is closed now. `claim` fails if the message should not be there any more: it is asked once
 *   the waiting is over, before anything is typed.
 */
export async function say(claudeDirs, sessionId, { text, from }, { lastPlace, claim, chats }) {
  const running = await whenStarted(claudeDirs, sessionId)
  leaveDecisionToOwner(running?.state)
  const { chat, terminal, orca } = await placeOf(sessionId, { running, lastPlace, chats })
  if (!chat && !running) throw new DeliveryError('closed', '这个会话现在没有打开')
  if (!chat) requireNoOtherProgram(running)
  await claim()
  if (chat) {
    const now = (await runningSessions(claudeDirs)).get(sessionId) // asking took a moment
    leaveDecisionToOwner(now?.state)
    if (now?.pid !== running?.pid && isOutsideChats(now)) throw new DeliveryError('not_in_orca', '这个会话刚刚在 Orca 外面打开了，消息没有送进去。主人在那边关掉它以后，再发')
    return orca ? toChat(orca, chat, signed(from, text), from) : through(chats.say({ id: chat }, signed(from, text)))
  }
  await requireInFront(running.pid)
  if (!terminal) throw new DeliveryError('not_in_orca', '这个会话不是直接在 Orca 的终端里打开的，消息送不进去')
  await requireInput(claudeDirs, sessionId, orca, terminal)
  await hand(orca, ['terminal', 'send', '--terminal', terminal, '--text', onOneLine(signed(from, text)), '--enter', '--json'])
}

/** Wherever the session runs: while Claude waits for its owner to decide, nobody else says anything. */
function leaveDecisionToOwner(state) {
  if (state === 'waiting') throw new DeliveryError('busy', '这个会话正在等它的主人确认一步操作，确认之后才能送消息')
}

/** What runs in another program has no terminal that anything could be typed into, and in a chat of Orca's a second agent would write into the same session. */
function requireNoOtherProgram(running) {
  const program = programOf(running)
  if (program) throw new DeliveryError('not_in_orca', `这个会话正在${program}里开着，不在 Orca 里，消息送不进去。主人在那边关掉它以后，再发`)
}

/** What is typed goes to whatever is in front in that terminal, and a shell would run it. */
async function requireInFront(pid) {
  if (!TYPES_INTO_TERMINALS) throw new DeliveryError('not_in_orca', '这个会话正在一个终端里开着，在 Windows 上消息还送不进终端。主人在那边关掉它以后，再发；也可以接过来继续')
  const { stdout } = await run('ps', ['-o', 'pgid=,tpgid=,stat=,args=', '-p', String(pid)]).catch(() => ({ stdout: '' }))
  const [, group, groupInFront, state, program] = /^\s*(\d+)\s+(-?\d+)\s+(\S+)\s+(.*)/.exec(stdout) ?? []
  if (!group || group !== groupInFront || state.startsWith('T') || !/claude/i.test(program)) {
    throw new DeliveryError('busy', '这个会话的终端现在停在别的程序上，消息送不进去')
  }
}

/**
 * Enter sends all that is in the input box and answers a question on screen, so there must be an
 * empty box. Orca gives a grey suggestion there as if it had been typed; that goes away with the
 * first key, and a space is easily taken back.
 */
async function requireInput(claudeDirs, sessionId, orca, terminal) {
  const read = async () => {
    const screen = parse(await command(orca, ['terminal', 'read', '--terminal', terminal, '--screen', '--json']))?.result?.terminal
    return screen?.source === 'screen' ? inputOnScreen(screen) : null
  }
  const type = async (key) => {
    await command(orca, ['terminal', 'send', '--terminal', terminal, '--text', key, '--json'])
    await sleep(REDRAW)
  }
  let input = await read()
  if (input) {
    await type(' ')
    input = await read()
    await type('\x7f')
  }
  const state = (await runningSessions(claudeDirs)).get(sessionId)?.state
  leaveDecisionToOwner(state) // reading the screen took a while, and Enter would answer for them
  if (input === null || (state !== 'idle' && state !== 'working')) throw new DeliveryError('busy', '这个会话现在收不了消息，稍后再发一次')
  if (input !== '') throw new DeliveryError('busy', '这个会话的输入框里有还没发出去的字，等它的主人处理完再发')
}

/** Claude Code swallows what is typed before it has finished starting. */
async function whenStarted(claudeDirs, sessionId) {
  for (const end = Date.now() + START_LIMIT; ;) {
    const running = (await runningSessions(claudeDirs)).get(sessionId)
    if (running?.state !== 'starting' || Date.now() > end) return running
    await sleep(200)
  }
}

/** `agent send` is what a person's message goes through; Orca before 1.4.3 only has agent mail. */
async function toChat(orca, chat, message, from) {
  const address = `orca_session_id:${chat}`
  // Agent mail needs a sender, and the chat itself is the only one there is here.
  const sender = { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: chat }
  try {
    await hand(orca, ['agent', 'send', address, '--text', message, '--json'], sender)
  } catch (error) {
    if (!/unknown command/i.test(error.detail)) throw error
    await hand(orca, ['orchestration', 'send', '--to', address, '--type', 'question', '--subject', `${from} 在共享会话里说`, '--body', message, '--json'], sender)
  }
}

/** The command that carries the message. When Orca does not end in time, or does not know, it may have done it. */
async function hand(orca, args, orcaEnv) {
  try {
    await command(orca, args, orcaEnv)
  } catch (error) {
    throw error.isCutOff || error.said.includes(MAYBE_TAKEN) ? new DeliveryError('unsure', UNSURE, error.detail) : error
  }
}

/** The same of what `chats` was asked to say. */
async function through(saying) {
  try {
    await saying
  } catch ({ code, message }) {
    throw ['cut_off', MAYBE_TAKEN].includes(code) ? new DeliveryError('unsure', UNSURE, message) : new DeliveryError('failed', NOT_TAKEN, message)
  }
}

/** Without what Orca told the terminal that this program was started in, which may be long gone. A failure has all that Orca `said`. */
async function command(orca, args, orcaEnv = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('ORCA_')))
  try {
    return (await run(orca, args, { timeout: 30_000, cwd: homedir(), env: { ...env, ...orcaEnv }, maxBuffer: 8 * 1024 * 1024 })).stdout
  } catch (error) {
    const detail = `${error.stderr || error.stdout || error.message}`.trim().slice(0, 500)
    throw Object.assign(new DeliveryError('failed', NOT_TAKEN, detail), { isCutOff: error.killed, said: `${error.stdout ?? ''}\n${error.stderr || error.message}` })
  }
}

/** The environment a process was started with; empty where the system does not show it. */
async function environmentOf(pid) {
  const text = process.platform === 'linux'
    ? await readFile(`/proc/${pid}/environ`, 'utf8').catch(() => '')
    : process.platform === 'darwin'
      ? await run('ps', ['eww', '-o', 'command=', '-p', String(pid)]).then(({ stdout }) => stdout.replaceAll(' ', '\0'), () => '')
      : ''
  return Object.fromEntries(text.split('\0').filter((entry) => /^(ORCA_|TMUX=|STY=)/.test(entry)).map((entry) => {
    const at = entry.indexOf('=')
    return [entry.slice(0, at), entry.slice(at + 1)]
  }))
}
