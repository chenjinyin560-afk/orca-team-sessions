/**
 * What the team server has of a conversation (host/conversation.mjs), as the rows that Orca draws its own chats from: see
 * src/shared/agent-session/journal/agent-session-journal-types.ts in Orca's source (MIT, at 302b45e6). Nothing is asked for
 * or kept here. What Orca has no row for is said in words, in its place.
 *
 * Which card a step becomes, Orca decides by its name and what it was given. Those of Claude Code are given as they are.
 */
import { createHash } from 'node:crypto'
import { readablePaths } from '../clean.mjs'
import { signatureOf } from '../message.mjs'
import { noAnswerIn, wordsFor } from '../no-answer.mjs'
import { PICTURE_LEFT_OUT } from '../pictures.mjs'
import { blocksOf, linkedIn, pathOfSaid } from './attachments.mjs'

/** Between two items of the server there is room for the rows of one, and behind the last one for what is only here. */
const ROOM = 1000
const MINE_AT = 900
const MAX_AUTO = 300
/** So much of a step's output goes along. All of it can be read in the panel. */
const MAX_OUTPUT = 64_000
const PICTURE = '［图片没有随会话共享］'
/** A turn of the owner's chat begins as the words get to its agent, which notes them in its file by its own clock, some in whole seconds. */
const NEAR = 15_000
/** Some agents note in their files only when something began, and to the second: of a turn as short as that nobody knows how long it went on. */
const NO_TIME = 1_000
/** So much of the beginning tells whether two texts are the same one. */
const BEGINNING = 120
const AT_WORK = ['working', 'starting', 'waiting']

export const nameOfSent = (clientMessageId) => `orca:${encodeURIComponent(clientMessageId)}`
/** One of the four kinds of names that Orca can take apart. */
const nameOf = (...parts) => ['legacy', 'team', ...parts].map((one) => encodeURIComponent(one)).join(':')

/** @param {string} text @param {number} [more] how many characters of it never came here */
export function bounded(text, more = 0) {
  const head = text.length > MAX_OUTPUT ? text.slice(0, MAX_OUTPUT) : text
  return { head, byteLength: Buffer.byteLength(text) + more, digest: createHash('sha256').update(text).digest('hex'), truncated: more > 0 || head.length < text.length }
}

/** What was made of a block once, for as long as the block is there: long outputs are not gone through again with each word that comes. */
const [given, came] = [new WeakMap(), new WeakMap()]
const once = (made, block, make) => made.get(block) ?? made.set(block, make()).get(block)

/** Everywhere in what a step was given. */
function readable(value) {
  if (typeof value === 'string') return readablePaths(value)
  if (Array.isArray(value)) return value.map(readable)
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, readable(one)])) : value
}

const spoken = (role, blocks) => ({ kind: 'message', role, blocks: typeof blocks === 'string' ? [{ type: 'text', text: blocks }] : blocks })
/** Whoever may write into it may see its files, and a picture is one: once its computer has said that it gives them. */
const hasPictures = ({ hasFiles, mayWrite, isGone }) => Boolean(hasFiles && mayWrite !== false && !isGone)
/** Each picture of an item, in the order in which its computer finds them there: see `withPictures` in host/pictures.mjs. */
function picturesOf(session, { id, blocks }) {
  const paths = new Map()
  let nth = 0
  for (const block of blocks) {
    if (block.t === 'image') paths.set(block, pathOfSaid(session.id, id, nth))
    nth += block.t === 'image' ? 1 : block.t === 'result' ? (block.text ?? '').split(PICTURE_LEFT_OUT).length - 1 : 0
  }
  return paths
}
const drawn = (paths) => [...paths.values()].map((path) => ({ type: 'image-ref', path }))
const noting = (text, more = {}) => ({ kind: 'status', text, ...more })
const isSpoken = ({ kind, auto, blocks }) => kind === 'user' && !auto && blocks.some(({ t }) => t !== 'result')

