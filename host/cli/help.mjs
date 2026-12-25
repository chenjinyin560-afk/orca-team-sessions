/** What `team --help` says: one screen for all of it, one for each part, and a few lines for a command. The same wherever it is asked for. */
import { TEAM } from './place.mjs'

/** The width of Chinese signs in a terminal is two. */
const width = (text) => [...text].reduce((sum, sign) => sum + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/.test(sign) ? 2 : 1), 0)
const padded = (text, to) => text + ' '.repeat(Math.max(1, to - width(text)))
const table = (rows) => {
  const to = Math.min(46, Math.max(...rows.map(([left]) => width(left))) + 2)
  return rows.map(([left, right]) => (width(left) >= to ? `  ${left}\n  ${' '.repeat(to)}${right}` : `  ${padded(left, to)}${right}`))
}

/** On Windows a command goes through cmd.exe, which takes `%…%` for a variable and ends at a new line: there, words of any length come from a file, and nothing else is shown. */
const onlyFile = process.platform === 'win32'
const argsOf = ({ args, takesText }) => (onlyFile && takesText ? args?.replace(/"[^"]*"(\]?)$/, '--file <路径>$1') : args)
const examplesOf = ({ examples, takesText }) => (onlyFile && takesText ? examples.filter((one) => one.includes('--file')) : examples)

const DOES = { reads: '只读，不改任何东西。', drafts: '先放成草稿，等他点了才发出去。', here: '只改他自己这边的东西。' }
const RULES = [
  '以他的名义发出去的（评论、改状态、开单、群消息）都先成草稿，他在 Orca 里点了才发；不要自己绕过去发。',
  `不写单号，就是这个会话正在修的那张。要写的话先存成 UTF-8 文件，用 --file <路径>${onlyFile ? '；不要直接写在命令里，会被改掉' : '，或者用管道和 -；写在命令里的，前面加 -- 就一字不改'}。`,
  '任何命令加 --help 看用法，加 --json 拿数据。'
]

const nameOf = (part, command) => ['team', part.name, command.name].filter(Boolean).join(' ')
const callOf = (part, command) => [nameOf(part, command), argsOf(command)].filter(Boolean).join(' ')

/** @param {import('./part.mjs').Part[]} parts */
export function helpForAll(parts) {
  return [
    'team：替他用“团队会话”（飞书缺陷、同事的会话、知识、技能、群消息）。', `命令的全名是 ${TEAM}，下面写成 team。`, '',
    ...table(parts.map((part) => [`team ${part.name}`, `${part.about}：${part.commands.map(({ name }) => name).filter(Boolean).join(' ') || '直接用'}`])), '',
    ...RULES
  ].join('\n')
}

/** @param {import('./part.mjs').Part} part */
export function helpForPart(part) {
  return [`team ${part.name}：${part.about}`, '', ...table(part.commands.map((command) => [callOf(part, command), command.use])), '', `例如：${examplesOf(part.commands[0])[0]}`, `细节：team ${part.name} <命令> --help`].join('\n')
}

/** @param {import('./part.mjs').Part} part @param {import('./part.mjs').Command} command */
export function helpForCommand(part, command) {
  const options = Object.entries(command.options ?? {}).map(([name, about]) => {
    const [, value = '', does = about] = /^(<[^>]+>)\s*([\s\S]*)$/.exec(about) ?? []
    return [`--${name}${value && ` ${value}`}`, does.replace(/…$/, '（可以写几次）')]
  })
  return [
    callOf(part, command), `  ${command.use}${DOES[command.does]}`,
    ...(options.length > 0 ? ['', ...table(options)] : []),
    ...(command.notes?.length ? ['', ...command.notes.map((note) => `  ${note}`)] : []),
    '', '例如：', ...examplesOf(command).map((example) => `  ${example}`)
  ].join('\n')
}

/** @param {import('./part.mjs').Part[]} parts */
export const helpAsData = (parts) => parts.map(({ name, about, commands }) => ({
  name, about, commands: commands.map((command) => ({ call: ['team', name, command.name, argsOf(command)].filter(Boolean).join(' '), use: command.use, does: command.does, options: command.options ?? {}, examples: examplesOf(command) }))
}))
