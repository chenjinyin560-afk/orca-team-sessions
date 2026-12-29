/**
 * What the agent of a session serves on this computer, for a colleague who may write there: the team server asks to be connected with
 * a port (server/side-acts/previews.mjs), and what either side says is passed on. Whether they may is the server's to say. Here it is
 * looked once more that the session is shared and speaks of that port, and nothing but this computer itself is ever connected to.
 */
import { readFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import path from 'node:path'
import { orcaFolders } from '../agent-homes.mjs'
import { joinPipe } from './pipe.mjs'
import { isPort, portsIn } from './ports.mjs'

/** This computer, and nothing else. A server that says `localhost` can listen on either of them alone. */
const HERE = ['127.0.0.1', '::1']
const ANSWERS = 4_000
/** A browser connects again and again: so long it is known which ports a session speaks of. */
const KNOWN = 5_000
const KEY = /^[0-9a-f-]{36}$/

const refusal = (code, message) => Object.assign(new Error(message), { code })

/** @type {import('../blocks.mjs').HostBlock} */
export const sideActs = {
  name: 'side-acts',
  create({ link, sharedIdOf, conversationOf }) {
    /** @type {Map<string, { at: number, ports: Promise<Set<number>> }>} */
    const known = new Map()
    return { methods: { 'side-acts.connect': connect } }

    async function connect({ key, sessionId, port }) {
      if (!KEY.test(key) || !isPort(port)) throw refusal('bad_input', '端口不对')
      if (sharedIdOf(sessionId) === null) throw refusal('not_shared', '这个会话现在没有共享，打不开它给的预览')
      if (!(await portsOf(sessionId)).has(port)) throw refusal('not_said', `这个会话的对话里没有出现过 localhost:${port}，只能打开它自己给出的地址`)
      if ((await orcasOwn()).has(port)) throw refusal('not_said', `localhost:${port} 是那台电脑上 Orca 自己用的，不能打开`)
      const socket = await reach(port)
      if (!socket) throw refusal('not_running', `那台电脑上现在没有程序在 localhost:${port}，预览可能已经关了，或者还没起来`)
      passOn(socket, key)
    }

    function portsOf(sessionId) {
      const before = known.get(sessionId)
      if (before && Date.now() - before.at < KNOWN) return before.ports
      const ports = conversationOf(sessionId).then((items) => new Set(items.flatMap(portsIn)))
      for (const [one, { at }] of known) if (Date.now() - at >= KNOWN) known.delete(one)
      known.set(sessionId, { at: Date.now(), ports })
      return ports
    }

    function passOn(socket, key) {
      const pipe = joinPipe({
        link, key,
        onData: (bytes) => (socket.write(bytes) || socket.destroyed ? undefined : new Promise((resolve) => {
          socket.once('drain', resolve)
          socket.once('close', resolve)
        })),
        onEnd: () => socket.end(),
        onClose: () => socket.destroy()
      })
      socket.on('data', (bytes) => {
        const taken = pipe.write(bytes)
        if (!taken) return
        socket.pause()
        void taken.then(() => socket.resume())
      })
      socket.on('end', pipe.end)
      socket.on('close', (isBroken) => (isBroken ? pipe.close() : pipe.end()))
    }
  }
}

/** @returns {Promise<import('node:net').Socket | null>} null: nothing is there */
async function reach(port) {
  for (const host of HERE) {
    const socket = await new Promise((resolve) => {
      const one = createConnection({ host, port, allowHalfOpen: true })
      const late = setTimeout(() => one.destroy(new Error('late')), ANSWERS)
      const settle = (found) => {
        clearTimeout(late)
        resolve(found)
      }
      one.once('connect', () => settle(one))
      one.on('error', () => settle(null))
    })
    if (socket) return socket
  }
  return null
}

/** Where the Orcas of this computer listen themselves: whoever gets in there with a key can do anything. It notes that down. */
async function orcasOwn() {
  const noted = await Promise.all(orcaFolders().map((folder) => readFile(path.join(folder, 'orca-runtime.json'), 'utf8').then(JSON.parse).catch(() => null)))
  return new Set(noted.flatMap((one) => one?.transports ?? [one?.transport]).flatMap((door) => {
    const [, port] = /^wss?:\/\/[^/]*:(\d+)/.exec(door?.endpoint ?? '') ?? []
    return port ? [Number(port)] : []
  }))
}