/**
 * @typedef {{ id: string, agent: string, owner: string, state: string, lost?: string, doing?: { name: string, about: string, asks?: { text: string, options: string[] }[] } | null, now?: { turns: { from: number, to?: number, how?: string }[], saying: { at: number, text: string } | null } }} Seen a session
 *   as names.mjs has it. `now`: what the chat that its owner has of it says besides, see chat-now.mjs. `lost`: why nothing gets there now, in a sentence
 * @typedef {{ clientMessageId: string, words: string, at: number, after: number, state: 'going' | 'in' | 'waits' | 'failed' | 'unsure', isRepeated?: boolean, isLate?: boolean }} Sent what this person wrote into it from Orca, and behind which item.
 *   `words`: as they stand in the conversation then; to the agent they go as `text`. `isRepeated`: the server had it already when this program heard of it. `isLate`: Orca was told that it is still on its way
 * @param {Seen} session
 * @param {object[]} items what the server has of it, the oldest first, with their `seq` and nothing left out between them
 * @param {{ me: string, team: Set<string>, sent?: Sent[], known?: Map<string, string>, note?: { n: number, text: string, at: number, after: number } | null, now?: number }} here `me`: this person's name in the team; `team`: the names
 *   of everybody in it, as anybody can begin what they write with something in 【】;
 *   `known`: which item is which of those they sent, as far as that was found before. It is added to.
 *   `note`: a line of this program's own for this person, behind the item `after`
 * @returns {{ rows: object[], turn: object | null }} `turn`: the last one, as Orca's `latestTurn`
 */
