/** Waiting for something that nobody tells of. */
import { setTimeout as sleep } from 'node:timers/promises'
import { isUnclear, type ServerError } from '../host/link.mjs'

/** How often it is looked again. */
const EVERY = 500

/**
 * Looks until it is so, for so long at most. A connection to the server that breaks meanwhile says nothing about what is
 * waited for; anything else that goes wrong ends the waiting.
 */
export async function until(limit: number, check: () => Promise<unknown>): Promise<boolean> {
  const isSo = () => check().catch((error: ServerError) => {
    if (!isUnclear(error)) throw error
  })
  for (const end = Date.now() + limit; Date.now() < end; await sleep(EVERY)) {
    if (await isSo()) return true
  }
  return false
}
