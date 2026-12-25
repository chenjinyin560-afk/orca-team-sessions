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
 */
export const READING = 1

const NOTED_BY = [CLAUDE.kind, CODEX.kind]

/**
 * Whether the server has all of a session as this program would bring it: an older one did, cleaned by the same rules, and passed
 * nothing by. Then it needs not be brought anew, and that is noted, so that it is not looked through again.
 * @param {{ size: number, cleaned?: number, read?: number } | undefined} known what the library notes of it
 * @param {{ size: number }} file @param {object} session as `describeSession` gives it
 */
export async function lacksNothing(known, { size }, session) {
  if (known?.size !== size || known.cleaned !== CLEANING || known.read === READING || await holdsWhatWasPassedBy(session)) return false
  known.read = READING
  return true
}

async function holdsWhatWasPassedBy(session) {
  if (!NOTED_BY.includes(sourceOf(session.id).agent.kind)) return false
  const transcript = followSession(session)
  for (let parts = await transcript.read(); parts; parts = transcript.behind ? await transcript.read() : null) {
    if (parts.some(({ change }) => change?.item.failed)) return true
  }
  return false
}
