/**
 * Types a message into Claude Code's input box, in one of Orca's terminals. What is typed goes to whatever is in front
 * there, and a shell would run it: Orca types all the same. So what is there is looked at right before each key.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { parse } from './files.mjs'
import { beginsWith, inputOnScreen, isPartOf, pasteSignIn, standsBehind, standsInBox } from './message.mjs'
import { ASKED_MEANWHILE, BEING_TYPED, BOX_UNCLEAR, DeliveryError, LEFT_IN_SHELL, NO_ANSWER, NOT_IN_FRONT, NOT_NOW, NOT_SEEN, NOT_SENT_OFF, NOT_TAKEN_OUT, WORDS_THERE } from './not-delivered.mjs'
import { askOrca, bringThrough } from './orca-command.mjs'

/** Between two looks at the same words: whoever is typing them has typed on by then. */
const MOMENT = 700
/** Until what was typed shows on the screen; a busy computer takes longer. */
const [REDRAW, REDRAW_LIMIT] = [300, 4_000]
/** For so long the owner is waited for, when Claude asks them something under the words that were just pasted. */
const QUESTION_LIMIT = 15_000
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
 * Enter sends all that is in the input box, and it answers a question on screen. So the words go into an empty box first,
 * and Enter follows alone, once they are seen to stand there and Claude is asked again whether it takes them. Orca would
 * press it together with the words, up to eight seconds later, whatever has come up by then.
 * @param {import('./live-session.mjs').Place} place
 * @param {{ isInFront: boolean, requireReady: () => Promise<void>, requireWanted: () => Promise<unknown> }} how `requireReady` fails when Claude takes nothing
 *   right now; `requireWanted` when the words should not be there any more, as whoever wrote them may not write there now; `isInFront`: when it does not, the system has said that Claude is in front there, not only that it runs
 */
export async function typeInto(place, words, { isInFront, requireReady, requireWanted }) {
  /** What stands in the box, null when there is none; and the last line on the screen, where a shell would have its prompt. */
  const look = async () => {
    const screen = parse(await askOrca(place, ['terminal', 'read', '--terminal', place.terminal, '--screen', '--json']))?.result?.terminal
    return screen?.source === 'screen' ? { box: inputOnScreen(screen), prompt: screen.tail.at(-1) } : { box: null }
  }
  const type = async (key) => {
    await requireReady()
    await askOrca(place, ['terminal', 'send', '--terminal', place.terminal, '--text', key, '--json'])
    await sleep(REDRAW)
  }
  await requireReady()
  await requireEmptyBox(look, type, isInFront)
  await requireReady() // as the last thing: meanwhile Claude may ask its owner something, or be left for the shell
  await bringThrough(place, ['terminal', 'send', '--terminal', place.terminal, '--text', pasted(words), '--json'])
  await sendOff(place, words, { look, requireReady, requireWanted })
}

/** Presses Enter once the words stand in the box, and sees that they leave it. What cannot be sent is taken back. */
async function sendOff(place, words, { look: lookOnce, requireReady, requireWanted }) {
  /** From here on the words can stand there. That Orca does not answer, as on a computer that is busy, says nothing of that: it is only no look. */
  const look = () => lookOnce().catch(() => ({ box: null, isUnseen: true }))
  /**
   * What stands there in the place of long words. The box was empty before, so what is there right after the paste is ours;
   * with another number it is not, as its owner has put something else there since. That is neither sent nor taken out.
   */
  let sign = null
  const isThere = ({ box }) => standsInBox(words, box) || (sign !== null && pasteSignIn(box) === sign)
  const isInShell = ({ prompt = '' }) => standsBehind(words, prompt)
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
  sign = pasteSignIn((await lookUntil(look, (it) => isThere(it) || isInShell(it) || pasteSignIn(it.box) !== null)).box)
  /**
   * Asked right before each Enter, which would answer a question of Claude's: whether it says that it takes words, whether they are
   * still to go in, and as the very last thing, whether they stand in its box on the screen. While it asks something, whatever it may do without
   * asking, there is no box, and it gets no key. That can be over in a moment, so it is waited for.
   */
  const requireReadyToSend = async () => {
    for (const end = Date.now() + QUESTION_LIMIT; ;) {
      const notReady = await requireReady().then(() => null, (error) => error)
      const why = notReady ?? await requireWanted().then(() => null, (error) => error)
      const unsure = notReady ? ASKED_MEANWHILE : why ? NOT_TAKEN_OUT : NOT_SEEN
      const now = await look()
      if (isThere(now)) {
        if (!why) return
        throw await takeBack() ? why : new DeliveryError('unsure', unsure, why.message)
      }
      if (isInShell(now)) {
        await takeFromShell()
        throw new DeliveryError('busy', NOT_IN_FRONT)
      }
      if (now.box !== null) throw new DeliveryError('unsure', NOT_SEEN)
      if (Date.now() > end) throw new DeliveryError('unsure', unsure, why?.message)
      await sleep(MOMENT)
    }
  }
  // Right after a paste, Claude Code can take Enter for a part of it: then the words stay there.
  for (let tries = 0; tries < 2; tries++) {
    await requireReadyToSend()
    await press(NOT_SENT_OFF, '--enter')
    const now = await lookUntil(look, (it) => !it.isUnseen && !isThere(it))
    if (now.isUnseen) throw new DeliveryError('unsure', NO_ANSWER)
    if (!isThere(now)) return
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
 * is enough. Words that change between two looks are being typed. Words that stay can be a grey suggestion of Claude's,
 * which Orca gives as if it had been typed, and which makes room for the first key. And where the system does not say what
 * is in front, an empty box proves nothing: Claude leaves it on the screen when it crashes, with a shell under it. Only a
 * key tells, and only when it turns up in the box.
 */
async function requireEmptyBox(look, type, isInFront) {
  const busy = (why) => new DeliveryError('busy', why)
  const before = await look()
  if (before.box === null) throw busy(NOT_NOW)
  if (before.box === '' && isInFront) return
  if (before.box !== '') {
    await sleep(MOMENT)
    if ((await look()).box !== before.box) throw busy(BEING_TYPED)
  }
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

/** Whether the sign shows, and nothing was typed after it: behind it stands nothing, or with the cursor among words what stood there before. */
function isLastKey(now, before) {
  const at = now?.lastIndexOf(SIGN) ?? -1
  const behind = now?.slice(at + 1)
  return at !== -1 && now !== before && (behind === '' || now.slice(0, at) + behind === before)
}
