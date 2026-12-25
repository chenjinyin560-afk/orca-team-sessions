/** What is said once an MCP server was taken off a computer: that its key is gone, only where it is, and where it is still. The panel and the command `team mcp` say the same. */

/**
 * Where the keys of one went from. `from`: the settings of the agents, or Orca's own list. `left`: our own copies of the settings in which they
 * are still; null where a computer has a program of before, which does not say. `elsewhere`: the copies that others keep, with the key in them.
 * @typedef {{ from: 'files' | 'orca', left: string[] | null, elsewhere: string[] }} KeysGone
 */

const nameOf = (file) => file.split(/[\\/]/).at(-1) ?? file
/** Claude Code calls them so: .claude.json.backup.1798138410477. */
const isClaudes = (file) => /^\.claude\.json\.backup/.test(nameOf(file))

/** Of one that took the place of this person's own: Orca's accounts of Claude have settings of their own, which are Orca's. @param {string} name @param {number} count in how many of them something has that name */
export const alsoInAccounts = (name, count) => `Orca 里另外 ${count} 个 Claude 账号也有一个叫 ${name} 的，我们不动 Orca 的文件`

/** @param {string[]} copies those of ours that could not be changed */
export const copiesLeft = (copies) => `插件的这份备份没改成，里面可能还有密钥，请自己删掉它：${copies.join('、')}`

/**
 * @param {string} name @param {boolean} hasKeys whether anything was filled in for it @param {{ name: string, keys?: KeysGone }[]} done the computers that it went from
 * @returns {{ text: string, isAllGone: boolean }} `isAllGone`: nothing of ours has the key any more
 */
export function goneWords(name, hasKeys, done) {
  const all = done.flatMap(({ name: computer, keys }) => (keys ? [{ ...keys, computer }] : []))
  if (!hasKeys || all.length === 0) return { text: `${name} 移除了`, isAllGone: true }
  const left = all.flatMap(({ left: copies, computer }) => (copies ?? []).map((file) => (done.length > 1 ? `${computer} 的 ${file}` : file)))
  const silent = all.filter(({ left: copies }) => copies === null).map(({ computer }) => computer)
  const elsewhere = [...new Set(all.flatMap((one) => one.elsewhere))]
  const others = [...new Set(elsewhere.filter((file) => !isClaudes(file)).map(nameOf))]
  if (left.length > 0) return { text: `${name} 移除了。${copiesLeft(left)}。要紧的密钥请换一个。`, isAllGone: false }
  if (silent.length > 0) return { text: `${name} 移除了。${silent.join('、')} 上的小程序还是旧的，插件在那里留的备份里可能还有密钥，要紧的密钥请换一个。`, isAllGone: false }
  const where = all.every(({ from }) => from === 'orca') ? '密钥已经从 Orca 的列表里删掉' : '密钥已经从配置和插件的备份里删掉'
  const besides = elsewhere.length === 0 ? '' : others.length === 0 ? 'Claude 自己也会留备份，我们删不了，要紧的密钥请换一个。' : `${others.join('、')} 不是我们留的，里面还有，要紧的密钥请换一个。`
  return { text: `${name} 移除了。${where}。${besides}`, isAllGone: true }
}
