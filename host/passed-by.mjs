/**
 * What programs before this one passed by when they read a session, so that the server does not have it. After an update, each
 * computer looks through what it brought before, and brings only those sessions anew that have something of that in them: that is
 * a few. Cleaning is another matter, see `CLEANING`: what that takes out can be anywhere.
 */
import { CLAUDE, sourceOf } from './agents.mjs'
import { CLEANING } from './clean.mjs'
import { CODEX } from './codex-files.mjs'
import { followSession } from './sessions.mjs'

/**
 * Raise this when something is read that was passed by until then, and say below which sessions have it.
 * 1: why the agent gave no answer (no-answer.mjs), of Claude Code and of Codex.
 * 2: what came of the steps from before a compaction, beyond its first 2,000 characters, of every agent. Of one that was followed from
 *    before it was compacted the server has all of it, so the server is asked.
 */
export const READING = 2

const NOTED_BY = [CLAUDE.kind, CODEX.kind]

/**
 * Whether the server has all of a session as this program would bring it: an older one did, cleaned by the same rules, and passed
 * nothing by. Then it needs not be brought anew, and that is noted, so that it is not looked through again.
 * @param {{ size: number, cleaned?: number, read?: number } | undefined} known what the library notes of it
 * @param {{ size: number }} file @param {object} session as `describeSession` gives it
 * @param {() => Promise<boolean | null>} isCutThere whether the server has only the beginning of something that would be brought whole; null where it cannot say
 * @returns {Promise<boolean | null>} null: nobody can say yet
 */
export async function lacksNothing(known, { size }, session, isCutThere) {
  if (known?.size !== size || known.cleaned !== CLEANING || known.read === READING) return false
  if ((known.read ?? 0) < 1 && await holdsNoAnswer(session)) return false
  const isCut = await isCutThere()
  if (isCut === false) known.read = READING
  return isCut === null ? null : !isCut
}

async function holdsNoAnswer(session) {
  if (!NOTED_BY.includes(sourceOf(session.id).agent.kind)) return false
  const transcript = followSession(session)
  for (let parts = await transcript.read(); parts; parts = transcript.behind ? await transcript.read() : null) {
    if (parts.some(({ change }) => change?.item.failed)) return true
  }
  return false
}
