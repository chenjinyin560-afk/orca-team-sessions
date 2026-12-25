/**
 * Turns one block of what the server can do off, or on again, while the server runs:
 * `node server/switch.mjs off <name>` and `node server/switch.mjs on <name>`, with the same DATA as the server.
 * Without anything it says which blocks are on, and how old the oldest plugin or program is that people still use:
 * what comes next has to go together with that one.
 */
import { RELEASE } from '../host/release.mjs'
import { openStore } from './data.mjs'
import { FEATURES } from './features.mjs'

const [how, name] = process.argv.slice(2)
const store = openStore()
if (how === undefined) {
  const off = store.featuresOff()
  for (const feature of FEATURES) console.log(`${feature}：${off.includes(feature) ? '关着' : '开着'}`)
  console.log(oldestInWords(store.oldestRelease()))
} else if (['on', 'off'].includes(how) && FEATURES.includes(name)) {
  store.turnFeature(name, how === 'on')
  console.log(how === 'on' ? `${name} 打开了` : `${name} 关掉了：它的接口从现在起回“没有这个接口”，已经生效的限制照样管用。再打开用 node server/switch.mjs on ${name}`)
} else {
  console.log(`用法：node server/switch.mjs off <名字> 关掉一块功能，on <名字> 再打开，什么都不带就列出现在哪些开着。名字有：${FEATURES.join('、')}`)
  process.exitCode = 1
}
store.close()

function oldestInWords(oldest) {
  if (!oldest) return '现在没有人登录着。'
  const { release, names } = oldest
  const which = release === 0 ? '第 1 版以前的（那时还不报自己是第几版）' : `第 ${release} 版`
  return `还在用的插件和小程序里，最旧的是${which}，这台服务器的代码是第 ${RELEASE} 版。${release < RELEASE ? `用着最旧那一版的有：${names.join('、')}` : ''}`
}