export function rowsOf(session, items, { me, team, sent = [], known = new Map(), note = null, now = Date.now() }) {
  const rows = []
  const steps = new Map()
  const turns = []
  let turn = null
  const isAtWork = AT_WORK.includes(session.state) && !session.lost
  /** Orca shows how long a turn went on: of one that nobody has answered yet there is nothing to show, unless the agent is at it. */
  const goesOn = (one, at) => {
    one.lastAt = Math.max(one.lastAt, at)
    if (!one.isBegun) rows.push({ revision: 1, ...one.row })
    one.isBegun = true
  }
  /** With the last that came of it, and not with what was said next, which can be days later. Without a time Orca says nothing of how long it was. */
  const ends = ({ body, lastAt }) => Object.assign(body, { state: 'completed', ...(lastAt - body.startedAt >= NO_TIME && { completedAt: lastAt }) })
  const add = (row) => { rows.push({ revision: 1, turnScope: turn ? { kind: 'turn', turnItemId: turn.itemId } : { kind: 'unknown' }, ...row }); return rows.at(-1) }

  for (const item of items) {
    const { seq, id, kind, at, blocks, auto, failed } = item
    const observedAt = Date.parse(at) || now
    let n = 0
    const place = () => ({ sequence: seq * ROOM + Math.min(n++, MINE_AT - 1), observedAt })
    if (isSpoken(item)) {
      if (turn) ends(turn)
      const itemId = nameOf(session.id, id, 'turn')
      turn = { itemId, observedAt, lastAt: observedAt, isBegun: false, body: { kind: 'turn', turnId: itemId, state: 'running', startedAt: observedAt } }
      turns.push(turn)
    } else if (turn) goesOn(turn, observedAt)
    if (kind === 'summary') {
      add({ itemId: nameOf(session.id, id, 'cut'), ...place(), body: noting('Context compacted', { presentation: 'compaction' }) })
      add({ itemId: nameOf(session.id, id, 'summary'), ...place(), body: noting(`之前的对话太长，已压缩成摘要：\n${textIn(blocks)}`) })
      continue
    }
    if (failed) {
      add({ itemId: nameOf(session.id, id, 'failed'), ...place(), body: noting(whyNoAnswer(session, blocks, observedAt, failed, now), { tone: 'error' }) })
      continue
    }
    blocks.forEach((block, nth) => {
      if (block.t === 'result') return answers(steps.get(block.id), block)
      if (block.t === 'use') return void steps.set(block.id, addStep(session, block, nameOf(session.id, id, String(nth)), (row) => add({ ...place(), ...row })))
      const words = block.t === 'text' ? readablePaths(block.text) : PICTURE
      if (kind === 'assistant' && block.t === 'image' && hasPictures(session)) return void add({ itemId: nameOf(session.id, id, String(nth)), ...place(), body: spoken('assistant', [{ type: 'image-ref', path: picturesOf(session, item).get(block) }]) })
      if (kind === 'assistant') return void add({ itemId: nameOf(session.id, id, String(nth)), ...place(), body: spoken('assistant', linkedIn(session.id, words, hasPictures(session))) })
      if (auto) add({ itemId: nameOf(session.id, id, String(nth)), ...place(), body: noting(`自动消息：${beginningOf(words, MAX_AUTO)}`) })
    })
    // All that a person said at once is one bubble, with the places of its pictures.
    if (isSpoken(item)) {
      turn.body.userItemId = add({ ...place(), ...spokenIn(session, item, { me, team, sent, known }) }).itemId
      turn.row = { itemId: turn.itemId, ...place(), turnScope: { kind: 'thread' }, body: turn.body }
    }
  }

  const last = items.at(-1)
  const saying = !session.lost && turn && session.now?.saying && !isWritten(items, session.now.saying) ? session.now.saying : null
  if (saying) goesOn(turn, saying.at)
  if (turn && isAtWork) goesOn(turn, turn.lastAt)
  else if (turn) ends(turn)
  if (session.now) timed(turns, session.now.turns)
  if (saying) add({ itemId: nameOf(session.id, 'now', String(saying.at)), sequence: last.seq * ROOM + MINE_AT - 1, observedAt: saying.at, body: { ...spoken('assistant', linkedIn(session.id, readablePaths(saying.text), hasPictures(session))), state: 'running' } })
  // A step without a result goes on only where the agent does; of one that the owner ended, none will come.
  for (const { body } of steps.values()) if (body.state === 'running' && !isAtWork) Object.assign(body, { state: 'failed', endedAs: 'interrupted' })
  addSent(session, sent, known, add)
  const line = lineUnder(session, note)
  if (line) add({ itemId: nameOf(session.id, line.name, line.of ?? last?.id ?? ''), sequence: (line.after ?? last?.seq ?? 0) * ROOM + MINE_AT + 90, observedAt: line.at ?? (Date.parse(last?.at) || now), turnScope: { kind: 'thread' }, body: noting(line.text, { tone: 'warning' }) })
  rows.sort((one, other) => one.sequence - other.sequence)
  return { rows, turn: turn?.isBegun ? { itemId: turn.itemId, observedAt: turn.observedAt, turn: withoutKind(turn.body) } : null }
}

/** When each of these turns really began and ended, by the chat that its owner has of the session: the one nearest to it in time, each of them once, in their order. */
function timed(turns, known) {
  let end = known.length
  for (const { body, observedAt } of turns.toReversed()) {
    const near = known.slice(0, end).findLastIndex(({ from }) => Math.abs(from - observedAt) <= NEAR)
    if (near < 0) continue
    end = near
    const { from, to, how } = known[near]
    body.startedAt = from
    if (body.state !== 'running' && to) Object.assign(body, { completedAt: to, ...(how && { outcome: how }) })
  }
}

/** Whether the words that were being written stand in the conversation by now. */
function isWritten(items, { text }) {
  const said = beginningIn(text)
  const from = items.findLastIndex(isSpoken)
  return items.slice(from + 1).some(({ kind, blocks }) => kind === 'assistant' && blocks.some((block) => {
    if (block.t !== 'text') return false
    const other = beginningIn(readablePaths(block.text))
    return other.startsWith(said) || (other !== '' && said.startsWith(other))
  }))
}
const beginningIn = (text) => text.replace(BLANKS, ' ').trim().slice(0, BEGINNING)

/**
 * The one line under a conversation. That nothing gets there comes before what its owner is asked, and that before what this
 * program has to say; which then is said with it, as somebody who wrote something meanwhile has to read what became of that.
 */
