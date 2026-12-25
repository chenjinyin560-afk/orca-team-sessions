/** Skills and cards of MCP servers for tests: made up, small, and each written in one place. */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { cardOf } from '../host/mcp/card.mjs'
import { packed } from '../host/skills/package.mjs'

/** Put together here, as hosts of repositories refuse what looks like a real one. */
export const KEY = ['ghp', 'Zq81xKw03LmVt7Rb52NcYd94HfGs6JpEaU1T'].join('_')
export const PRIVATE_KEY = ['-----BEGIN OPENSSH', 'PRIVATE KEY-----'].join(' ')

/** What stands in SKILL.md. @param {string} name @param {string} [body] @param {string} [head] more lines of its head */
export const main = (name, body = '一步一步照着做。', head = '') => `---\nname: ${name}\ndescription: ${name} 是做什么的\n${head}---\n\n${body}\n`

/**
 * The files of a skill, as this program has them. A name that ends with `!` is one that its folder allows to be run.
 * @param {Record<string, string>} files @returns {import('../host/skills/package.mjs').PackageFile[]}
 */
export const filesOf = (files) => Object.entries(files).map(([name, text]) => ({ path: name.replace(/!$/, ''), data: Buffer.from(text, 'utf8'), runs: /\.(?:sh|py|mjs)!?$/.test(name) || name.endsWith('!'), mayRun: name.endsWith('!') }))

/** What a computer sends the team server for a skill. @param {string} name @param {Record<string, string>} [files] besides SKILL.md, or in its place */
export const skillBody = (name, files = {}, more = {}) => ({ kind: 'skill', name, files: packed(filesOf({ 'SKILL.md': main(name), ...files })), ...more })

/** The same for an MCP server: started by a program, or at an address. @param {string} name @param {import('../host/mcp/card.mjs').McpServer} server as somebody has it here, with its keys */
export function serverBody(name, server, more = {}) {
  const { card } = cardOf(server)
  return { kind: 'mcp', name, about: `${name} 是做什么的`, card: { ...card, keys: card.keys.map((one) => ({ ...one, how: '找管理员要' })) }, ...more }
}

/** Puts a skill into a folder. @param {string} folder of the skill itself @param {Record<string, string>} files */
export function writeSkill(folder, files) {
  for (const { path: name, data, mayRun } of filesOf(files)) {
    const file = path.join(folder, ...name.split('/'))
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, data, { mode: mayRun ? 0o755 : 0o644 })
  }
}
