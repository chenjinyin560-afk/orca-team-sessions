/** For the commands that are run next to a server, with the same DATA: what that server remembers. */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { Store } from './store.mjs'

/** Ends the command where no server was started before. */
export function openStore() {
  const file = path.join(path.resolve(process.env.DATA ?? 'data'), 'team-sessions.db')
  if (!existsSync(file)) {
    console.error(`没有找到 ${file}。DATA 要和服务器用的一样`)
    process.exit(1)
  }
  return new Store(file)
}
