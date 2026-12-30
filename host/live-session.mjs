/** Finds the running Claude Code processes, and types messages into their sessions through Orca. */
import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { isBefore, LEAVES_THE_BOX } from './claude-versions.mjs'
import { asksNobody, newestFiles, parse, permissionModeOf } from './files.mjs'
import { onOneLine, signed } from './message.mjs'
import {
  AT_WORK, CHAT_MOVED_ON, DECISION, DeliveryError, NO_ANSWER, NOT_DIRECTLY, NOT_IN_FRONT, NOT_NOW, NOT_OPEN, notStarted, NOT_TAKEN, NO_ORCA_COMMAND, ONLY_ENTER, OPENED_OUTSIDE, openIn, SEVERAL, UNKNOWN_TO_ORCA, WHICH_CHAT
} from './not-delivered.mjs'
import { askOrca, bringThrough } from './orca-command.mjs'
import { listenFor } from './said-since.mjs'
import { putBackKeysOf, SEND_NOW, whyOnlyEnter } from './send-key.mjs'
import { isOutOfBox, typeInto } from './typing.mjs'

const run = promisify(execFile)
const STATES = { busy: 'working', idle: 'idle', waiting: 'waiting' }
const START_LIMIT = 20_000
/** What Orca answers when it cannot say itself whether a chat took a message. */
const MAYBE_TAKEN = 'operation_unknown'
/** What Orca calls it that the folder is gone in which the agent of a chat worked. */
const FOLDER_GONE = 'launchFolderMissing'
/** What Claude writes down of the program that started it, where that is a chat of Orca's (claude-chat-entrypoint.ts in Orca's source, since 1.4.274). */
const ORCAS_CHAT = 'orca'
/** The same of a terminal, whosever that is, and of programs that people know by a name; to stand between other words. */
const [A_TERMINAL, PROGRAMS] = ['cli', { 'claude-vscode': ' VS Code ' }]

/**
 * The sessions that are open now. Claude Code keeps `sessions/<pid>.json` for each of its processes.
 * @typedef {{ pid: number, state: 'starting' | 'working' | 'idle' | 'waiting', startedAt?: number, entrypoint?: string, version?: string, home?: string }} Running
 *   `startedAt`, `entrypoint`, `version`: since when, in what, and which Claude Code that is; older ones do not say. `home`: the folder with its settings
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
      const { sessionId, pid, status, startedAt, entrypoint, version } = entry
      if (entrypoint !== ORCAS_CHAT || !found.has(sessionId)) found.set(sessionId, { pid, state: STATES[status] ?? 'starting', startedAt, entrypoint, version, home: dir })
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
 * Where Orca has a session: in a chat of its own, or in one of its terminals; with neither, nothing can be said there.
 * @typedef {{ chat?: string, terminal?: string, isSeveral?: boolean, orca?: string, env?: Record<string, string> }} Place
 *   `orca` is its command line, if there is one, and `env` what that needs to know; `isSeveral`: it is open in more than one place
 */

/**
 * Where Orca has the session that this process runs. A chat keeps its place when it is closed.
 * @returns {Promise<Place>}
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
 * @typedef {{ find(sessionId: string): Promise<{ id: string } | null>, which?(sessionId: string): Promise<{ id: string } | null>, say(chat: { id: string }, words: string): Promise<unknown>, isEmpty?(chat: { id: string }): Promise<boolean>, visual?(chat: { id: string }, about: object): Promise<any>, visualImage?(chat: { id: string }, about: object): Promise<any> }} Chats
 */

/**
 * Where Orca has the session that this process runs, or that no process runs. One that `chats` knows of has no command line.
 * They also know a chat that had the session once: when somebody goes on with it outside Orca, that is not where it is.
 * `lastPlace`: the chat that had it when it ran last. That one can be at another session by now, as it is after /clear, and
 * what is sent there gets into that: so Orca is asked which chat has this one, if any. `whereIs`: asks Orca for the place of
 * one that runs in none of its newer chats, on a computer where a process does not show that itself.
 * @param {{ running?: Running, lastPlace?: Place, chats?: Chats, whereIs?: (sessionId: string) => Promise<Place> }} known
 * @returns {Promise<Place>}
 */
