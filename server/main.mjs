/** Starts the team server. Settings: PORT (7420), BIND (127.0.0.1), DATA (./data), SETUP_CODE. */
import { mkdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { createApp } from './app.mjs'
import { newCode, Store } from './store.mjs'

const port = Number(process.env.PORT ?? 7420)
const bind = process.env.BIND ?? '127.0.0.1'
const data = path.resolve(process.env.DATA ?? 'data')
const file = path.join(data, 'team-sessions.db')

const store = openData()
const setupCode = store.hasUsers() ? null : (process.env.SETUP_CODE ?? newCode())
const app = createApp({ store, setupCode, log: console.error })

app.server.listen(port, bind, () => {
  console.log(`团队会话服务器：http://${bind}:${port}，数据在 ${data}`)
  if (setupCode) console.log(`第一个加入的人是管理员，邀请码：${setupCode}`)
})

process.on('uncaughtExceptionMonitor', app.ended)
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => void app.stop().then(() => process.exit(0)))
}

/**
 * A data file that is there and cannot be used is left as it is. To begin anew in its place would look like a team
 * that lost everything, and its people would join it again; an empty file is a new database to SQLite.
 */
function openData() {
  try {
    mkdirSync(data, { recursive: true, mode: 0o700 })
    if (statSync(file, { throwIfNoEntry: false })?.size === 0) return giveUp('是空的。这里本来有数据的话，请换成备份；确实是第一次启动的话，删掉这个空文件再启动')
    return new Store(file)
  } catch (error) {
    return giveUp(`打不开（${error.message}）。请检查 DATA 指的文件夹对不对、运行服务器的账号能不能读写它、磁盘有没有满；文件坏了的话，把它挪到别处，换成备份再启动`)
  }
}

function giveUp(why) {
  console.error(`团队会话服务器没有启动：数据文件 ${file} ${why}`)
  process.exit(1)
}
