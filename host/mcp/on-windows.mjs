/**
 * How a server is started on Windows. Programs like `npx` are scripts there, and start only by way of `cmd`, which reads
 * some signs in what follows as its own: what looks like a word to whoever reads the line can be a second command. One
 * with such a sign is neither started here nor written down for an agent to start, whatever anybody says to it.
 */
import { programOf } from './package-of.mjs'

/** @typedef {import('./card.mjs').McpServer} McpServer */
const BY_CMD = new Set(['npx', 'npm', 'pnpm', 'yarn', 'bunx', 'uvx', 'uv', 'pipx'])
const MEANS_MORE = /[&|<>^%!"\r\n]/

/** @param {McpServer} server */
export const startsByCmd = (server, platform = process.platform) => platform === 'win32' && 'command' in server && BY_CMD.has(programOf(server.command))
/** @param {McpServer} server @returns {boolean} whether it cannot be started here as it is written */
export const isUnfitHere = (server, platform = process.platform) => startsByCmd(server, platform) && 'command' in server && [server.command, ...server.args].some((word) => MEANS_MORE.test(word))