export async function placeOf(sessionId, { running, lastPlace, chats, whereIs }) {
  const place = running && !whereIs ? await placeInOrca(running.pid) : {}
  if (place.chat || place.terminal) return place
  const chat = chats && !isOutsideChats(running) ? await chats.find(sessionId) : null
  if (chat) return { chat: chat.id }
  if (running) return whereIs ? askedFor(whereIs, sessionId) : place
  const before = !chats && lastPlace?.chat ? await chatOf(lastPlace, sessionId) : null
  return before ? { chat: before, orca: lastPlace.orca } : place
}

async function askedFor(whereIs, sessionId) {
  return whereIs(sessionId).catch((error) => {
    throw error instanceof DeliveryError ? error : new DeliveryError('failed', NOT_TAKEN, error.message)
  })
}

/**
 * The chat that Orca has a session in, where there is only a command line to ask, as on a computer behind SSH and in WSL.
 * Orca refuses the agent's own name of a session, and says which chat to name instead; that it names two is no answer.
 * @param {Place} place
 * @returns {Promise<string | null>} null when it is in none
 */
export async function chatOf(place, sessionId) {
  const { said, detail } = await askOrca(place, ['agent', 'show', sessionId, '--json']).then(() => ({ said: '', detail: 'orca agent show：没有说它自己的名字' }), (error) => error)
  const [chat, ...others] = new Set([...said.matchAll(/orca_session_id:([\w-]+)/g)].map(([, id]) => id))
  if (chat && others.length === 0) return chat
  if (!chat && said.includes('agent_unknown')) return null
  throw new DeliveryError('failed', WHICH_CHAT, detail)
}

/** What an agent in a chat starts inherits the chat's environment, but it is not that chat. */
async function isStartedByOrca(pid) {
  const ps = (field, of) => run('ps', ['-o', `${field}=`, '-p', of]).then(({ stdout }) => stdout.trim(), () => '')
  return /orca/i.test(path.basename(await ps('comm', await ps('ppid', String(pid)))))
}

/**
 * Sends `text` to the session as if its owner had typed it.
 * @param {{ text: string, from: string, own?: boolean }} message `own`: its owner wrote it
 * @param {{ lastPlace?: Place, claim: (said: { into: 'chat' | 'terminal', again?: true }) => Promise<unknown>, chats?: Chats, whereIs?: (sessionId: string) => Promise<Place>, itself?: import('./orca-terminal.mjs').Itself }} how
 *   `claim` fails if the message should not be there any more: it is asked once the waiting is over, before anything is
 *   typed, and into a terminal `again` right before Enter, which can be a while later. For the others see `placeOf`.
 * @returns {Promise<{ queued?: string | null, isJoined?: boolean, isKept?: true }>} `queued`: the name that Orca's queue has it under, if it waits there; null if it went
 *   straight in; undefined where Orca does not say, as of a terminal. `isJoined`: it is one message there with what its owner was typing; `isKept`: what they were typing is put away, see `typeInto`
 */
