/** Finds out how sharing a session went when the answer did not arrive. */
import { setTimeout as sleep } from 'node:timers/promises'
import { isUnclear, mayHaveArrived } from './link.mjs'

const [TRIES, PAUSE, PATIENCE] = [3, 2_000, 5_000]

/**
 * Asks the server, which from then on does not take the session in any more.
 * @param {import('./link.mjs').ServerLink} link
 * @param {string} hostId the computer that was asked
 * @param {{ sessionId: string, access: object }} wanted
 * @param {Error & { status?: number, code?: string }} error what came instead of the answer
 * @returns {Promise<string>} what the server calls the session; an error if it is not shared
 */
export async function settleShare(link, hostId, { sessionId, access }, error) {
  if (!isUnclear(error)) throw error
  const settled = await ask(link, `/api/hosts/${hostId}/settle-share`, { sessionId, access })
  if (!settled && mayHaveArrived(error)) throw new Error('和服务器的连接断了，不确定有没有共享成功。连上后在“我的”里看一下，没有共享的话再试一次', { cause: error })
  if (!settled?.sharedId) throw new Error(`没有共享成功：${error.status === 0 ? '和服务器的连接断了' : error.message}。可以再试一次`, { cause: error })
  return settled.sharedId
}

/** @returns {Promise<{ sharedId: string | null } | null>} null when the server cannot be reached or, being older, does not know */
async function ask(link, path, wanted) {
  for (let tries = 1; ; tries++) {
    try {
      return await link.call('POST', path, wanted, { timeout: PATIENCE })
    } catch {
      if (tries === TRIES) return null
      await sleep(PAUSE)
    }
  }
}
