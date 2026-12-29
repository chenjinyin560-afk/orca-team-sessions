/**
 * Finds the answer to a question that was put into a session, in what the session's computer brings of it. The question stands
 * there as it was put in, with the name of whoever asked in front; what the agent says after it is the answer. Nothing is
 * asked of the agent for that, and what its owner speaks about with it otherwise is never taken for one.
 *
 * Of a session that this server does not have, its computer is asked for what was said there since (`into-here.mjs`), and
 * nothing of that is kept here but the answer.
 */
import { signed } from '../../../host/message.mjs'
import { isInterruption } from '../../../host/gist.mjs'
import { noAnswerIn, reasonIn, wordsFor } from '../../../host/no-answer.mjs'
import { now } from '../../clock.mjs'
import { isHere } from './answerers.mjs'
import { stepsOf } from './steps.mjs'
import { clockWords, SAYS } from './words.mjs'

/** So much of a question has to be the same as what stands in the session. */
const SAME = 24
/**
 * What an agent says and that it rests come one by one, in either order: that it rests counts once nothing has come for the
 * first of these, or the first words on its way would be taken for its answer. After the last, one that has not said
 * anything will not. After the one between them, whoever asked is told that nothing comes from one that is at work: in a
 * terminal, Claude Code writes nothing down of it for three minutes that it does not get through to its model.
 */
const [SETTLED, SILENT, REST] = [4_000, 30_000, 45_000]
/** Instead of the first of them, for an answer of an agent that was seen at work on these questions: that it rests is news then, and not what was so before it began. */
const SETTLED_SOON = 1_000
/** An answer that comes later than this is none any more. */
const LASTS = 24 * 3_600_000
/** One of which nobody knows whether it got there is looked for so long. */
const UNSURE_LASTS = 10 * 60_000
const MOST_ITEMS = 3_000
/** Their Orca tells what becomes of a message that waits there for a little longer than this each time that it is asked. */
const ASK_AGAIN = 35_000
/** By then the news of the next try is here, if there was one. */
const LATE = 15_000
/**
 * That the agent of a session gets no answer from its model and tries again by itself, and why, as its page says it: known of what is open
 * in a chat of Orca's (`host/retrying.mjs`). @returns {string} '' where nobody says so, or where that was a while ago
 */
function triesOf({ preview }) {
  if (!preview?.failed || !preview.retry || now() > preview.retry.until + LATE) return ''
  return SAYS.trying(wordsFor(noAnswerIn(preview.text, now()), { now: now(), clock: clockWords })?.is ?? '', preview.retry.nth)
}

/** Why there is no answer, where only Orca knows it, as when the agent did not even start: nothing in the conversation says it then, and whatever is said there takes the place of it. @returns {ReturnType<typeof reasonIn>} */
function failureOf({ preview }) {
  if (!preview?.failed || preview.retry) return null
  return { is: wordsFor(noAnswerIn(preview.text, now()), { now: now(), clock: clockWords })?.is ?? null, its: preview.text }
}

const tight = (text) => text.replace(/\s+/g, '')
/**
 * Whether these are the words that were put in. A terminal has them on one line, and on the way passwords and folders were
 * taken out of them, so not every letter can be compared.
 */
function isSame(said, brought) {
  const [there, here] = [tight(said), tight(brought)]
  if (there === here) return true
  const name = /^【[^】]*】/.exec(here)?.[0] ?? '' // the owner's own words have none
  const least = name !== '' && /[\\/~]/.test(here.slice(0, name.length + SAME)) ? name.length : name.length + SAME
  return there.slice(0, least) === here.slice(0, least)
}

const textIn = ({ blocks }) => blocks.filter(({ t }) => t === 'text').map(({ text }) => text).join('\n').trim()
/** Somebody said this. What tools gave stands there as if a person had, and what a program says is marked. */
const isSpoken = ({ kind, auto, blocks }) => kind === 'user' && !auto && blocks.some(({ t }) => t !== 'result')

/**
 * What became of questions so far, in the items that came since the first of them was put in.
 *
 * What is said while the agent is at work reaches it in the middle: then one answer is for all of them. An agent that has
 * said something and does nothing after it has answered; what is said next begins something new.
 * @param {object[]} items oldest first
 * @param {{ id: string, brought: string, afterSeq: number }[]} asks in the order in which they were put in
 * @returns {{ ids: string[], uses: object[], text: string, isAnswer: boolean, failed: object | null, isCut: boolean, hasOthers: boolean, isOver: boolean }[]}
 *   `isAnswer`: the last thing in it is something that the agent said. `failed`: the item that says why there is no answer, if that is the last thing. `isCut`: somebody stopped the agent.
 *   `hasOthers`: the owner said something in the middle. `isOver`: something else began after it
 */
