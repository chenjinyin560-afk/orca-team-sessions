/** What an administrator has begun about the agent on this server, which takes a while: one thing at a time, and the page hears of it when that is over. */
import { inLog } from './program.mjs'

/** @typedef {{ what: 'installing' | 'signing' | 'trying', kind: string, link?: string, code?: string, until?: number }} Doing for administrators */

/** @param {{ log: (line: string) => void, changed: (about: string) => void, signal: AbortSignal }} parts `signal`: the server ends */
export function createDoing({ log, changed, signal }) {
  /** @type {(Doing & { stop?: () => void, isCalledOff?: boolean }) | null} */
  let busy = null
  let going = Promise.resolve()
  /** Why the last thing came to nothing, where it is not said by the connection itself. */
  let failed = ''

  /** @param {Doing['what']} what @param {{ kind: string, name: string }} def @param {() => Promise<unknown>} work */
  function begin(what, def, work) {
    busy = { what, kind: def.kind }
    failed = ''
    changed('ai')
    going = work().catch((error) => {
      if (busy.isCalledOff) return
      failed = error.message
      log(`给服务器接 ${def.name}：${inLog(error)}`)
    }).finally(() => {
      busy = null
      if (!signal.aborted) changed('ai')
    })
  }

  /** It has come to something else. @param {Partial<Doing & { stop: () => void }>} now */
  function goesOn(now) {
    busy = { ...busy, ...now }
    changed('ai')
  }

  /** Nobody waits for it any more, and nothing has failed by that. @returns whether it could be: only what waits for a person can */
  function callOff() {
    if (!busy?.stop) return false
    busy.isCalledOff = true
    busy.stop()
    return true
  }

  /** @returns {Doing | null} */
  function shown() {
    if (!busy) return null
    const { stop: _, isCalledOff: __, ...now } = busy
    return now
  }

  return { begin, goesOn, callOff, shown, isBusy: () => busy !== null, failed: () => failed, over: () => going }
}
