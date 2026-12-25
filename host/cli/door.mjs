/**
 * The way from the small program `team` to the one that is signed in: a socket or a pipe on this computer, with a key that
 * stands in a file which only this person can read, as Orca's own command finds Orca. One line comes in, one goes back.
 * The key is in no argument, no answer and no log; nor is any login: that stays where it is.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync } from 'node:fs'
import { createServer } from 'node:net'
import { runTeam } from './index.mjs'
import { forgetDoor, newEndpoint, noteDoor } from './place.mjs'

/** The words, and what was piped in. Files are read here, by their paths. */
const MOST = 2 * 1024 * 1024
/** For whoever connects and says nothing. */
const PATIENCE = 10_000

/**
 * Opens it, and has it noted down where it is.
 * @param {import('./index.mjs').CliNeeds} needs
 * @returns {Promise<() => void>} closes it
 */
export async function openDoor(needs) {
  const key = randomBytes(24).toString('hex')
  const endpoint = newEndpoint()
  const open = new Set()
  const server = createServer((socket) => {
    open.add(socket)
    socket.on('close', () => open.delete(socket))
    void answer(socket, key, needs)
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(endpoint, () => resolve(server.off('error', reject)))
  })
  server.on('error', (error) => needs.log(`team 的入口出错了：${error.code ?? error.name}`, { what: 'team 的入口出错了', error }))
  // The folder keeps others out; this is for a system where that alone does not.
  if (process.platform !== 'win32') chmodSync(endpoint, 0o600)
  noteDoor({ endpoint, key, pid: process.pid, place: needs.place, orca: process.env.ORCA_USER_DATA_PATH ?? null })
  return () => {
    forgetDoor(process.pid)
    server.close()
    for (const socket of open) socket.destroy()
  }
}

async function answer(socket, key, needs) {
  socket.on('error', () => {}) // whoever asked is gone
  socket.setTimeout(PATIENCE, () => socket.destroy())
  try {
    const { key: said, call } = JSON.parse(await lineFrom(socket))
    if (!isSame(said, key) || !isCall(call)) return socket.destroy()
    socket.setTimeout(0)
    const { text, code } = await runTeam(call, needs)
    socket.end(`${JSON.stringify({ text, code })}\n`)
  } catch {
    socket.destroy()
  }
}

const isSame = (said, key) => typeof said === 'string' && said.length === key.length && timingSafeEqual(Buffer.from(said), Buffer.from(key))
const isText = (value) => typeof value === 'string'
const isCall = (call) => Array.isArray(call?.words) && call.words.every(isText) && isText(call.cwd) && Array.isArray(call.from?.sessions) && (call.input === undefined || isText(call.input))

function lineFrom(socket) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    socket.on('data', (chunk) => {
      size += chunk.length
      if (size > MOST) return reject(new Error('too much'))
      chunks.push(chunk)
      if (chunk.includes(10)) resolve(Buffer.concat(chunks).toString('utf8'))
    })
    socket.on('close', () => reject(new Error('closed')))
  })
}
