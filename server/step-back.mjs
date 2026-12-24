/**
 * To be run before the server is taken back to an older one, as the last thing that this one does with the data:
 * `node server/step-back.mjs`, with the same DATA as the server. It writes into the data what the older server
 * looks for where this one keeps it another way, and puts by what the older one would do something wrong with. Nothing has to be undone: this server does that when it starts again.
 */
import { openStore } from './data.mjs'

const store = openStore()
let stepped
try {
  stepped = store.stepBack()
} catch (error) {
  console.error(`没有做成，先不要换回旧版本：${error.message}。数据和运行这一步之前一样，这一版的服务器可以接着用。把这段话发给开发的人`)
  process.exit(1)
}
const { kept, putBy } = stepped
const done = [
  kept > 0 ? `已离开的同事留下的 ${kept} 个会话，接手的人在旧版本上照样能看` : '',
  putBy > 0 ? `旧版本不认识其他 AI 工具（比如 Codex）的会话，共享着的 ${putBy} 个先收起来了：旧版本上谁都看不到，再升级以后自己回来，原来给谁看的还给谁看` : ''
].filter(Boolean)
console.log(`可以换回旧版本了${done.length > 0 ? `：${done.join('；')}` : ''}。现在停掉服务器、换回旧程序；在这之前不要再启动这一版的服务器或者运行它的其他命令，那样要重新运行一次 node server/step-back.mjs。`)
store.close()
