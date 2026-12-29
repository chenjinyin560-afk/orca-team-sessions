/**
 * What an agent is told that goes on with a conversation which it was not in. Most sentences are Orca's own, see
 * vendor/orca; added is what only a session of a team has, whose it was and what of it is not on this computer, and how to
 * read a record that is too long to be read at once.
 * Whatever comes from the conversation or from its owner stands in a fence that nothing in it can end, and without
 * signs that a terminal takes for commands, as the prompt is typed into one, or that the agent takes for more than words.
 */
import { quotable, TICKS } from './quotable.mjs'
import { flat, shortened } from './record.mjs'
import { IN_A_LINE } from './record-file.mjs'
import { CONTINUE_OPENING, GO_ON, INSPECT_FIRST, KEEP_FILE, markdownFenceFor, READ_ONLY_LINE, RECENT_CONTEXT, REFERENCE_ONLY } from './vendor/orca/continuation.js'

/** Orca takes no longer one from a plugin (`PLUGIN_HOST_TEXT_MAX_LENGTH`). */
const MOST = 4_096
/** How much of one thing that was said, by who said it; of the last words of a person and of the agent, more. */
const WORDS = { last: { person: 600, agent: 900 }, other: 240, step: 160 }
const FACT = 200
const NAME = 60
/** With less room than this left, nothing more that was said is worth quoting. */
const TOO_LITTLE = 300
/** Between two things that were said with something left out between them. */
const GAP = '…'

/**
 * @param {object} known
 * @param {string} known.file where the record is on this computer
 * @param {string | null} known.pictures the folder with its pictures; null where there are none
 * @param {Omit<ReturnType<typeof import('./record.mjs').recordOf>, 'text'>} known.record see `recordOf`
 * @param {ReturnType<typeof import('./record.mjs').entriesOf>} known.entries
 * @param {{ owner: string, isMine: boolean, agent: string, title: string, project: string, branch: string, commit: string }} known.session
 * @param {string[]} known.warnings what differs in the code here
 * @param {boolean} known.isSameFolder the conversation was in this very folder
 */
export function handOffPrompt({ file, pictures = null, record, entries, session, warnings, isSameFolder }, limit = MOST) {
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
    ...howToRead(file, record),
    ...(pictures ? ['Its pictures are files in this folder, and the record says by name where each was given. Look at those that matter for the work:', ...fenced(pictures)] : []), '',
    REFERENCE_ONLY, '', INSPECT_FIRST, '', GO_ON, '',
    'Write to me in the language that the conversation is in.'
  ].join('\n')
  // What is always there, measured with a fence as long as it can get.
  const room = limit - build(`${'`'.repeat(TICKS)}`).length
  return build(lastTurns(entries, room))
}

/** All of it is read where that leaves room for the work; else what is newest, and the way back to all that was before is told. */
function howToRead(file, { lines, from, summaryAt, list }) {
  if (from === 1) return ['Read all of the saved chat record at this path before continuing:', ...fenced(file), `It has ${lines} lines, the newest at the end. ${KEEP_FILE}`]
  return [
    `Read the saved chat record at this path from line ${from} to its end before continuing:`, ...fenced(file),
    `It has ${lines} lines, the newest at the end. ${summaryAt ? `Read the summary of what was before, too, at line ${summaryAt}. ` : ''}Above line ${from} is what was said and done earlier: whenever something is not clear, look there before you ask me.${list ? ` Lines ${list.from} to ${list.to} say at which line a person said what.` : ''} What somebody said stands under a line with "## ", a step of the agent's under one with "### ". ${KEEP_FILE}`
  ]
}

/**
 * The same in one line without a word of the conversation or of its owner, for where a shell reads it: all of that is in
 * the file, whose name is made here.
 * @param {string} file
 */
export const promptInALine = (file) => [
  `${IN_A_LINE} ${file}`,
  '- before you do anything else, read it as its first lines say.',
  READ_ONLY_LINE, 'Do not modify or delete the file.', REFERENCE_ONLY, INSPECT_FIRST, GO_ON, 'Write to me in the language that the conversation is in.'
].join(' ')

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
