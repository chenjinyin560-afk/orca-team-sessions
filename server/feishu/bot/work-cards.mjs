/** What stands where the answer will be, as long as somebody's agent is at work on it: a card that says what it is at, or whose text grows. */
import { now } from '../../clock.mjs'
import { unwaited } from '../../unasked.mjs'
import { answerCard, cardNamed, GROWS } from './cards.mjs'
import { NotAnyMore } from './outbox.mjs'
import { nowAt, wantedAt } from './steps.mjs'
import { SAYS } from './words.mjs'

/** How often such a card is changed: what came meanwhile is put together, as each time counts for the whole company (see bots.mjs). Feishu lets a text that grew appear as if it were typed. */
const EVERY = 5_000
/** After so long, something is to be seen of every question, also where only the answer is to stand. */
const SLOW = 20_000
/** Each change of a growing card needs a larger number than the one before, also after the server was started anew: so it is the time, in tenths of a second since then. */
const COUNTED_FROM = Date.UTC(2026, 0, 1)
let lastNumber = 0
/** Larger each time, whatever the clock does. */
export function numberNow() {
  lastNumber = Math.max(lastNumber + 1, Math.floor((Date.now() - COUNTED_FROM) / 100))
  return lastNumber
}

/** A card that does not grow. Where only the answer is to stand, this is a line without a heading until then, and nothing of the steps. */
const whole = (place) => ({ ...place, style: place.style === 'plain' ? 'plain' : 'steps' })

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, standing: ReturnType<typeof import('./standing.mjs').createStanding>,
 *   clientOf: (botId: string) => any, log: (line: string) => void, headOf: (ask: object, place: object) => string, whereTo: (ask: object, place: object) => object, keepTopic: (place: object, ask: object, sent: import('../api.mjs').Sent) => void }} server
 *   the last three are of answers.mjs
 */
