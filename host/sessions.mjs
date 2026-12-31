/**
 * The sessions of every agent whose files this program can read. How those of an agent are found, described and followed
 * is known here by the agent's kind: one more agent is one more entry. A session goes by the name it has on the server.
 */
import { createHash } from 'node:crypto'
import { CLAUDE, isClaude, sourceOf } from './agents.mjs'
import { ClaudeTranscript } from './claude-transcript.mjs'
import * as codex from './codex-files.mjs'
import { claudeDirs, describe, findSession as findClaudes, newestFiles } from './files.mjs'
import { featuresOf } from './link.mjs'
import { AGENTS, cannotOpen } from './orca-agents.mjs'
import * as orca from './orca-files.mjs'
import { followSession as followWithOrca } from './orca-transcript.mjs'
import { chatWith } from './switched/chats.mjs'
import { asOneChat, ChatTranscript } from './switched/one-chat.mjs'

/** For an agent that is read with Orca's code: what differs between those is in orca-agents.mjs. */
const withOrca = (kind) => ({ files: (ids) => orca.sessionsOf(kind, ids), find: orca.findSession, describe: orca.describe, follow: followWithOrca, isLacking: () => cannotOpen(kind) })

/**
 * Orca's names of the agents. `files(ids)`: its sessions; it may leave out those that are not among `ids`, if that is given.
 * `isLacking`: whether it has some that this Node cannot even find, once `files` was asked.
 */
const READERS = {
  claude: {
    files: () => newestFiles(claudeDirs()),
    find: (id) => findClaudes(claudeDirs(), id),
    describe,
    follow: (session) => new ClaudeTranscript(session)
  },
  codex: {
    files: codex.newestSessions,
    find: codex.findSession,
    describe: codex.describe,
    follow: (session) => new codex.CodexTranscript(session)
  },
  ...Object.fromEntries(Object.keys(AGENTS).map((kind) => [kind, withOrca(kind)]))
}

/** Of all agents but Claude. */
export const OTHERS_READ = Object.keys(READERS).filter((kind) => kind !== CLAUDE.kind)

const readerFor = ({ id }) => READERS[sourceOf(id).agent.kind]

/**
 * The files of all sessions of Claude's, and of those sessions of other agents that are among `ids`: one for each, see
 * `newestFiles`. Of another agent, only what its owner shared is ever brought to the server, so nobody needs to go
 * through its files before that.
 * @param {Iterable<string>} ids
 */
export async function sessionFiles(ids) {
  const others = new Set([...ids].filter((id) => !isClaude(sourceOf(id).agent)))
  const kinds = new Set([CLAUDE.kind, ...[...others].map((id) => sourceOf(id).agent.kind)])
  const found = await Promise.all(Object.entries(READERS).filter(([kind]) => kinds.has(kind)).map(([kind, { files }]) => files(new Set([...others].filter((id) => sourceOf(id).agent.kind === kind)))))
  return found.flat().filter(({ id }) => isClaude(sourceOf(id).agent) || others.has(id))
}

/** When a session was used last, by its file; null for none. This looks through all files of its agent. */
export const usedAtOf = async (id) => (await sessionFiles([id])).find((file) => file.id === id)?.mtimeMs ?? null

/** What is known about the session in one of those files; null for an empty one. `byPrograms`: see `describe` in codex-files.mjs. @param {{ byPrograms?: boolean }} [how] */
export const describeSession = async (file, how) => withEarlier(await readerFor(file).describe(file, how))

/** With what was said to other agents before in the same chat of Orca's, see switched/. */
async function withEarlier(session) {
  const known = session && chatWith(session.id)
  if (!known || known.at === 0) return session
  const { chat: { ids, name }, at } = known
  const earlier = await Promise.all(ids.slice(0, at).map((id) => aloneLately(id)))
  return asOneChat(session, earlier.filter((one) => one !== null), at === ids.length - 1 ? name : null)
}

/** One that its chat has left is not written on: it stays as it was read. One that was not found can still come. @type {Map<string, { at: number, session: Promise<object | null> }>} */
const alone = new Map()
const LOOKED_FOR = 60_000
function aloneLately(id) {
  const before = alone.get(id)
  if (before && performance.now() - before.at < LOOKED_FOR) return before.session
  const one = { at: performance.now(), session: readAlone(id).catch(() => null) }
  alone.set(id, one)
  void one.session.then((session) => { if (session) one.at = Infinity })
  return one.session
}

async function readAlone(id) {
  const file = (await readerFor({ id })?.files(new Set([id])))?.find((one) => one.id === id)
  return file ? await readerFor(file).describe(file, { byPrograms: true }) : null
}

/** Whether a session is only what a chat was with an agent before, and the one that it goes on in is here. @param {string} id */
export async function isLeftBehind(id) {
  const known = chatWith(id)
  if (!known || known.at === known.chat.ids.length - 1) return false
  return await aloneLately(known.chat.ids.at(-1)) !== null
}

/** Whether the file of a session says that all that was said in it was taken back. Only Codex writes that down. */
export const isTakenBackWhole = async (file) => sourceOf(file.id).agent.kind === codex.CODEX.kind && codex.isTakenBackWhole(file)

