/** Stands in for an Orca that has a “remote Orca”: connects as that does, in each of the ways that it has, and asks. */
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { Legacy, newKeys, Sealed, sharedKey } from '../orca-side/wire.mjs'

const offerIn = (code) => JSON.parse(Buffer.from(new URL(code).searchParams.get('code'), 'base64url'))

/** @param {string} code what `orca environment add` is given @param {{ framing?: 'legacy' | 'salsa' | 'aes', token?: unknown }} [how] `token`: another one than the code has */
export async function orcaWith(code, { framing = 'aes', token } = {}) {
  const { endpoint, publicKeyB64, deviceToken } = offerIn(code)
  const given = token === undefined ? deviceToken : token
  const [keys, hostKey] = [newKeys(), Buffer.from(publicKeyB64, 'base64')]
  const ws = new WebSocket(endpoint)
  const streams = new Map()
  const waiting = new Map()
  let [sealed, closed] = [null, null]
  const heard = []
  const send = (value) => ws.send(sealed.seal(Buffer.from(JSON.stringify(value)), 0).toString('base64'))
  const signedIn = Promise.withResolvers()

  const hello = framing === 'legacy' ? { type: 'e2ee_hello', publicKeyB64: keys.publicKey.toString('base64') } : {
    type: 'e2ee_hello', v: 2, clientPublicKeyB64: keys.publicKey.toString('base64'), clientNonceB64: randomBytes(32).toString('base64'),
    capabilities: { framing: [2], payloadKinds: ['text', 'binary'], ...(framing === 'aes' && { ciphers: ['aes-256-gcm', 'xsalsa20-poly1305'] }) },
    context: { protocol: 'orca-mobile-e2ee', initiator: 'mobile', responder: 'desktop', transport: 'direct' }
  }
  ws.addEventListener('open', () => ws.send(JSON.stringify(hello)))
  ws.addEventListener('error', () => signedIn.reject(new Error('no connection')))
  ws.addEventListener('close', ({ code: why, reason }) => {
    closed = { code: why, reason }
    signedIn.reject(new Error(`closed: ${why} ${reason}`))
    for (const { reject } of waiting.values()) reject(new Error('closed'))
  })
  ws.addEventListener('message', ({ data }) => {
    if (!sealed) {
      const ready = JSON.parse(data)
      sealed = framing === 'legacy' ? new Legacy(sharedKey(keys.secretKey, hostKey)) : new Sealed({ hello, ready, secret: keys.secretKey, theirs: hostKey, isHost: false })
      return send({ type: 'e2ee_auth', ...(sealed.hash && { v: 2, transcriptHashB64: sealed.hash }), deviceToken: given, clientCapabilities: [] })
    }
    const said = JSON.parse(sealed.open(Buffer.from(data, 'base64'), 0))
    if (said.type === 'e2ee_authenticated') return signedIn.resolve()
    if (said.type === 'e2ee_error') return signedIn.reject(new Error(said.error.code))
    heard.push({ ...said.result, id: said.id })
    if (streams.has(said.id)) return said.ok ? streams.get(said.id).push(said.result) : streams.get(said.id).push({ type: 'refused', ...said.error })
    const { resolve, reject } = waiting.get(said.id)
    waiting.delete(said.id)
    if (said.ok) resolve(said.result)
    else reject(Object.assign(new Error(said.error.message), { code: said.error.code }))
  })
  await signedIn.promise

  let n = 0
  const until = async (is) => { for (const end = Date.now() + 5_000; ; await sleep(5)) { const got = is(); if (got) return got; if (Date.now() > end) throw new Error('it did not come') } }
  const orca = {
    ask: (method, params) => new Promise((resolve, reject) => {
      const id = `q${++n}`
      waiting.set(id, { resolve, reject })
      send({ id, deviceToken: given, method, params })
    }),
    /** What stays open: all that came so far; `came` waits for one that is so. */
    follow(method, params) {
      const id = `s${++n}`
      const all = []
      streams.set(id, all)
      send({ id, deviceToken: given, method, params })
      return { id, all, came: (is) => until(() => all.find(is)), last: () => all.at(-1), clear: () => { all.length = 0 } }
    },
    /** What it stops following it names by the request that began it: src/shared/remote-runtime/relay/client/relay-stream-unsubscribe.ts in Orca's source. */
    stops: (sessionId, { id }) => orca.ask('agentSession.unsubscribe', { sessionId, subscriptionId: id }),
    /** All that came, in the order in which it did. */
    heard,
    isClosed: () => until(() => closed),
    close: () => ws.close()
  }
  return orca
}
