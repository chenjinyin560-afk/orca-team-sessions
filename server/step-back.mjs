/**
 * To be run before the server is taken back to an older one, as the last thing that this one does with the data:
 * `node server/step-back.mjs`, with the same DATA as the server. It writes into the data what the older server
 * looks for where this one keeps it another way. Nothing has to be undone: this server does that when it starts again.
 */
import { openStore } from './data.mjs'

const store = openStore()
const kept = store.stepBack()
console.log(`可以换回旧版本了${kept > 0 ? `：已离开的同事留下的 ${kept} 个会话，接手的人在旧版本上照样能看` : ''}。现在停掉服务器、换回旧程序；在这之前不要再启动这一版的服务器或者运行它的其他命令，那样要重新运行一次 node server/step-back.mjs。`)
store.close()
