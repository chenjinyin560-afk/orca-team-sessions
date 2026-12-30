/** Runs Orca's command line, `orca …`, on the computer where a session is. */
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { promisify } from 'node:util'
import { codeIn, hasWordsOfPeople, howItEnded } from './command-failure.mjs'
import { DeliveryError, NO_ANSWER, NOT_TAKEN } from './not-delivered.mjs'

const run = promisify(execFile)

/** The command that carries the message. When Orca does not end in time, it may have done it. */
export async function bringThrough(place, args, orcaEnv) {
  return askOrca(place, args, orcaEnv).catch(unsureIfCutOff)
}

/** @returns {never} */
export function unsureIfCutOff(error) {
  throw error.isCutOff ? new DeliveryError('unsure', NO_ANSWER, error.detail) : error
}

/**
 * Without what Orca told the terminal that this program was started in, which may be long gone. On Windows without a window of its own, too.
 * When it fails, the error says how, and of a command that brings nobody's words all that Orca `said`; with `isCutOff` it did not end in time.
 */
export async function askOrca({ orca, env: known = {} }, args, orcaEnv = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('ORCA_')))
  try {
    return (await run(orca, args, { timeout: 30_000, cwd: homedir(), env: { ...env, ...known, ...orcaEnv }, maxBuffer: 8 * 1024 * 1024, windowsHide: true })).stdout
  } catch (error) {
    const detail = howItEnded('orca', args, error, codeIn(error.stdout) || codeIn(error.stderr))
    throw Object.assign(new DeliveryError('failed', NOT_TAKEN, detail), { isCutOff: error.killed, ...(!hasWordsOfPeople(args) && { said: `${error.stdout ?? ''}\n${error.stderr ?? ''}` }) })
  }
}