export async function say(claudeDirs, sessionId, { text, from, own = false }, { lastPlace, claim, chats, whereIs, itself }) {
  const running = await whenStarted(claudeDirs, sessionId)
  if (!own) leaveDecisionToOwner(running?.state)
  const place = await placeOf(sessionId, { running, lastPlace, chats, whereIs })
  if (!place.chat && !running) throw new DeliveryError('closed', NOT_OPEN)
  // What goes into a chat waits there until the owner has decided, and decides nothing. In a terminal, Enter would press what is chosen in the menu.
  if (!place.chat) leaveDecisionToOwner(running.state)
  // What runs in another program has no terminal that anything could be typed into, and in a chat of Orca's a second agent would write into the same session.
  const program = !place.chat && programOf(running)
  if (program) throw new DeliveryError('not_in_orca', openIn(program))
  if (!place.chat && !place.orca) throw new DeliveryError('not_in_orca', NO_ORCA_COMMAND)
  if (!place.chat && !place.terminal) throw new DeliveryError('not_in_orca', place.isSeveral ? SEVERAL : whereIs ? UNKNOWN_TO_ORCA : NOT_DIRECTLY)
  const [mayAsk, onlyEnter] = place.chat ? [false, ''] : await Promise.all([mayAskOwner(claudeDirs, sessionId, running), whyOnlyEnter(running)])
  if (onlyEnter && mayAsk) throw new DeliveryError('not_safe', ONLY_ENTER[onlyEnter])
  await claim({ into: place.chat ? 'chat' : 'terminal' })
  if (place.chat) {
    const now = (await runningSessions(claudeDirs)).get(sessionId) // asking took a moment
    if (!own) leaveDecisionToOwner(now?.state)
    if (now?.pid !== running?.pid && isOutsideChats(now)) throw new DeliveryError('not_in_orca', OPENED_OUTSIDE)
    await requireInChat(place.chat, async () => (chats ? (await chats.find(sessionId))?.id : chatOf(place, sessionId)))
    return { queued: await (place.orca ? toChat(place, signed(from, text), from) : through(chats.say({ id: place.chat }, signed(from, text)))) }
  }
  const requireReady = async () => {
    const now = (await runningSessions(claudeDirs)).get(sessionId)
    // The same session in another process was opened anew, maybe elsewhere: in this terminal there is a shell by now.
    // One that asks nobody before it runs something still asks which of two ways its owner wants, and Enter would take the first: so it goes there only while Claude rests.
    requireTaking(now?.pid === running.pid ? now.state : undefined, mayAsk || onlyEnter !== '')
    if (!whereIs) await requireInFront(running.pid)
  }
  const words = onOneLine(signed(from, text))
  const { how, isKept } = await typeInto({ ...place, itself }, words, {
    isInFront: !whereIs, sendKey: onlyEnter ? null : SEND_NOW, putBack: await putBackKeysOf(running), isCovered: isBefore(running.version, LEAVES_THE_BOX), isSaid: await listenFor(claudeDirs, sessionId, words, onlyEnter !== ''),
    isAtRest: async () => {
      const now = (await runningSessions(claudeDirs)).get(sessionId)
      return now?.pid === running.pid && now.state === 'idle'
    },
    requireReady, requireWanted: () => claim({ into: 'terminal', again: true })
  })
  return { isJoined: how === 'joined', ...(isKept && { isKept }) }
}

/**
 * Whether nothing brings words into a session any more that were typed into its terminal a while ago and are not in it: nobody has it open, or Claude rests there and they do not stand in
 * its box. False also where nobody can see that.
 * @param {string} words as they were typed @param {(sessionId: string) => Promise<Place>} [whereIs] see `placeOf`
 */
export async function isLostThere(claudeDirs, sessionId, words, whereIs) {
  const running = (await runningSessions(claudeDirs)).get(sessionId)
  if (!running) return true
  if (running.state !== 'idle') return false
  const { terminal, ...place } = await placeOf(sessionId, { running, whereIs }).catch(() => ({}))
  return Boolean(terminal) && isOutOfBox({ terminal, ...place }, words)
}

/**
 * Orca takes words for a chat by the chat's name alone, and in the same chat its owner can go on with another session, as
 * after /clear. So it is asked once more which chat has the session, as the last thing before the words go in. What happens
 * in the moment between the two, nobody can know: Orca has no way to be told for which session the words are.
 * @param {() => Promise<string | null | undefined>} find the chat that has it now
 */
