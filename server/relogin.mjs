/**
 * Prints a code for signing in again or coming back, for an administrator whom no other one can help:
 * `node server/relogin.mjs <name>`, with the same DATA as the server.
 */
import { openStore } from './data.mjs'
import { codeForKnown } from './members.mjs'

const [name] = process.argv.slice(2)
const store = openStore()
const person = store.findUserByName(name ?? '')
if (person) {
  const { code, hasLeft } = codeForKnown(store, person)
  console.log(`${person.name} ${hasLeft ? '已经离开团队，用这个邀请码可以回来，回来后先是普通成员' : '重新登录的邀请码'}（1 小时内有效）：${code}`)
} else {
  console.log(`没有找到「${name ?? ''}」，用法：node server/relogin.mjs <名字>`)
}
store.close()
