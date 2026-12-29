/** For tests: what the Orca on this computer answers over its socket, asked as the real one is. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import path from 'node:path'

/** A method that is not among them is one that this Orca does not know; `null` breaks the connection off instead of an answer. */
export type Answers = Record<string, (params: Record<string, unknown>) => unknown>
export type StandInOrca = { answers: Answers; asked: [method: string, params: Record<string, unknown>][]; end(): void }

/** @param folder what `ORCA_USER_DATA_PATH` is in the test */
export async function standInRuntime(folder: string, answers: Answers): Promise<StandInOrca> {
  mkdirSync(folder, { recursive: true })
  const orca: StandInOrca = { answers, asked: [], end }
  const sockets = new Set<Socket>()
  const listener = createServer((socket) => {
    sockets.add(socket)
    let text = ''
    socket.setEncoding('utf8').on('error', () => {}).on('data', (piece) => {
      text += piece
      if (!text.endsWith('\n')) return
      const { id, method, params = {} } = JSON.parse(text) as { id: string; method: string; params?: Record<string, unknown> }
      orca.asked.push([method, params])
      const result = orca.answers[method]?.(params)
      if (result === null) return void socket.destroy()
      socket.write(`${JSON.stringify(result === undefined ? { id, ok: false, error: { code: 'method_not_found', message: `Unknown method: ${method}` } } : { id, ok: true, result })}\n`)
    })
  })
  const endpoint = path.join(folder, 'orca.sock')
  await new Promise<void>((resolve) => listener.listen(endpoint, resolve))
  writeFileSync(path.join(folder, 'orca-runtime.json'), JSON.stringify({ runtimeId: 'r', pid: 1, authToken: 'for Orca alone', transports: [{ kind: 'unix', endpoint }] }))
  return orca

  function end(): void {
    listener.close()
    for (const socket of sockets) socket.destroy()
  }
}