export async function requireInChat(chat, find) {
  const now = await find().catch((error) => {
    // An Orca from before 1.4.3 cannot be asked, and has no chats that go on with another session.
    if (/unknown command/i.test(error.detail ?? '')) return chat
    throw error
  })
  if (now !== chat) throw new DeliveryError('failed', CHAT_MOVED_ON)
}

/** While Claude waits for its owner to decide, nobody else says anything, wherever the session runs. */
function leaveDecisionToOwner(state) {
  if (state === 'waiting') throw new DeliveryError('busy', DECISION)
}

/**
 * Whether Claude can ask its owner something at any moment while it works, which an Enter would answer: unless it was said
 * in there since it was opened that it asks nobody.
 */
async function mayAskOwner(claudeDirs, sessionId, { startedAt }) {
  const found = (await newestFiles(claudeDirs)).find(({ id }) => id === sessionId)
  const mode = found && await permissionModeOf(found, startedAt).catch(() => '')
  return !asksNobody(mode)
}

/** While Claude starts, and once it has ended, it takes nothing; nor does it at work, when that may ask its owner something. */
function requireTaking(state, mayAsk) {
  leaveDecisionToOwner(state)
  if (state === 'working' && mayAsk) throw new DeliveryError('working', AT_WORK)
  if (state !== 'idle' && state !== 'working') throw new DeliveryError('busy', NOT_NOW)
}

/** What is typed goes to whatever is in front in that terminal, and a shell would run it. */
async function requireInFront(pid) {
  const { stdout } = await run('ps', ['-o', 'pgid=,tpgid=,stat=,args=', '-p', String(pid)]).catch(() => ({ stdout: '' }))
  const [, group, groupInFront, state, program] = /^\s*(\d+)\s+(-?\d+)\s+(\S+)\s+(.*)/.exec(stdout) ?? []
  if (!group || group !== groupInFront || state.startsWith('T') || !/claude/i.test(program)) {
    throw new DeliveryError('busy', NOT_IN_FRONT)
  }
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
async function toChat(place, message, from) {
  let said
  const address = `orca_session_id:${place.chat}`
  // Agent mail needs a sender, and the chat itself is the only one there is here.
  const sender = { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: place.chat }
  try {
    said = await bringToChat(place, ['agent', 'send', address, '--text', message, '--json'], sender)
  } catch (error) {
    if (!/unknown command/i.test(error.detail)) throw error
    await bringThrough(place, ['orchestration', 'send', '--to', address, '--type', 'question', '--subject', `${from} 在共享会话里说`, '--body', message, '--json'], sender)
  }
  return queuedAs(parse(said ?? '')?.result)
}

/** Where a message is that a chat took, as `orca agent send` answers: see `say`. */
export function queuedAs({ receipt } = {}) {
  if (!receipt?.delivery) return undefined
  return receipt.delivery === 'admitted_queued' ? receipt.chat.operationId : null
}

/** Orca may not know itself whether a chat took it. */
async function bringToChat(place, args, orcaEnv) {
  try {
    return await bringThrough(place, args, orcaEnv)
  } catch (error) {
    throw error.detail.includes(MAYBE_TAKEN) ? new DeliveryError('unsure', NO_ANSWER, error.detail) : error
  }
}

/** The same of what `chats` was asked to say, to this agent. `refused`: Orca took the words, and could not give them to it. */
export async function through(saying, agent = 'Claude') {
  try {
    return queuedAs(await saying)
  } catch ({ code, message, refused }) {
    if (refused) throw new DeliveryError(refused === FOLDER_GONE ? 'folder_gone' : 'failed', notStarted(refused, agent), message)
    throw ['cut_off', MAYBE_TAKEN].includes(code) ? new DeliveryError('unsure', NO_ANSWER, message) : new DeliveryError('failed', NOT_TAKEN, message)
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
