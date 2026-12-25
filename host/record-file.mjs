/**
 * The files that conversations are left in for an agent to go on with: where they are, what they are called, and how a
 * session that goes on from one is told from all others. Its agent began it like any other, under a name that nobody
 * here chose, and what it goes on from may have been shown to one person only, or to nobody.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { CONTINUE_OPENING, READ_ONLY_LINE } from './vendor/orca/continuation.js'

/** A folder of this program's own: nothing goes into the repository. */
export const recordFolder = () => path.join(homedir(), '.orca-team-sessions', 'hand-offs')

/** One for each time: an agent may still be reading the one from before. */
export const recordName = (project) => `${project.replace(/[^\w-]+/g, '-').slice(0, 40)}-${randomUUID().slice(0, 13)}.md`.replace(/^-+/, '')

/** The way to one, on any computer, and as the server has it, where something else stands for the home folder. */
const PATH = /[\\/]\.orca-team-sessions[\\/]hand-offs[\\/]([\w-]+\.md)/g

/**
 * The record that a conversation goes on from: the prompt names it, whoever gave that to the agent and when, and a chat
 * that was split off or rewound since still has the prompt in it. What the agent says itself, and what its steps came
 * to, does not count: that is how somebody talks who works on this program.
 * @param {object[]} items see conversation.mjs
 * @returns {string | null} what it is called
 */
export const recordIn = (items) => recordsIn(items)[0] ?? null

/** All that are named there: the title of a session can name another one, and stands in the prompt before the one that is meant. @returns {string[]} */
export function recordsIn(items) {
  const told = items.filter(({ kind }) => kind !== 'assistant').flatMap(({ blocks }) => blocks)
  return [...new Set(told.flatMap((block) => (block.t === 'text' ? [...block.text.matchAll(PATH)].map(([, name]) => name) : [])))]
}

/** How the prompt begins in which no word of the session stands, as a shell reads it (`promptInALine`). */
export const IN_A_LINE = 'Continue work from the prior Orca session, whose saved chat record is the file'
/** Fewer signs of an opening are too few to know it by. */
const ENOUGH = 20

/**
 * What a session is called that an agent goes on with after another one, by what it was told first; null where it was told something else. It is the title of that one, as
 * a copy has it (takeovers.mjs), and as Orca calls a chat that it hands off itself (`readAgentSessionContinuationSourceTitle` in its source), whose prompt does not say whose
 * it was. Where the prompt has no word of the session in it, the record has, for as long as that is kept.
 * @param {string} words
 */
export function calledAfter(words) {
  const [opening, readOnly, , ...rest] = words.split(/\r?\n/, 20)
  if (opening === CONTINUE_OPENING && readOnly === READ_ONLY_LINE) {
    const facts = rest.slice(0, rest.indexOf('') === -1 ? undefined : rest.indexOf(''))
    const told = (name) => facts.find((line) => line.startsWith(name))?.slice(name.length).trim()
    return takenFrom(told('Owner: '), told('Session: '))
  }
  if (!words.startsWith(`${IN_A_LINE} `)) return null
  const [name] = recordsIn([{ kind: 'user', blocks: [{ t: 'text', text: words }] }])
  const [title = '', ...facts] = name ? beginningOf(path.join(recordFolder(), name)) : []
  return takenFrom(facts.find((line) => line.startsWith(OWNER))?.slice(OWNER.length).trim(), title.replace(/^# /, '').trim()) ?? '接自以前的会话'
}

/** How a session is called that goes on with one of this person's. */
export const takenFrom = (owner, title) => (owner && title ? `接自 ${owner}：${title}` : title || null)

/** As the record says it, see `handOff`. */
const OWNER = '- 会话的主人：'
function beginningOf(file) {
  try {
    return readFileSync(file, 'utf8').split('\n', 10)
  } catch {
    return []
  }
}

/** Whether this is no name but the beginning of such a prompt, which Orca gives a chat as its name, cut off, until it has a better one. @param {string} title */
export function isOpening(title) {
  const begins = title.replace(/…$/, '').trim()
  return begins.length >= ENOUGH && [CONTINUE_OPENING, IN_A_LINE].some((opening) => opening.startsWith(begins))
}
