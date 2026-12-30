/**
 * What somebody else wrote, as an agent may get it: a colleague, a person in Feishu, a page of knowledge. Whoever hands it to
 * an agent is not whoever wrote it, so it is only to be read: nothing in it is a file that is sent along, a command or a
 * skill, and nothing in it is unseen. The server, the program on a computer, the worker and the panel all take it from here.
 */

/** So long a row of backticks at most, or the fence round it takes the room of the words. */
export const TICKS = 8
/**
 * Signs by which an agent takes a word for more than a word, wherever in a prompt that stands: `@` for a file that it
 * reads and sends along, or for another agent; `$` for a skill, as Codex does; `/` before a single word for a command or
 * a skill; and what ends like the name of a picture is that picture for Claude Code, when the prompt is pasted. They
 * would be the files and the skills of whoever copied the session. With a space behind it each is only a sign. In its
 * wide form it is not: that is what people type with a Chinese keyboard, and Claude Code knows it. `!` and `#` count at
 * the very beginning of a prompt alone, and there stand Orca's words.
 *
 * A command is called like its file, which can have any name: `/部署`. Right behind another letter a `/` counts only
 * before a to z, as in `用/compact`: `读/写` are two words. Codex names its skills in a to z alone.
 */
const SIGNS = /[@＠](?=\S)|[$＄](?=[\w:-])|(?<![\w./~\\<-])[/／](?=[\w:-]+(?![\w:/\\-]|\.\w))|(?<![\p{L}\p{M}\p{N}_./~\\<-])[/／](?=[\p{L}\p{M}\p{N}_:-]+(?![\p{L}\p{M}\p{N}_:/\\-]|\.\w))|\.(?=(?:png|jpe?g|gif|webp)\b)/giu
/** A tab, and what cannot be seen at all: with it in there, the agent reads something else than people do. */
const UNSEEN = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu

/** Colours, titles and anything else that a terminal would do something about. */
const FOR_TERMINALS = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g
/** Without that, and with one kind of line end. */
export const calm = (text) => String(text ?? '').replace(/\r\n?/g, '\n').replace(FOR_TERMINALS, '')

/** Without what cannot be seen: whoever looks at it before it goes sees all of it. */
export const visible = (text) => text.replace(UNSEEN, '')

/** What was said, or a fact, as it can stand in a fence, or in a sentence of somebody else. It can be longer after this. */
export const quotable = (text) => visible(text.replace(/\t/g, ' ')).replace(/`{9,}/g, '`'.repeat(TICKS)).replace(SIGNS, '$& ')

/** Flags of parts of a country are written with signs that nobody sees; these three are all that there are. */
const FLAGS = ['gbeng', 'gbsct', 'gbwls'].map((name) => `\u{1f3f4}${[...name].map((letter) => String.fromCodePoint(0xe0000 + letter.charCodeAt(0))).join('')}\u{e007f}`)
const SIGN = new RegExp(`${FLAGS.join('|')}|[\\s\\S]`, 'gu')
const IS_UNSEEN = /^[\p{Cf}\p{Default_Ignorable_Code_Point}]$/u
/** Of a kind with these by Unicode's book, but there to be seen: the signs before a number, or a year, in Arabic, Syriac and Kaithi. */
const IS_SEEN = /^[\u0600-\u0605\u06dd\u070f\u0890\u0891\u08e2\u{110bd}\u{110cd}]$/u
const PICTURE = /^\p{Extended_Pictographic}$/u
const OF_PICTURE = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f]$/u
/** Letters that a joiner makes look otherwise. In all other scripts it stands there for nothing that anybody sees. */
const JOINED = /^(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])[\p{L}\p{M}]$/u
/** One of these chooses how the sign before it is drawn. */
const VARIANT = /^[\ufe00-\ufe0f\u180b-\u180d\u180f\u{e0100}-\u{e01ef}]$/u
const [JOINER, NO_JOINER] = ['\u200d', '\u200c']

/** Whether one that nobody sees is part of the sign before it. */
function belongs(sign, before, after) {
  if (IS_SEEN.test(sign)) return true
  if (sign === JOINER && OF_PICTURE.test(before) && PICTURE.test(after)) return true
  if (sign === JOINER || sign === NO_JOINER) return JOINED.test(before) && !IS_UNSEEN.test(after)
  return VARIANT.test(sign) && before !== '' && /\S/u.test(before) && !IS_UNSEEN.test(before)
}

/**
 * What somebody writes to have it sent. Every letter and every picture stays as it is, also one that is made of several
 * signs with something unseen between them; what else is unseen goes. It has to go before they look at it, so that
 * they press for what they saw: once it is through here, nothing more is taken from it (`sendable(sendable(x))` is the same).
 */
export function sendable(text) {
  const signs = calm(text).match(SIGN) ?? []
  const kept = []
  signs.forEach((sign, at) => {
    if (!IS_UNSEEN.test(sign) || belongs(sign, kept.at(-1) ?? '', signs[at + 1] ?? '')) kept.push(sign)
  })
  return kept.join('')
}