/** Whether this program reads the sessions of the agent of this kind. */
export const reads = (kind) => Object.hasOwn(READERS, kind)

/** What is known about the session of this name, whoever had it; null for none. `findSession` is for doing something with one, which is not done with what programs ran with Codex. */
export async function readSession(id) {
  const file = (await readerFor({ id })?.files(new Set([id])))?.find((one) => one.id === id)
  return file ? describeSession(file, { byPrograms: true }) : null
}

export const findSession = async (id) => withEarlier((await readerFor({ id })?.find(id)) ?? null)

/** Reads a session from its beginning, and what is added to it. `keepsPictures`: with the pictures, see pictures.mjs. @param {{ keepsPictures?: boolean }} [how] @returns {import('./claude-transcript.mjs').ClaudeTranscript | codex.CodexTranscript | ReturnType<typeof followWithOrca>} */
export const followSession = (session, how) => (session.earlier ? new ChatTranscript(session, (one) => followSession(one, how)) : readerFor(session).follow(session, how))

/**
 * Why a team server takes no sessions of an agent; null when it does. `old_server`: it is from before that agent, and
 * may store any session as one of Claude's. `off`: whoever runs it has turned that off, and it refuses them by itself.
 * @param {Awaited<ReturnType<typeof featuresOf>>} features what that server says that it can do
 * @returns {'old_server' | 'off' | null}
 */
export function whyNotIn(features, { kind }) {
  if (features?.on.includes(kind)) return null
  return features?.off.includes(kind) ? 'off' : 'old_server'
}

/** @returns {Promise<Record<string, ReturnType<typeof whyNotIn>>>} that of the team server's, for each agent but Claude */
export async function whyNotTaken(link) {
  const features = await featuresOf(link)
  return Object.fromEntries(OTHERS_READ.map((kind) => [kind, whyNotIn(features, { kind })]))
}

/**
 * What a session is at, as far as this computer can tell. Claude Code notes which sessions it has open. Of any other agent
 * Orca knows, of those that run in it, and Codex's files tell that a turn goes on. Of all others nobody knows: somebody can
 * have one open in a terminal that is none of Orca's.
 *
 * Orca calls an agent at work for as long as anything runs that it left behind, like the server of a preview, though its turn is over and it
 * takes the next words (`foldAgentLeadStatus` in its source), and does not tell a plugin which of the two it is. So where the file says that
 * the turn is over, that counts, as it does in the chat that its owner sees.
 * @param {string} sourceId
 * @param {{ state: string } | undefined} running where it is known to be open @param {string} [said] what its files say
 * @param {boolean} [hasEnded] these say that its last turn is over: only those of Codex do
 */
export function stateNow(sourceId, running, said, hasEnded = false) {
  if (running) return running.state === 'working' && hasEnded ? 'idle' : running.state
  return isClaude(sourceOf(sourceId).agent) ? said ?? 'closed' : said === 'working' ? said : 'unknown'
}

/**
 * When a session was used last, as a list goes by it: by the time of its file. To read what is in thousands of files for
 * that would take too long, and the name of one of Codex's says when it began. Many files can have the same time, as after
 * a backup was put back, and a list goes on after the last moment that it gave: so within the millisecond each session
 * has a moment of its own, as fine as a number can tell them apart.
 */
export const momentOf = (time, id) => Math.floor(time) + createHash('sha1').update(id).digest().readUInt16BE() % 4096 / 4096

/**
 * The newest sessions of an agent that people had, leaving out what programs ran on their own. In this list and in the
 * others here, `isWanted` says of each session whether it counts at all: as many as are asked for are found of those.
 * @param {string} kind @param {number} limit @param {{ isWanted?: (session: { id: string, usedAt: number }) => boolean }} [how]
 */
export const listSessions = async (kind, limit, how) => described(await newest([kind]), limit, how)

/** Whoever goes further and further back is told of the files as they were found this long ago at most. */
const LATELY = 10_000
/** @typedef {{ kinds: string, before: number, at: number, files: object[] }} Look `at`: when the files began to be looked through */
/** @type {Look | null} the newest one, and what was asked for last with it */
let last = null
/** One that began before another and ends after it does not take its place: it does not know of what came between. @param {Look} look */
function keep(look) {
  if (last === null || look.at >= last.at) last = look
  return look
}

/**
 * As many sessions of these agents that were last used before a moment, the newest first. Those that programs ran on
 * their own are among them, and each says so. To look through thousands of files takes longer than to read those of one
 * batch, so it is done once for the batches that follow on each other; whoever begins anew is told of what there is now.
 */
export async function listOlder(kinds, before, limit, how) {
  const now = performance.now() // no clock that somebody sets
  const goesOn = last !== null && last.kinds === kinds.join() && before < last.before && now - last.at < LATELY
  const { files } = keep(goesOn ? { ...last, before } : { kinds: kinds.join(), before, at: now, files: await newest(kinds) })
  return described(files.filter(({ usedAt }) => usedAt < before), limit, { ...how, byPrograms: true })
}

