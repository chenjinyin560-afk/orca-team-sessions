/**
 * Asks the Orca that runs on this computer for what neither its plugin interface nor its command has a word for. It is
 * asked the way its command asks it (src/cli/runtime/connection/transport.ts in its source), and as nobody else: Orca
 * notes down, in a file of this person's, where it listens and a key to say. One line goes there and one comes back. The
 * key goes nowhere else: it stands in no error, no log and no answer.
 */
import { randomUUID } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import path from 'node:path'
import { orcaFolders } from '../host/agent-homes.mjs'
import { OrcaCommandError } from './orca-command'

/** What these bring, a person wrote, or it has keys in it: of what Orca says to that, only its code is told. */
const OF_PEOPLE = ['agentSession.queuedMessageUpdate', 'mcpServers.add', 'mcpServers.update', 'terminal.send']

type Door = { kind: string; endpoint: string }
/** `transport`: how older versions named the only one. */
type Noted = { authToken?: string; transports?: Door[]; transport?: Door }
type Said = { ok: true; result: unknown } | { ok: false; error?: { code?: string; message?: string; data?: unknown } } | { _keepalive: true }

/**
 * @param limit how long to wait for the answer, in milliseconds
 * @returns what Orca gives as the result
 * @throws OrcaCommandError with Orca's code; with `not_running` nothing was sent; with `cut_off` it was, and may have been done
 */
export async function askRuntime<T>(method: string, params: object | undefined, limit: number): Promise<T> {
  const { authToken, endpoint } = await door()
  const said = await lineFrom(endpoint, JSON.stringify({ id: randomUUID(), authToken, method, params }), limit)
  if (said.ok) return said.result as T
  const { code = 'failed', message, data } = said.error ?? {}
  throw new OrcaCommandError(code, message && !OF_PEOPLE.includes(method) ? message : `${method}：${code}`, data)
}

async function door(): Promise<{ authToken: string; endpoint: string }> {
  for (const folder of orcaFolders()) {
    const noted = await readFile(path.join(folder, 'orca-runtime.json'), 'utf8').then((text) => parse<Noted>(text), () => null)
    const doors = noted?.transports ?? [noted?.transport].filter((one) => one !== undefined)
    const own = doors.find(({ kind }) => kind === 'unix' || kind === 'named-pipe')
    if (!noted?.authToken || !own) continue
    // Of a long folder name the socket is under /tmp, where anybody can put one: the key is for this person's own only.
    if (own.kind === 'unix' && (await lstat(own.endpoint).catch(() => null))?.uid !== process.getuid?.()) continue
    return { authToken: noted.authToken, endpoint: own.endpoint }
  }
  throw new OrcaCommandError('not_running', 'Orca has not noted down where it listens')
}

/** Sends one line and waits for the one that answers it; Orca says now and then that it is still at it. */
function lineFrom(endpoint: string, line: string, limit: number): Promise<Exclude<Said, { _keepalive: true }>> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(endpoint)
    let isSent = false
    let pieces: string[] = []
    const fail = (why: string) => {
      clearTimeout(timer)
      socket.destroy()
      reject(new OrcaCommandError(isSent ? 'cut_off' : 'not_running', why))
    }
    const timer = setTimeout(() => fail(`no answer within ${limit} ms`), limit)
    socket.setEncoding('utf8')
    socket.on('error', ({ message }) => fail(message))
    socket.on('close', () => fail('the connection was closed before the answer'))
    socket.on('connect', () => {
      isSent = true
      socket.write(`${line}\n`)
    })
    socket.on('data', (piece: string) => {
      pieces.push(piece)
      if (!piece.includes('\n')) return
      const lines = pieces.join('').split('\n')
      pieces = [lines.pop()!]
      for (const text of lines.filter(Boolean)) {
        const said = parse<Said>(text)
        if (!said) return fail('the answer is not one')
        if ('_keepalive' in said) continue
        clearTimeout(timer)
        resolve(said)
        return void socket.end()
      }
    })
  })
}

function parse<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T | null
  } catch {
    return null
  }
}