function lineUnder(session, note) {
  if (session.lost) return { name: 'lost', text: session.lost }
  if (session.state === 'waiting') return { name: 'asks', text: [askedOf(session), note?.text].filter(Boolean).join('\n') }
  return note && { name: 'note', of: String(note.n), after: note.after, at: note.at, text: note.text }
}

/** What somebody said, with their name unless it was this person: Orca has none on a bubble. */
function spokenIn(session, { seq, id, blocks }, { me, team, sent, known }) {
  const { id: sessionId, owner } = session
  const areSeen = hasPictures(session)
  const words = textIn(blocks.filter(({ t }) => t !== 'result' && !(areSeen && t === 'image')))
  const said = (text) => spoken('user', areSeen ? [...blocksOf(sessionId, text), ...drawn(picturesOf(session, { id, blocks }))].filter(({ type, text: one }, _, all) => type !== 'text' || one !== '' || all.length === 1) : text)
  // A command has nobody's name in front, or the agent would not take it for one.
  const ofMine = sent.some((one) => one.isCommand && isSame(one.words, words)) ? { name: me, words } : null
  const signature = signatureOf(words) ?? ofMine
  const signed = team.has(signature?.name) ? signature : null
  if (signed?.name !== me) return { itemId: nameOf(sessionId, id, 'said'), body: said(`${signed?.name ?? owner}：${signed?.words ?? words}`) }
  const mine = sentAs({ seq, id }, signed.words, sent, known)
  return { itemId: mine ? nameOfSent(mine) : nameOf(sessionId, id, 'said'), body: said(signed.words) }
}

const withoutKind = ({ kind: _, ...turn }) => turn
const textIn = (blocks) => blocks.map(({ t, text }) => (t === 'text' ? readablePaths(text) : PICTURE)).join('\n')
const beginningOf = (text, most) => (text.length > most ? `${text.slice(0, most)}…（只显示开头，全部到面板里看）` : text)

// ----- steps -----

function addStep({ agent }, block, itemId, add) {
  const { id, name } = block
  const input = once(given, block, () => readable(block.input ?? {}))
  // Its plan is to be read, not only that there is one.
  if (name === 'ExitPlanMode' && typeof input.plan === 'string') add({ itemId: `${itemId}-plan`, body: noting(input.plan, { presentation: 'plan-document' }) })
  return add({ itemId, body: { kind: 'tool-call', name: String(name), input, callId: id, state: 'running' }, isPatch: agent === 'codex' && name === 'apply_patch' })
}

/** The result of a step is no row of its own: it is what the step's row says from then on. A step that is on an older page than its result has its row there. */
function answers(row, block) {
  if (!row) return
  const { error } = block
  const output = once(came, block, () => bounded(readablePaths(block.text ?? ''), block.more))
  const { isPatch, body } = row
  // Of a file that Codex changed, the change is in the result, where Orca looks for it only in a row of another kind. A file that is new, or gone, has no signs in it that would tell which: that stays as it is.
  if (isPatch && !error && /^@@/m.test(output.head)) row.body = { kind: 'diff', path: String(body.input.path ?? ''), patch: output }
  else Object.assign(body, { state: error ? 'failed' : 'completed', output })
}

/** A frame to an Orca may have 8 MB, and Orca itself puts no more than this into the first page of a chat. */
const MOST_AT_ONCE = 1024 * 1024
const sizes = new WeakMap()
const sizeOf = (row) => once(sizes, row, () => Buffer.byteLength(JSON.stringify(row)))

/**
 * These rows, in the same order, in as many parts as it takes for none to be too much for one frame. One row alone is
 * never too much: what is in it was cut before. @param {object[]} rows @param {number} [most] rows in a part
 */
export function inParts(rows, most = Infinity) {
  const parts = []
  let size = 0
  for (const row of rows) {
    size += sizeOf(row)
    if (parts.length === 0 || size > MOST_AT_ONCE || parts.at(-1).length >= most) {
      parts.push([])
      size = sizeOf(row)
    }
    parts.at(-1).push(row)
  }
  return parts
}