/**
 * The newest sessions of these agents, as `listOlder` gives those before a moment; and of every agent but Claude that has
 * any here how many this Node cannot read, whoever had them. `isLacking`: it cannot even find any, see `READERS`.
 * @param {string[]} kinds
 * @returns {Promise<{ sessions: object[], counted: Record<string, { unreadable: number, isLacking: boolean }>, took: { find: number, read: number, anew: number, slowest?: { kind: string, size: number, ms: number } } }>} `took`: how long each part of it took, in milliseconds, and how many files had to be read
 */
export async function listNewest(kinds, limit, how) {
  const at = performance.now()
  const all = await newest(Object.keys(READERS))
  const kindOf = ({ id }) => sourceOf(id).agent.kind
  const counted = {}
  for (const kind of OTHERS_READ) {
    const its = all.filter((file) => kindOf(file) === kind)
    const isLacking = its.length === 0 && READERS[kind].isLacking?.() === true
    if (its.length > 0 || isLacking) counted[kind] = { unreadable: its.filter(({ isUnreadable }) => isUnreadable).length, isLacking }
  }
  const { files } = keep({ kinds: kinds.join(), before: Infinity, at, files: all.filter((file) => kinds.includes(kindOf(file))) })
  const [foundAt, counts] = [performance.now(), { anew: 0 }]
  const sessions = await described(files, limit, { ...how, byPrograms: true, counts })
  return { sessions, counted, took: { find: foundAt - at, read: performance.now() - foundAt, ...counts } }
}

/** The files of all sessions of these agents, the one that was used last first. What one is called can stand inside alone, and is known only once it was read: its place stays the same. */
async function newest(kinds) {
  const files = (await Promise.all(kinds.map((kind) => READERS[kind].files()))).flat()
  return files.map((file) => ({ ...file, usedAt: momentOf(file.mtimeMs, file.kind ? file.file : file.id) })).sort((a, b) => b.usedAt - a.usedAt)
}

/** What was read of a file for a list, by its path; the one that was asked for longest ago goes first. Not on the disk: what was said last is in it. @type {Map<string, { as: string, session: object | null }>} */
const remembered = new Map()
const REMEMBERED = 2_000
/** One that changed a moment ago may still be at work, which goes by the time: it is read each time. */
const SETTLED = 6 * 60_000

/** What is being read for a list right now, by its path. A panel asks again while the first list of a computer is still on its way, and six lists that each read all of it took two minutes in the place of one. @type {Map<string, { as: string, session: Promise<object | null> }>} */
const underWay = new Map()

/** A file that has not changed since it was read for a list is not opened again. What Codex calls a session stands in a file of its own. `counts.anew`: how many had to be read. */
async function describedOnce(file, byPrograms, counts) {
  const { id, size, mtimeMs, ino } = file
  const { agent, id: name } = sourceOf(id)
  const isSettled = Date.now() - mtimeMs > SETTLED
  const as = JSON.stringify([id, size, mtimeMs, ino, byPrograms, agent.kind === codex.CODEX.kind ? await codex.nameOf(name) : '', chatWith(id)])
  const before = remembered.get(file.file)
  if (isSettled && before?.as === as) {
    remembered.delete(file.file)
    remembered.set(file.file, before)
    return before.session
  }
  const going = underWay.get(file.file)
  if (going?.as === as) return going.session
  counts.anew++
  const one = { as, session: describeSession(file, { byPrograms }) }
  underWay.set(file.file, one)
  const from = performance.now()
  const session = await one.session.finally(() => {
    if (underWay.get(file.file) === one) underWay.delete(file.file)
    const ms = performance.now() - from
    if (ms > (counts.slowest?.ms ?? 0)) counts.slowest = { kind: agent.kind, size, ms }
  })
  remembered.delete(file.file)
  if (isSettled && size !== undefined) remembered.set(file.file, { as, session })
  if (remembered.size > REMEMBERED) remembered.delete(remembered.keys().next().value)
  return session
}

/** So many files are read side by side: one after the other, the first list of a computer with many long sessions took 37 seconds. */
const AT_ONCE = 6

/** One session can be there twice, in the homes of two accounts. Of a chat that went on with another agent only the newest one is listed, and one that is shared by itself (`isShared`): its owner can end that from its row alone. */
async function described(files, limit, { byPrograms = false, isWanted = (_session) => true, isShared = (_id) => false, counts = { anew: 0 } } = {}) {
  const found = new Map()
  for (let next = 0; next < files.length && found.size < limit; next += AT_ONCE) {
    const some = files.slice(next, next + AT_ONCE)
    const read = await Promise.all(some.map((file) => describedOnce(file, byPrograms, counts).catch(() => null))) // one that cannot be read does not hide the others
    const isLeftOut = await Promise.all(read.map((session) => session && !isShared(session.id) && isLeftBehind(session.id)))
    for (const [nth, session] of read.entries()) {
      if (isLeftOut[nth]) continue
      const { usedAt } = some[nth]
      if (found.size < limit && session && (byPrograms || !session.byProgram) && !found.has(session.id) && isWanted({ id: session.id, usedAt })) found.set(session.id, { ...session, usedAt })
    }
  }
  return [...found.values()]
}