export function turnsIn(items, asks) {
  const turns = []
  const left = [...asks]
  let turn = null
  const close = (part = {}) => {
    if (turn) turns.push({ ...turn, ...part, text: turn.texts.join('\n\n') })
    turn = null
  }
  for (const item of items) {
    if (isSpoken(item)) {
      const said = textIn(item)
      if (isInterruption(said)) {
        close({ isCut: true, isOver: true })
        continue
      }
      const at = left.findIndex(({ brought, afterSeq }) => item.seq > afterSeq && isSame(said, brought))
      const [ask] = at < 0 ? [] : left.splice(at, 1)
      if (turn?.isAnswer || turn?.failed) close({ isOver: true })
      if (turn && ask) turn.ids.push(ask.id)
      else if (turn) turn.hasOthers = true
      else if (ask) turn = { ids: [ask.id], uses: [], texts: [], isAnswer: false, failed: null, isCut: false, hasOthers: false, isOver: false }
      continue
    }
    if (!turn || item.kind !== 'assistant') continue
    turn.failed = item.failed ? item : null
    if (item.failed) continue
    for (const block of item.blocks) {
      if (block.t === 'text' && block.text.trim()) {
        turn.texts.push(block.text.trim())
        turn.isAnswer = true
      } else if (block.t === 'use') {
        turn.uses.push({ name: block.name, input: block.input })
        turn.texts = [] // what it said on the way is not the answer
        turn.isAnswer = false
      }
    }
  }
  close()
  return turns
}

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, intoHere: ReturnType<typeof import('./into-here.mjs').createIntoHere>,
 *   onProgress: (ask: object, at: { text: string, use: object | null, steps: object | null, isWaiting: boolean, tries: string }) => void,
 *   onAnswer: (asks: object[], answer: { text: string, steps: object }) => void,
 *   onNone: (asks: object[], why: 'cut' | 'failed' | 'elsewhere' | 'gone' | 'late' | 'withdrawn', reason?: ReturnType<typeof reasonIn>) => void,
 *   fateOf: (userId: string, id: string) => { fate: string } | null, followQueue: (session: object) => unknown }} server the last two are given to every block of the server
 */
