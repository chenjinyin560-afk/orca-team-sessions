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

const CHANGE_IT = '要紧的密钥请换一个'

/** @param {Gone[]} done @returns {string} */
function othersKeep(done) {
  const files = done.flatMap(({ keys }) => keys?.elsewhere ?? [])
  const others = [...new Set(files.filter((file) => !isClaudes(file)).map(nameOf))]
  return files.length === 0 ? '' : others.length === 0 ? 'Claude 自己也会留备份，我们删不了' : `${others.join('、')} 不是我们留的，里面还有`
}
/** Whose copies the key is in still, which we do not touch; '' where it was seen in none. @param {Gone[]} done of one server or of several */
export const othersKeepIt = (done) => (othersKeep(done) ? `${othersKeep(done)}，${CHANGE_IT}。` : '')

/** Where Claude has it still by another account of Orca's, and what takes it off there. @param {Gone[]} done @returns {{ words: string, command: string } | null} */
function inAccounts(done) {
  const having = done.filter(({ accounts = [] }) => accounts.length > 0)
  if (having.length === 0) return null
  const names = having.flatMap(({ accounts }) => accounts)
  // Without the scope, Claude asks for it where the project that one stands in has a server of the same name.
  const command = [...new Set(names)].map((name) => `claude mcp remove --scope user ${name}`)
  const where = done.length > 1 ? `${having.map(({ name }) => name).join('、')} 的 Orca` : 'Orca'
  return { words: `${where} 里另外 ${names.length} 个 Claude 账号也有一份，我们不动 Orca 的文件。不想留的话，在 Orca 里换到那个账号，开一个新终端，运行 ${command.join('、')}${names.length > 1 ? '，每个账号各做一次' : ''}`, command: command.join('\n') }
}

/**
 * One computer that it went from. `accounts`: its name there, once for each account of Orca's in whose settings of Claude it is still.
 * @typedef {{ name: string, keys?: KeysGone, accounts?: string[] }} Gone
 * @param {string} name @param {boolean} hasKeys whether anything was filled in for it @param {Gone[]} done
 * @returns {{ text: string, isAllGone: boolean, command?: string }} `isAllGone`: there is nothing left that somebody has to do; `command`: what they have to run
 */
export function goneWords(name, hasKeys, done) {
  const all = hasKeys ? done.flatMap(({ name: computer, keys }) => (keys ? [{ ...keys, computer }] : [])) : []
  const left = all.flatMap(({ left: copies, computer }) => (copies ?? []).map((file) => (done.length > 1 ? `${computer} 的 ${file}` : file)))
  const silent = all.filter(({ left: copies }) => copies === null).map(({ computer }) => computer)
  const accounts = inAccounts(done)
  const said = [`${name} 移除了`]
  let isToChange = false
  const add = (words, isKeyThere = true) => { said.push(words); isToChange ||= isKeyThere }
  if (left.length > 0) add(copiesLeft(left))
  else if (silent.length > 0) add(`${silent.join('、')} 上的小程序还是旧的，插件在那里留的备份里可能还有密钥`)
  else if (all.length > 0) {
    add(all.every(({ from }) => from === 'orca') ? '密钥已经从 Orca 的列表里删掉' : '密钥已经从配置和插件的备份里删掉', false)
    if (othersKeep(done)) add(othersKeep(done))
  }
  if (accounts) add(accounts.words, hasKeys)
  // Behind the path of a file it is a sentence of its own, so that nothing is taken for a part of that.
  if (isToChange) said.push(left.length > 0 && !accounts ? CHANGE_IT : `${said.pop()}，${CHANGE_IT}`)
  return { text: said.length > 1 ? `${said.join('。')}。` : said[0], isAllGone: left.length === 0 && silent.length === 0 && !accounts, ...(accounts && { command: accounts.command }) }
}