export function createWorkCards({ records, outbox, standing, clientOf, log, headOf, whereTo, keepTopic }) {
  /** Question -> when its card was changed last, what it says, and what it is to say next. */
  const shown = new Map()
  /** Question -> its first card on the way: an answer that is faster waits for it, or there would be two. */
  const beginning = new Map()
  /** The bots that may not make cards that grow. */
  const cannotStream = new Set()
  /** The questions of which it was said that they take long: once, whether that got there or not. */
  const toldSlow = new Set()
  /** Question -> that a copy tries once more to reach its model: the words, and until when that holds. */
  const tried = new Map()
  return { begin, progress, trying, first, isOver, lookForSlow }

  /** @returns {Promise<void> | undefined} once it is there; undefined where none is on its way */
  function first(id) {
    return beginning.get(id)
  }

  function isOver(id) {
    clearTimeout(shown.get(id)?.timer)
    shown.delete(id)
    toldSlow.delete(id)
    tried.delete(id)
  }

  function workCard(ask, place, words, steps = null, grows = false) {
    return answerCard(place, { head: headOf(ask, place), text: words, steps, ask, foot: null, isAtWork: true, grows })
  }

  /** The question is where it is answered. @param {string} [words] what the agent is at first */
  function begin(ask, place, words = nowAt(null)) {
    if (place.style !== 'plain' && !hasOne(ask.id)) show(ask, place, words)
  }

  function hasOne(id) {
    return beginning.has(id) || Boolean(records.ask(id)?.replyId)
  }

  function show(ask, place, words) {
    beginning.set(ask.id, unwaited(log, () => makeFirst(ask, place, words)).finally(() => {
      beginning.delete(ask.id)
      const newer = tried.get(ask.id)?.words
      if (newer && newer !== words) sayOf(ask.id, newer) // it tried once more while this was on its way
    }))
  }

  /** From time to time: whoever has seen nothing for a while is to know that it is worked on. The answer takes the place of that. @param {(ask: object) => string} wordsFor what it is at */
  function lookForSlow(wordsFor) {
    for (const [id, { until }] of tried) {
      if (now() < until) continue
      tried.delete(id) // it got through, and thinks
      const ask = records.ask(id)
      if (ask) sayOf(id, wordsFor(ask))
    }
    for (const ask of records.asksThat('sending', 'going')) {
      if (now() - ask.at < SLOW || hasOne(ask.id) || toldSlow.has(ask.id)) continue
      const place = records.place(ask.placeId)
      if (!place) continue
      toldSlow.add(ask.id)
      show(ask, place, wordsFor(ask))
    }
  }

  async function makeFirst(ask, place, words) {
    const still = standing.still(ask, { as: ask.how })
    const cardId = place.style === 'stream' && !cannotStream.has(ask.botId) ? await growing(ask, place, words, still) : null
    const message = cardId ? cardNamed(cardId) : workCard(ask, whole(place), words)
    const sent = await outbox.quietly(() => outbox.say(whereTo(ask, place), message, { once: `${ask.id} card ${cardId ?? ''}`, still, askId: ask.id, sessionId: ask.sessionId }))
    if (!sent) return
    keepTopic(place, ask, sent)
    records.changeAsk(ask.id, { replyId: sent.messageId, ...(cardId && { cardId }) })
  }

  /** Without the right to it, such an answer comes as one of the kind `steps`. */
  async function growing(ask, place, words, still) {
    try {
      return await clientOf(ask.botId)?.makeCard(workCard(ask, place, words, null, true).content, still)
    } catch (error) {
      if (error instanceof NotAnyMore) return null
      if (error.kind === 'scope') cannotStream.add(ask.botId)
      log(`没能建流式卡片，改用“带步骤”：${error.message}`)
      return null
    }
  }

  /** A copy gets no answer from its model. @param {{ words: string, until: number }} one that it tries again by itself, and why; after `until` nobody knows whether it still does */
  function trying({ id }, one) {
    tried.set(id, one)
    if (!beginning.has(id)) sayOf(id, one.words)
  }

  function sayOf(id, words) {
    const ask = records.ask(id)
    if (ask?.how === 'going') progress(ask, { text: '', use: null, steps: null, isWaiting: false, tries: words })
  }

  /** @param {{ text: string, use: object | null, steps: { count: number, lines: string[] } | null, isWaiting: boolean, tries?: string }} at `tries`: that it tries again to reach its model, or that nothing at all comes of it */
  function progress(ask, { text, use, steps, isWaiting, tries = '' }) {
    const place = records.place(ask.placeId)
    if (!place) return
    // What was said until then stands over it: it can be minutes, and whoever asked has something to read.
    const stopped = isWaiting && [text, SAYS.waitsForOwner(ask.toName, wantedAt(use))].filter(Boolean).join('\n\n')
    // Where nothing stands yet, as the answer comes in one piece, that it has stopped is worth a word, and that it does not get through: either can last for minutes.
    if (!ask.replyId) return void ((stopped || tries) && !hasOne(ask.id) && show(ask, place, stopped || tries))
    const words = stopped || tries || (ask.cardId && text) || nowAt(use)
    const known = shown.get(ask.id) ?? { at: 0, words: '', timer: null }
    clearTimeout(known.timer)
    if (known.words === words) return void shown.set(ask.id, { ...known, timer: null }) // it stands there; what was to come in its place is over by now
    const draw = async () => {
      shown.set(ask.id, { at: Date.now(), words, timer: null })
      const still = standing.still(ask, { as: 'going' })
      await outbox.quietly(() => (ask.cardId
        ? clientOf(ask.botId)?.putText(ask.cardId, GROWS, words, numberNow(), still)
        : outbox.change(ask.botId, ask.chatId, ask.replyId, workCard(ask, whole(place), words, steps), still)))
    }
    const wait = known.at + EVERY - Date.now()
    if (wait <= 0) void draw()
    else shown.set(ask.id, { ...known, timer: setTimeout(() => void draw(), wait).unref() })
  }
}
