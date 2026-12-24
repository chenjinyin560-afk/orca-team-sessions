/** The worker's answers to the panel: what was asked for, or what kind of trouble there was and the words for it. */
import { isUnclear, ServerError } from '../../host/link.mjs'
import type { Answer, Failure, Trouble } from '../protocol'
import { mayBeDone, NotJoinedError } from '../team'

/** The server's codes that the panel does something of its own about. */
const KINDS: Record<string, Trouble> = { signed_out: 'signed_out', no_route: 'old_server', offline: 'offline' }

/**
 * Orca passes on JSON only, and refuses an answer with anything else in it: one property that is undefined, as a session
 * has that is not on the server, would be the whole list gone. So whatever is answered is made JSON here.
 */
export const asJson = <T>(value: T): T => (value === undefined ? null as T : JSON.parse(JSON.stringify(value)) as T)

export const ok = <T>(value: T): Answer<T> => ({ ok: true, value: asJson(value) })

/** Some errors say more than the server did and carry what it said as their cause; the kind of trouble is the server's. */
const fromServer = (error: unknown) => (error instanceof ServerError ? error : error instanceof Error && error.cause instanceof ServerError ? error.cause : null)

function kindOf(error: unknown): Trouble {
  if (error instanceof NotJoinedError) return 'not_joined'
  const said = fromServer(error)
  if (!said) return 'failed'
  if (KINDS[said.code]) return KINDS[said.code]
  // The server itself failing is not the same as not getting through to it.
  if (isUnclear(said) && said.status !== 500) return 'unreachable'
  return said.status >= 400 && said.status < 500 ? 'refused' : 'failed'
}

export function failureOf(error: unknown): Failure {
  return { ok: false, kind: kindOf(error), text: error instanceof Error ? error.message : String(error) }
}

/** Those that only read. Any other is done for the open panel alone: see src/cli/known-panels.ts. */
const READS = new WeakSet<object>()
export const isReading = (handler: object): boolean => READS.has(handler)
export function asReading<T extends object>(handler: T): T {
  READS.add(handler)
  return handler
}

/** For a request that only reads. */
export function reading<I, O>(work: (input: I) => O | Promise<O>): (input: I) => Promise<Answer<O>> {
  return asReading(async (input: I) => {
    try {
      return ok(await work(input))
    } catch (error) {
      return failureOf(error)
    }
  })
}

/** Of something that was to be changed: when nobody heard how that went, it may have been done all the same. */
export function failureOfChange(error: unknown): Failure {
  const failure = failureOf(error)
  return mayBeDone(fromServer(error)) ? { ...failure, kind: 'unsure' } : failure
}

/** For a request that changes something. */
export function changing<I, O>(work: (input: I) => O | Promise<O>): (input: I) => Promise<Answer<O>> {
  return async (input) => {
    try {
      return ok(await work(input))
    } catch (error) {
      return failureOfChange(error)
    }
  }
}