/** So many of the last of these rows as fit into one page, and at least one. */
export const lastPart = (rows, most) => (inParts(rows.toReversed(), most)[0] ?? []).toReversed()

/** @param rows as `rowsOf` gives them @returns them as Orca is given them */
export const plainRows = (rows) => rows.map(({ isPatch: _, ...row }) => row)

// ----- what this person wrote -----

const BLANKS = /\s+/g
/** A password that they wrote is not in what came back. */
function isSame(words, sent) {
  const [came, went] = [words, sent].map((one) => one.replace(BLANKS, ' ').trim())
  if (came === went) return true
  const parts = came.split(/\[REDACTED:[^\]\s]*\]/)
  return parts.length > 1 && went.startsWith(parts[0]) && went.endsWith(parts.at(-1)) && parts.reduce((from, part) => (from < 0 ? from : at(went, part, from)), 0) >= 0
}
const at = (text, part, from) => { const found = text.indexOf(part, from); return found < 0 ? -1 : found + part.length }

/** Which of what they sent this is: each of them once, the first one first. What stood there before it was sent is another one that says the same, like 继续. */
function sentAs({ seq, id }, words, sent, known) {
  if (known.has(id)) return known.get(id)
  const taken = new Set(known.values())
  const all = sent.filter(({ clientMessageId, words: went, after, isRepeated, state }) => state !== 'failed' && !taken.has(clientMessageId) && (seq > after || isRepeated) && isSame(words, went))
  // Of two that say the same, the one that the server put in. The other may wait, or be lost.
  const one = all.find(({ state }) => state === 'in') ?? all[0]
  if (!one) return null
  known.set(id, one.clientMessageId)
  return one.clientMessageId
}

/**
 * Whether Orca is to hear of it. While it is on its way Orca shows it by itself; and one that Orca heard of as on its way it
 * takes for that for ever, unless it hears what became of it: of one that is refused it does not.
 */
export const isToldOf = ({ state, isLate }) => state !== 'going' || Boolean(isLate)

/** What is not in the conversation yet stands where that was when it was written, so that it does not go away on screen and come back. */
function addSent(session, sent, known, add) {
  const taken = new Set(known.values())
  sent.filter((one) => isToldOf(one) && !taken.has(one.clientMessageId)).forEach(({ clientMessageId, words, at: observedAt, after }, nth) => {
    add({ itemId: nameOfSent(clientMessageId), sequence: after * ROOM + MINE_AT + Math.min(nth, 80), observedAt, turnScope: { kind: 'thread' }, body: spoken('user', hasPictures(session) ? blocksOf(session.id, words) : words) })
  })
}

// ----- what its owner is asked -----

/**
 * What the agent waits for, in words: only its owner answers it, on their computer. A card of Orca's for that has something to
 * press; and under one that has not, Orca writes that a newer Orca is needed.
 */
function askedOf({ owner, doing }) {
  const asks = doing?.asks ?? []
  const choices = asks.map(({ text, options }) => [text, ...options.map((one) => `· ${one}`)].join('\n')).join('\n\n')
  const what = readablePaths(choices || [doing?.name, doing?.about].filter(Boolean).join('  '))
  const who = asks.length > 0 ? `AI 在问 ${owner}，只有他能在自己的电脑上回答` : `等 ${owner} 在他的电脑上点同意，别人不能替他点`
  return what ? `${who}：\n${what}` : `${who}。`
}

// ----- why there is no answer -----

const clock = (time) => new Date(time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
function whyNoAnswer({ owner }, blocks, saidAt, failed, now) {
  const said = textIn(blocks)
  const told = wordsFor(noAnswerIn(said, saidAt, failed), { now, clock, owner })
  return told ? `没有得到回答：${told.is}。${told.next}。` : `没有得到回答：${said.split('\n')[0].slice(0, 200)}`
}
