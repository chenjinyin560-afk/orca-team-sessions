/**
 * The files that conversations are left in for an agent to go on with: where they are, what they are called, and how a
 * session that goes on from one is told from all others. Its agent began it like any other, under a name that nobody
 * here chose, and what it goes on from may have been shown to one person only, or to nobody.
 */
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'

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
