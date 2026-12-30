/**
 * What is told to the team's server when something goes wrong, by its short name: all there are, in one place. Two words,
 * of small letters, digits and hyphens; the server takes any name that looks like it, so a new one needs nothing there.
 */
export const CODES = {
  'panel.draw': '面板画不出来',
  'panel.uncaught': '面板里没有接住的错',
  'panel.slow': '面板等了很久',
  'worker.uncaught': '后台程序里没有接住的错',
  'program.uncaught': '小程序里没有接住的错',
  'worker.answer': '后台程序没有做成面板要的事',
  'worker.job': '后台程序没有做成一件事',
  'link.lost': '和团队服务器断开了',
  'link.back': '又连上团队服务器了',
  'link.slow': '团队服务器答得很慢',
  'say.failed': '话没有送进会话',
  'say.unsure': '不确定话送进会话没有',
  'feishu.read': '飞书项目没有读到',
  'feishu.tool': '飞书项目的命令行工具用不了',
  'skills.install': '技能没有装上',
  'mcp.install': 'MCP 没有装上',
  'env.now': '这台电脑上各是哪一版',
  /** A line of the log that has no name of its own yet. */
  'log.line': '日志里的一行'
}