export function createTurns({ store, records, answerers, intoHere, onProgress, onAnswer, onNone, fateOf, followQueue }) {
  /** Session -> what it was at when it was looked at last, since when, and for how long by then: 0, or one of the three times above. `asked`: the questions in it, and `hasWorked`: whether its agent was at work since these. */
  const seen = new Map()
  /** Session -> when its owner's Orca was asked last what becomes of a question that waits there. */
  const followed = new Map()
  return { look }

  /** Looks at every session that a question is in: often, so only where something is new. */
  function look() {
    const all = records.asksThat('going', 'unsure').filter(({ way }) => way === 'session')
    // First of all, as nothing is seen of a session whose computer went away and stays away.
    const late = all.filter(({ how, at }) => how === 'going' && now() - at > LASTS)
    if (late.length > 0) onNone(late, 'late')
    const open = all.filter((ask) => !late.includes(ask))
    for (const [sessionId, asks] of Map.groupBy(open, (ask) => ask.sessionId)) lookAt(sessionId, asks)
    intoHere.forget(new Set(open.map(({ sessionId }) => sessionId)))
    for (const known of [seen, followed]) for (const sessionId of known.keys()) if (!open.some((ask) => ask.sessionId === sessionId)) known.delete(sessionId)
  }

  function lookAt(sessionId, all) {
    if (isHere(sessionId)) {
      const answerer = answerers.find(sessionId)
      if (!answerer) return onNone(all, 'gone')
      // One that waits in Orca since the session was shared can be taken out as it is not any more.
      const asks = all.filter((ask) => !ask.queuedAs || !isWithdrawn(ask))
      if (asks.length === 0) return undefined
      const found = intoHere.lookAt(answerer, Math.min(...asks.map(({ afterSeq }) => afterSeq ?? 0)))
      return found ? lookIn(sessionId, asks, { ...found, lastSeq: found.items.at(-1)?.seq ?? 0, itemsAfter: (seq) => found.items.filter((item) => item.seq > seq) }) : undefined
    }
    const session = store.getSession(sessionId)
    if (!session) return onNone(all, 'gone')
    const itemsAfter = (seq) => records.itemsAfter(sessionId, seq, MOST_ITEMS)
    return lookIn(sessionId, all.filter((ask) => !ask.queuedAs || !isWithdrawn(ask, session)), { state: session.state, isAway: Boolean(session.lastState), preview: session.preview, lastSeq: records.lastSeq(sessionId), itemsAfter })
  }

  /** @param {{ state: string, isAway: boolean, preview?: object | null, lastSeq: number, itemsAfter: (seq: number) => object[] }} session */
  function lookIn(sessionId, asks, { state, isAway, preview, lastSeq, itemsAfter }) {
    const waiting = asks.filter((ask) => ask.how === 'going' || now() - ask.at < UNSURE_LASTS)
    if (waiting.length === 0) return
    const [tries, failure] = [triesOf({ preview }), failureOf({ preview })]
    const asked = waiting.map(({ id }) => id).join()
    const mark = `${lastSeq} ${state} ${tries} ${failure?.its ?? ''} ${asked}`
    const before = seen.get(sessionId)
    const hasWorked = state === 'working' || (before?.asked === asked && before.hasWorked)
    const since = before?.mark === mark ? before.since : now()
    const settled = hasWorked ? SETTLED_SOON : SETTLED
    const quiet = [REST, SILENT, SETTLED, settled, 0].find((time) => now() - since >= time)
    if (before?.mark === mark && before.quiet === quiet) return
    seen.set(sessionId, { mark, since, quiet, asked, hasWorked })
    const items = itemsAfter(Math.min(...waiting.map(({ afterSeq }) => afterSeq ?? 0)))
    // Nobody knows what goes on where its computer is away: it can still come back with the answer.
    const rests = quiet >= settled && !isAway && ['idle', 'closed'].includes(state)
    for (const turn of turnsIn(items, waiting)) settle(turn, waiting, { rests, isStill: quiet >= SETTLED, isLong: quiet >= REST, isWaiting: state === 'waiting', isSilent: quiet >= SILENT && !isAway && state === 'working', tries, failure })
  }

  /** One that waits in Orca can be taken out there: by its owner, or as whoever asked may not write there any more. @param {object} [session] none where it is not on this server any more: then what is taken out for that is told by itself */
  function isWithdrawn(ask, session) {
    if (session && now() - (followed.get(session.id) ?? 0) > ASK_AGAIN) {
      followed.set(session.id, now())
      void followQueue(session)
    }
    // What somebody outside the team says counts as the owner's there.
    const { fate } = fateOf(ask.userId ?? '', ask.queuedAs) ?? fateOf(`feishu ${ask.openId}`, ask.queuedAs) ?? fateOf(ask.ownerId, ask.queuedAs) ?? {}
    if (!fate) return false
    if (fate === 'withdrawn') onNone([ask], 'withdrawn')
    else records.changeAsk(ask.id, { queuedAs: null })
    return fate === 'withdrawn'
  }

  function settle(turn, waiting, { rests, isStill, isLong, isWaiting, isSilent, tries, failure }) {
    const asks = turn.ids.map((id) => waiting.find((ask) => ask.id === id))
    for (const ask of asks) if (ask.how === 'unsure') records.changeAsk(ask.id, { how: 'going', why: '' }) // it is there after all
    const steps = stepsOf(turn.uses)
    if (turn.isCut) return onNone(asks, 'cut')
    // Its program can go on saying that it is at work.
    if (turn.failed && (turn.isOver || isStill)) return onNone(asks, 'failed', reasonIn(turn.failed, { now: now(), clock: clockWords }))
    if (turn.isAnswer && (turn.isOver || rests)) return turn.hasOthers && asks.some(isInGroup) ? onNone(asks, 'elsewhere') : onAnswer(asks, { text: turn.text, steps })
    if (failure && isStill && !turn.isAnswer) return onNone(asks, 'failed', failure)
    if (rests && isLong) return onNone(asks, 'cut')
    const isNothing = isSilent && !turn.isAnswer && turn.uses.length === 0
    for (const ask of asks) {
      const isMixed = turn.hasOthers && isInGroup(ask)
      onProgress(ask, { text: turn.isAnswer && !isMixed ? turn.text : '', use: turn.isAnswer ? null : turn.uses.at(-1) ?? null, steps: isMixed ? null : steps, isWaiting, tries: tries || (isNothing ? SAYS.silent(ask.toName) : '') })
    }
  }

  /** What the owner said to their agent in between is not for a group to read the answer to. */
  function isInGroup({ placeId }) {
    return records.place(placeId)?.kind === 'group'
  }
}

/** A question as it stands in the session. */
export const broughtAs = (name, words) => signed(name, words)
