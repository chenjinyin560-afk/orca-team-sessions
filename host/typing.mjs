/**
 * Types a message into Claude Code's input box, in one of Orca's terminals. What is typed goes to whatever is in front
 * there, and a shell would run it: Orca types all the same. So what is there is looked at right before each key.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { parse } from './files.mjs'
import { beginsWith, hasPutAway, inputOnScreen, isPartOf, pasteSignIn, standsBehind, standsInBox } from './message.mjs'
import { ASKED_MEANWHILE, BEING_TYPED, BOX_UNCLEAR, DECISION, DeliveryError, DRAFT_PUT_AWAY, LEFT_IN_SHELL, LOST, NO_ANSWER, NOT_FOUND, NOT_IN_FRONT, NOT_NOW, NOT_SEEN, NOT_SENT_OFF, NOT_TAKEN_OUT, WORDS_THERE } from './not-delivered.mjs'
import { askOrca, bringThrough } from './orca-command.mjs'
import { isCommand } from './said-since.mjs'
import { PUT_AWAY } from './send-key.mjs'

/** Between two looks at the same words: whoever is typing them has typed on by then. */
const MOMENT = 700
/** Until what was typed shows on the screen; a busy computer takes longer. */
const [REDRAW, REDRAW_LIMIT] = [300, 4_000]
/** For so long the owner is waited for, when Claude asks them something under the words that were just pasted. */
const QUESTION_LIMIT = 15_000
/** For so long somebody who is typing in there is waited for: until their box is empty. */
const TYPING_LIMIT = 20_000
/** Where a draft is put away for the words: for so long it has to stand as it is, and a box stay empty in which somebody has just typed. Whoever types on in the very moment in which it is put away has it back later than that. */
const [STANDS, STAYS_EMPTY] = [3_000, 1_000]
/** By then, Claude has put back what it puts back by itself; and so many letters at most have been typed since, which are surely on one row. */
const [BACK_LIMIT, ONE_ROW] = [500, 30]
/** Between two looks at the session's file, and for how long: Claude writes down there what it takes as soon as it does. Its owner, who has typed something behind the words, may send them yet. */
const [AGAIN, SAID_LIMIT, SENT_BY_OWNER_LIMIT] = [200, 5_000, 10_000]
/** For so long after the key it is waited until Claude rests, where the file does not have the words by then: only then it is known that nothing brings them there any more. */
const REST_LIMIT = 15_000
/** What a shell shows of our keys, which it does not know, behind the words: bash has `0;5u5;5u`, and PowerShell `^U` for what takes a line away elsewhere. */
const KEYS_IN_SHELL = /(?:\^U|(?:\^\[\[?)?\d*;5u)+$/
/** Shows in Claude Code's input box and does nothing else, in its vim mode neither, nor in a shell before Enter comes. */
const SIGN = '·'
const BACKSPACE = '\x7f'
/** Takes away what stands before the cursor: in Claude Code's input box on its row on the screen, and with one more, the row above; behind the prompt of a shell, all of it. */
const TAKE_BACK = '\x15'
/** The same for the shells of Windows, which do not know the other. */
const ESCAPE = '\x1b'
/** So often at most it is looked at what is left, where the rows cannot be counted on the screen. */
const MOST_ROWS = 60
/** So a terminal knows words that came all at once from keys, and none of them does anything, in a shell neither. */
const pasted = (words) => `\x1b[200~${words.replaceAll('\x1b', '')}\x1b[201~`

/**
 * Where Claude knows a `sendKey`, whether it rests or is at work, the words and that key go to it in one piece, with what puts away whatever stands
 * in the box: its owner can type at any moment, and nothing of that gets between, nor is it gone. It does nothing to a question, and a shell runs nothing of it:
 * so no key is needed to find out what is there.
 *
 * Elsewhere it is Enter, which sends all that is in the input box, and answers a question on screen. So the words go into an empty box first,
 * and Enter follows alone, once they are seen to stand there and Claude is asked again whether it takes them. Orca would
 * press it together with the words, up to eight seconds later, whatever has come up by then. What its owner types meanwhile can be sent with them.
 * @param {import('./live-session.mjs').Place} place
 * @param {{ isInFront: boolean, sendKey?: string | null, putBack?: string | null, isCovered?: boolean, isSaid?: Listening, patience?: number, isAtRest?: () => Promise<boolean>, requireReady: () => Promise<unknown>, requireWanted: () => Promise<unknown> }} how `requireReady` fails when Claude takes nothing
 *   right now; `sendKey`, `putBack`: see send-key.mjs, null where only Enter will do, or where these keys may do something else; `isCovered`: a question of this Claude's covers its box, with what stands in there; `requireWanted` when the words should not be there any more, as whoever wrote them may not write there now; `isInFront`: when it does not, the system has said that Claude is in front there, not only that it runs;
 *   `isSaid`: see `listenFor` in said-since.mjs; `isAtRest`: whether Claude is done with all that it has; `patience`: how long somebody who types is waited for
 * @typedef {() => Promise<import('./said-since.mjs').Said | null | undefined>} Listening
 * @returns {Promise<{ how: import('./said-since.mjs').Said, isKept: boolean }>} `how` they are in the session; `alone` also where that cannot be known. `isKept`: what the owner was typing is
 *   put away still, and they have to be told
 */
export async function typeInto(place, words, given) {
  const look = lookerAt(place)
  const how = await putIn(place, words, look, given).catch((error) => { throw given.sendKey ? error : inBoxFirst(error) })
  return { how, isKept: Boolean(given.sendKey) && await staysPutAway(place, words, look, given) }
}

/** @returns gives what stands in the box, null when there is none; and the last line on the screen, where a shell would have its prompt */
const lookerAt = (place) => async () => {
  const screen = parse(await askOrca(place, ['terminal', 'read', '--terminal', place.terminal, '--screen', '--json']))?.result?.terminal
  return screen?.source === 'screen' ? { box: inputOnScreen(screen), isPutAway: hasPutAway(screen), prompt: screen.tail.at(-1) } : { box: null }
}

/** Whether Claude's input box is on the screen, and nothing in it can be these words, or a part of them. */
const isWithout = (words, box) => box !== null && !standsInBox(words, box) && !isPartOf(words, box) && pasteSignIn(box) === null
/** The same of a terminal that nothing is typed into right now: false also where that cannot be seen. @param {import('./live-session.mjs').Place} place */
export const isOutOfBox = (place, words) => lookerAt(place)().then(({ box }) => isWithout(words, box), () => false)

/**
 * Claude puts back by itself what was put away for the words. While it is at work, it does so only into an empty box: where its owner has typed on in
 * that very moment, it keeps it, and brings it out with whatever they send next. So it is brought back for them, in front of what they have typed since, where that is only a few letters.
 * @returns {Promise<boolean>} whether it is put away still
 */
async function staysPutAway(place, words, look, { putBack = null, requireReady }) {
  const { box = null, isPutAway } = await lookBack(look)
  if (!isPutAway || !putBack || box === null || /\n|\[(?:Pasted|Image)/.test(box) || box.length > ONE_ROW || standsInBox(words, box)) return isPutAway
  const isPressed = await requireReady().then(() => askOrca(place, ['terminal', 'send', '--terminal', place.terminal, '--text', putBack, '--json'])).then(() => true, () => false)
  return !isPressed || (await lookBack(look)).isPutAway
}

async function lookBack(look) {
  for (const end = Date.now() + BACK_LIMIT; ;) {
    const { isPutAway = false, ...now } = await look().catch(() => ({}))
    if (!isPutAway || Date.now() > end) return { ...now, isPutAway }
    await sleep(AGAIN)
  }
}

/** @returns {Promise<import('./said-since.mjs').Said>} */
async function putIn(place, words, look, { isInFront, sendKey = null, isCovered = false, isSaid = async () => undefined, patience = TYPING_LIMIT, isAtRest = async () => false, requireReady, requireWanted }) {
  const type = async (key) => {
    await requireReady()
    await askOrca(place, ['terminal', 'send', '--terminal', place.terminal, '--text', key, '--json'])
    await sleep(REDRAW)
  }
  const bring = (text) => bringThrough(place, ['terminal', 'send', '--terminal', place.terminal, '--text', text, '--json'])
  await requireReady()
  await (sendKey ? requireStill(look, patience) : requireEmptyBox(look, type, isInFront, patience))
  const isInOnePiece = Boolean(sendKey)
  if (isInOnePiece) await requireWanted() // nothing can be taken back after this
  await requireReady() // as the last thing: meanwhile Claude may ask its owner something, or be left for the shell
  /** From the first key on that sends them, they can be in, or get in yet. `wasHidden`: something else was on the screen after that, which can have taken them. */
  const about = { isPressed: isInOnePiece, wasHidden: false, at: 0 }
  try {
    await bring(isInOnePiece ? `${PUT_AWAY}${pasted(words)}${sendKey}` : pasted(words))
    about.at = Date.now() // it can have been a while on its way
    const how = isInOnePiece ? await lookAfter(words, { look, isSaid, about, requireReady }) : null
    if (how?.said) return how.said
    if (!how?.isOut) {
      const said = await sendOff(place, words, { look, sendKey, isCovered, isSaid, about, requireReady, requireWanted })
      if (said) return said
    }
  } catch (error) {
    if (error.code !== 'unsure') throw error
    // By the screen, nobody knows. Its owner can have sent the words themselves, with what they were typing; or Orca, which did not say that it was done, does yet what it was asked.
    const how = await listened(isSaid, isInOnePiece && error.message !== NO_ANSWER ? AGAIN : SENT_BY_OWNER_LIMIT)
    if (how) return how
    throw error
  }
  return whetherIn(words, { look, isSaid, about, isAtRest })
}

/** For whoever looks for them later: words that stood in the box before they were sent can have others of its owner's before or behind them. */
const inBoxFirst = (error) => Object.assign(error, { byEnter: true })

/**
 * The words went to Claude with a key that sends them, and are not in its box any more. They need not be in the session: a question that came up right then takes neither, and its owner
 * can be through with it before anybody looks. So only the session's file says that they are in. Where that never says anything, as of a command, the screen has to do.
 * @returns {Promise<import('./said-since.mjs').Said>}
 * @throws `lost` where Claude rests and has them nowhere; `unsure` where it is still at work, or asks its owner something
 */
async function whetherIn(words, { look, isSaid, about, isAtRest }) {
  for (;;) {
    const how = await isSaid()
    if (how) return how
    if (how === undefined && about.wasHidden) throw new DeliveryError('unsure', NOT_FOUND)
    if (how === undefined) return 'alone'
    const took = Date.now() - about.at
    if (took >= SAID_LIMIT && await isAtRest() && isWithout(words, (await look().catch(() => ({}))).box ?? null)) {
      const late = await isSaid() // it can have taken them right before it was seen to rest
      if (late) return late
      throw new DeliveryError('lost', LOST)
    }
    if (took >= REST_LIMIT) throw new DeliveryError('unsure', NOT_FOUND)
    await sleep(took < SAID_LIMIT ? AGAIN : MOMENT)
  }
}

/**
 * The words went to Claude in one piece with the key.
 * @returns {Promise<{ said?: import('./said-since.mjs').Said, isOut?: true } | null>} `isOut`: they are not in the box any more, and the file has not said that they are in. null when they stand
 *   in the box still, something else is on the screen, or Claude was left: its box can be there all the same
 */
async function lookAfter(words, { look, isSaid, about, requireReady }) {
  const see = async () => {
    const now = await look().catch(() => ({ box: null, isUnseen: true }))
    const isHidden = now.box === null && !now.isUnseen
    about.wasHidden ||= isHidden && !isCommand(words) // that can have a page of its own, as /model
    const isOurs = standsInBox(words, now.box)
    return { isOurs, isGone: (now.box !== null || (isHidden && isCommand(words))) && !isOurs && (pasteSignIn(now.box) === null || isCommand(words)) }
  }
  const how = await untilSaid(isSaid, MOMENT)
  if (how) return { said: how }
  if ((await see()).isOurs) return null
  // The sign of a long paste can be what its owner had put away, and is there again: nothing is pressed for that before the file had its time.
  const later = await listened(isSaid, SAID_LIMIT)
  if (later) return { said: later }
  return !wasLeft(await requireReady().then(() => null, (error) => error)) && (await see()).isGone ? { isOut: true } : null
}

/** Whether Claude is not there any more, by what `requireReady` failed with: else it is at work, or asks its owner something, as it does once it has the words. */
const wasLeft = (error) => error?.code === 'busy' && error.toOwner !== DECISION.toOwner

/** The same where the screen has told what it can: nothing is waited for where there is no file to look in. */
const listened = async (isSaid, limit) => (await isSaid() === undefined ? undefined : untilSaid(isSaid, limit))

/** @param {Listening} isSaid */
async function untilSaid(isSaid, limit) {
  for (const end = Date.now() + limit; ;) {
    const how = await isSaid()
    if (how || Date.now() > end) return how
    await sleep(AGAIN)
  }
}

/**
 * Presses the key that sends them once the words stand in the box, and sees that they leave it. What cannot be sent is taken back.
 * @returns {Promise<import('./said-since.mjs').Said | null | undefined>} how they are in, where that came out meanwhile
 */
async function sendOff(place, words, { look: lookOnce, sendKey, isCovered, isSaid, about, requireReady, requireWanted }) {
  /** From here on the words can stand there. That Orca does not answer, as on a computer that is busy, says nothing of that: it is only no look. */
  const look = () => lookOnce().catch(() => ({ box: null, isUnseen: true }))
  /**
   * What stands there in the place of long words. The box was empty before, so what is there right after the paste is ours;
   * with another number it is not, as its owner has put something else there since. That is neither sent nor taken out.
   */
  let sign = null
  const isThere = ({ box }) => standsInBox(words, box) || (sign !== null && pasteSignIn(box) === sign)
  const isInShell = ({ prompt = '' }) => standsBehind(words, prompt.replace(KEYS_IN_SHELL, ''))
  /** @param why what is so when Orca does not take it: never that the words are not there */
  const press = (why, ...what) => bringThrough(place, ['terminal', 'send', '--terminal', place.terminal, ...what, '--json']).catch(({ code, detail }) => {
    throw new DeliveryError('unsure', code === 'unsure' ? NO_ANSWER : why, detail)
  })
  /**
   * Row by row, as many at once as are on the screen, and as long as what is there is ours and nothing else. Not from under a
   * question, which gets no key from here. @returns whether nothing of the words is left
   */
  const takeBack = async () => {
    let now = await look()
    for (let rounds = 0; rounds < MOST_ROWS && (isThere(now) || isPartOf(words, now.box)); rounds++) {
      const before = now.box
      await press(NOT_TAKEN_OUT, '--text', TAKE_BACK.repeat(before.split('\n').length))
      now = await lookUntil(look, (it) => !it.isUnseen && it.box !== before)
      if (now.box === before) return false
    }
    return now.box !== null && !isThere(now) && !beginsWith(words, now.box)
  }
  /** Claude was left, and they stand behind a prompt, where Enter would run them. Without it, nothing has run there. */
  const takeFromShell = async () => {
    for (const key of [TAKE_BACK, ESCAPE]) {
      await press(LEFT_IN_SHELL, '--text', key)
      const now = await lookUntil(look, (it) => !it.isUnseen && !isInShell(it))
      if (!now.isUnseen && !isInShell(now)) return
    }
    throw new DeliveryError('unsure', LEFT_IN_SHELL)
  }
  const { box } = await lookUntil(look, (it) => isThere(it) || isInShell(it) || pasteSignIn(it.box) !== null)
  // After a key that sends them, its owner can have pasted something of their own by now: that is neither sent nor taken out, and nobody says that ours are in.
  if (about.isPressed && pasteSignIn(box) !== null) throw new DeliveryError('unsure', NOT_FOUND)
  sign = pasteSignIn(box)
  /**
   * Asked right before each Enter, which would answer a question of Claude's: whether it says that it takes words, whether they are
   * still to go in, and as the very last thing, whether they stand in its box on the screen. While it asks something, whatever it may do without
   * asking, there is no box, and it gets no key. That can be over in a moment, so it is waited for.
   * @returns whether they are; if not, a key that sends them was pressed before
   */
  const requireReadyToSend = async () => {
    for (const end = Date.now() + QUESTION_LIMIT; ;) {
      const notReady = await requireReady().then(() => null, (error) => error)
      const why = notReady ?? await requireWanted().then(() => null, (error) => error)
      const unsure = notReady ? ASKED_MEANWHILE : why ? NOT_TAKEN_OUT : NOT_SEEN
      const now = await look()
      if (isThere(now)) {
        if (!why) return true
        throw await takeBack() ? why : new DeliveryError('unsure', unsure, why.message)
      }
      if (isInShell(now)) {
        await takeFromShell()
        throw new DeliveryError('busy', NOT_IN_FRONT)
      }
      if (now.box !== null && about.isPressed && !wasLeft(notReady)) return false
      if (now.box !== null) throw new DeliveryError('unsure', about.isPressed ? NOT_FOUND : NOT_SEEN)
      about.wasHidden ||= !now.isUnseen
      if (Date.now() > end) throw new DeliveryError('unsure', about.isPressed ? NOT_FOUND : unsure, why?.message)
      await sleep(MOMENT)
    }
  }
  // Right after a paste, Claude Code can take Enter for a part of it: then the words stay there.
  for (let tries = 0; tries < 2; tries++) {
    const isInBox = await requireReadyToSend()
    // Whatever stands there by now, a long paste of its owner's too, is not to be sent when the words are in.
    const how = about.isPressed ? await isSaid() : null
    if (how || !isInBox) return how
    Object.assign(about, { isPressed: true, wasHidden: false }) // whatever was there before has not taken them: they stood in the box
    await press(NOT_SENT_OFF, ...(sendKey ? ['--text', sendKey] : ['--enter']))
    about.at = Date.now()
    /** A question that came up under the key: the words can stand under it still, and are looked for once it is over. */
    const isHidden = ({ box }) => isCovered && box === null
    const now = await lookUntil(look, (it) => !it.isUnseen && !isThere(it) && !isHidden(it))
    if (now.isUnseen) throw new DeliveryError('unsure', NO_ANSWER)
    if (!isThere(now) && !isHidden(now)) return
  }
  throw new DeliveryError('unsure', NOT_SENT_OFF)
}

async function lookUntil(look, isSo) {
  for (const end = Date.now() + REDRAW_LIMIT; ;) {
    const it = await look()
    if (isSo(it) || Date.now() > end) return it
  }
}

/**
 * Fails unless Claude is there with nothing in its box. Its owner must not notice, so nothing is typed as long as looking
 * is enough. Words that change between two looks are being typed: whoever does that is waited for, until the box is empty. Words that stay can be a grey suggestion of Claude's,
 * which Orca gives as if it had been typed, and which makes room for the first key. And where the system does not say what
 * is in front, an empty box proves nothing: Claude leaves it on the screen when it crashes, with a shell under it. Only a
 * key tells, and only when it turns up in the box.
 */
async function requireEmptyBox(look, type, isInFront, patience) {
  const busy = (why) => new DeliveryError('busy', why)
  let before = await look()
  if (before.box) {
    await sleep(MOMENT)
    const now = await look()
    before = now.box === before.box ? before : await untilTyped(look, now, patience)
  }
  if (before.box === null) throw busy(NOT_NOW)
  if (before.box === '' && isInFront) return
  await type(SIGN)
  const [isInBox, isInShell] = [({ box }) => isLastKey(box, before.box), ({ prompt }) => isLastKey(prompt, before.prompt)]
  let now = await lookUntil(look, (it) => isInBox(it) || isInShell(it))
  if (!isInBox(now) && !isInShell(now)) throw busy(BOX_UNCLEAR) // taking it back could take a letter of its owner's
  await type(BACKSPACE)
  if (!isInBox(now)) throw busy(NOT_IN_FRONT)
  if (now.box !== SIGN) throw busy(WORDS_THERE)
  // Backspace need not have deleted it, and its owner may have typed on. A suggestion is there again once nothing else is.
  now = await lookUntil(look, ({ box }) => box !== SIGN)
  if (now.box !== '' && now.box !== before.box) throw busy(BOX_UNCLEAR)
}

/**
 * The same where all of it goes in one piece. Whatever stands there is put away with it and comes back, whether that is half of what its owner wants to say or a grey
 * suggestion; so no key is tried, which would stand between the letters of somebody who types right then, or take one of them. They are only waited for until they have paused for a while.
 * What cannot be put away without a doubt is not touched: there is a draft already that was, or a long paste stands there, whose sign could be taken for that of ours.
 */
async function requireStill(look, patience) {
  const busy = (why) => new DeliveryError('busy', why)
  const began = Date.now()
  let now = await look()
  for (let [since, isTyping] = [Date.now(), false]; now.box !== null;) {
    const stands = Date.now() - since
    if (now.box === '' ? !isTyping || stands >= STAYS_EMPTY : stands >= STANDS) break
    if (Date.now() - began > patience) throw busy(BEING_TYPED)
    await sleep(MOMENT)
    const next = await look()
    if (next.box !== now.box) [since, isTyping] = [Date.now(), true]
    now = next
  }
  if (now.box === null) throw busy(NOT_NOW)
  if (now.isPutAway) throw busy(DRAFT_PUT_AWAY)
  if (pasteSignIn(now.box) !== null) throw busy(WORDS_THERE)
}

/** Somebody is typing: they send that, or take it back, and it gets no key meanwhile. @returns what is on the screen then */
async function untilTyped(look, seen, patience) {
  for (const end = Date.now() + patience; seen.box; seen = await look()) {
    if (Date.now() > end) throw new DeliveryError('busy', BEING_TYPED)
    await sleep(MOMENT)
  }
  return seen
}

/** Whether the sign shows, and nothing was typed after it: behind it stands nothing, or with the cursor among words what stood there before. */
function isLastKey(now, before) {
  const at = now?.lastIndexOf(SIGN) ?? -1
  const behind = now?.slice(at + 1)
  return at !== -1 && now !== before && (behind === '' || now.slice(0, at) + behind === before)
}
