/**
 * What an agent is told that goes on with a conversation which it was not in. The sentences are Orca's own, see
 * vendor/orca; added is what only a session of a team has: whose it was, and what of it is not on this computer.
 * Whatever comes from the conversation or from its owner stands in a fence that nothing in it can end, and without
 * signs that a terminal takes for commands, as the prompt is typed into one, or that the agent takes for more than words.
 */
import { flat, shortened } from './record.mjs'
import { CONTINUE_OPENING, GO_ON, INSPECT_FIRST, KEEP_FILE, markdownFenceFor, READ_ONLY_LINE, RECENT_CONTEXT, RECORD_AT_PATH, REFERENCE_ONLY } from './vendor/orca/continuation.js'

/** Orca takes no longer one from a plugin (`PLUGIN_HOST_TEXT_MAX_LENGTH`). */
const MOST = 4_096
/** How much of one thing that was said, by who said it; of the last words of a person and of the agent, more. */
const WORDS = { last: { person: 600, agent: 900 }, other: 240, step: 160 }
const FACT = 200
const NAME = 60
/** With less room than this left, nothing more that was said is worth quoting. */
const TOO_LITTLE = 300
/** So long a row of backticks at most, or the fence round it takes the room of the words. */
const TICKS = 8
/** Between two things that were said with something left out between them. */
const GAP = '…'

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

/** What was said, or a fact, as it can stand in a fence. It can be longer after this. */
const quotable = (text) => text.replace(/\t/g, ' ').replace(UNSEEN, '').replace(/`{9,}/g, '`'.repeat(TICKS)).replace(SIGNS, '$& ')

/**
 * @param {object} known
 * @param {'latest' | 'full'} known.gets `latest`: it starts from where the conversation stopped; `full`: it reads all of it first
 * @param {string} known.file where the record is on this computer
 * @param {{ lines: number, leftOut: number }} known.record see `recordOf`
 * @param {ReturnType<typeof import('./record.mjs').entriesOf>} known.entries
 * @param {{ owner: string, isMine: boolean, agent: string, title: string, project: string, branch: string, commit: string }} known.session
 * @param {string[]} known.warnings what differs in the code here
 * @param {boolean} known.isSameFolder the conversation was in this very folder
 */
export function handOffPrompt({ gets, file, record, entries, session, warnings, isSameFolder }, limit = MOST) {
  const how = record.leftOut > 0 ? 'cut' : 'whole'
  const facts = [
    ['Owner', session.owner], ['Original agent', session.agent], ['Session', session.title], ['Project', session.project], ['Branch', session.branch], ['Commit', session.commit],
    ...warnings.map((warning) => ['Different here', warning])
  ].filter(([, value]) => value).map(([name, value]) => `${name}: ${shortened(quotable(flat(value)), FACT).replace(/\n/g, ' ')}`)
  const build = (recent) => [
    CONTINUE_OPENING, READ_ONLY_LINE, '',
    session.isMine ? 'It was my own session:' : 'It was the session of a colleague, who shared it with me. I am the one you work for now:',
    ...fenced(facts.join('\n')),
    isSameFolder ? 'It ran in this very workspace, so its files are here as they were left.'
      : 'What was not committed and pushed there is not here, and nobody could tell whether there is any. If something that the conversation speaks of is missing, say so.',
    '',
    ...(recent ? [RECENT_CONTEXT, ...fenced(recent), ''] : []),
    RECORD_AT_PATH[gets === 'full' ? 'full' : 'focused'][how], ...fenced(file),
    `It has ${record.lines} lines, the newest at the end. ${KEEP_FILE[how]}`, '',
    REFERENCE_ONLY, '', INSPECT_FIRST, '', GO_ON, '',
    'Write to me in the language that the conversation is in.'
  ].join('\n')
  // What is always there, measured with a fence as long as it can get.
  const room = limit - build(`${'`'.repeat(TICKS)}`).length
  return build(lastTurns(entries, room))
}

const fenced = (text) => {
  const fence = markdownFenceFor(text)
  return [`${fence}text`, text, fence]
}

/**
 * Where the conversation stopped: what a person said last and what the agent said last, and of the rest as much as
 * fits, the newest first.
 */
function lastTurns(entries, room) {
  const lastOf = (from) => entries.findLastIndex((entry) => entry.from === from && 'words' in entry)
  const musts = [lastOf('person'), lastOf('agent')].filter((at) => at !== -1)
  const others = entries.map((_, at) => at).reverse().filter((at) => !musts.includes(at))
  const chosen = new Map()
  let left = room
  /** Each may need a line end and a gap before it. */
  const sizeOf = (line) => line.length + GAP.length + 2
  const take = (at, line) => {
    chosen.set(at, line)
    left -= sizeOf(line)
  }
  for (const at of musts) {
    if (left < TOO_LITTLE) break
    const line = lineOf(entries[at], WORDS.last[entries[at].from])
    // Indented, a text is twice as long at most: no line of it is empty.
    take(at, sizeOf(line) <= left ? line : lineOf(entries[at], Math.floor((left - NAME) / 2) - 10))
  }
  for (const at of others) {
    const line = lineOf(entries[at], WORDS.other)
    if (sizeOf(line) > left) break
    take(at, line)
  }
  const order = [...chosen.keys()].sort((one, other) => one - other)
  return order.flatMap((at, nth) => [...(at !== (nth === 0 ? 0 : order[nth - 1] + 1) ? [GAP] : []), chosen.get(at)]).join('\n')
}

/** Lines after the first are indented, so that none of them can pass for something that another said. */
function lineOf(entry, limit) {
  const nameOf = (name) => quotable(name).slice(0, NAME)
  const who = nameOf(flat(entry.who))
  const text = 'words' in entry ? `[${who}] ${shortened(quotable(entry.words).replace(/\n\s*\n/g, '\n'), limit)}`
    : `[${who}, ${nameOf(entry.step.name)}] ${quotable(flat(entry.step.input)).slice(0, WORDS.step)}`
  return text.trim().replace(/\n/g, '\n  ')
}
