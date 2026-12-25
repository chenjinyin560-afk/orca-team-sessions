/** Each bot is connected with Feishu once, and only from here; and how that is, for whoever looks after it. */
import { now } from '../../clock.mjs'

/** Before these are done, there is no app that could be connected. */
export const NO_APP = ['confirm', 'refused', 'expired']

/**
 * @param {{ api: ReturnType<typeof import('../api.mjs').createFeishuApi>, lock: ReturnType<typeof import('./secrets.mjs').createLock>, records: ReturnType<typeof import('./records.mjs').createRecords>,
 *   hear: (bot: object, type: string, event: object) => unknown, onOnline: (bot: object) => void, changed: () => void }} server `hear`: what happened to a bot in Feishu
 */
export function createConnections({ api, lock, records, hear, onOnline, changed }) {
  /** Bot -> as which this server speaks with Feishu, its connection, how that is, and when it was looked at last. */
  const live = new Map()
  return { clientOf, stateOf, connect, setState, disconnect, lookedAt, looksAt, stop }

  /** When it was looked at last whether it can do what it is to do; null while there is nothing to look at, or its secret is not good. */
  function lookedAt(botId) {
    const one = live.get(botId)
    return one?.client && one.state !== 'refused' ? one.lookedAt : null
  }

  function looksAt(botId) {
    live.get(botId).lookedAt = now()
  }

  function clientOf(botId) {
    return live.get(botId)?.client ?? null
  }

  /** @returns {{ is: 'stopped' | 'online' | 'away' | 'refused' | 'locked' | 'connecting', why: string, usedUp?: string }} how it is connected; `usedUp`: that Feishu lets its company ask no more this month */
  function stateOf(bot) {
    const { state = 'connecting', why = '' } = live.get(bot.id) ?? {}
    const usedUp = clientOf(bot.id)?.usedUp() ?? ''
    return { ...(bot.isOn || state === 'refused' ? { is: state, why } : { is: 'stopped', why: '' }), ...(usedUp && { usedUp }) }
  }

  /** @returns the client, also while the connection is only being made; null without an app or without its secret */
  function connect(bot) {
    const known = live.get(bot.id)
    if (known) return known.client
    if (!bot.appId || NO_APP.includes(bot.setup)) return null
    const secret = lock.unlock(bot.secret)
    if (secret === null) {
      setState(bot.id, 'locked', '服务器上开密钥的钥匙不在了，换一次密钥就好')
      return null
    }
    const client = api.app({ appId: bot.appId, secret, changed })
    const one = { client, state: 'connecting', why: '', lookedAt: 0, connection: null }
    live.set(bot.id, one)
    one.connection = client.listen({
      hear(type, event) {
        const known = records.bot(bot.id)
        return known && hear(known, type, event)
      },
      changed(state, why = '') {
        if (live.get(bot.id) !== one) return
        setState(bot.id, state, why)
        const online = records.bot(bot.id)
        if (state === 'online' && online) onOnline(online)
      }
    })
    return client
  }

  function setState(botId, state, why) {
    const one = live.get(botId) ?? { client: null, connection: null, lookedAt: now() }
    if (one.state === state && one.why === why) return
    live.set(botId, Object.assign(one, { state, why }))
    changed()
  }

  function disconnect(botId) {
    live.get(botId)?.connection?.stop()
    live.delete(botId)
  }

  function stop() {
    for (const id of [...live.keys()]) disconnect(id)
  }
}
