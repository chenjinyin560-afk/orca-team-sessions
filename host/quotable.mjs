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

/** Without what cannot be seen: whoever looks at it before it goes sees all of it. */
export const visible = (text) => text.replace(UNSEEN, '')

/** What was said, or a fact, as it can stand in a fence, or in a sentence of somebody else. It can be longer after this. */
export const quotable = (text) => visible(text.replace(/\t/g, ' ')).replace(/`{9,}/g, '`'.repeat(TICKS)).replace(SIGNS, '$& ')
