/**
 * What this computer does for the pages beside 会话, each in a folder of its own, one line each. The program for computers
 * behind SSH and in WSL is made of all files in `host/`: what is here runs there, too, with nothing but Node.
 */
import { cli } from './cli/block.mjs'
import { feishu } from './feishu/index.mjs'
import { knowledge } from './knowledge/index.mjs'
import { wentWrong } from './reports/why.mjs'
import { sessionFiles } from './session-files/index.mjs'
import { sideActs } from './side-acts/index.mjs'
import { skills } from './skills/index.mjs'

/**
 * @typedef {object} HostNeeds
 * @property {import('./link.mjs').ServerLink} link to the team server, as this computer
 * @property {() => string | null} hostId what the server calls this computer; null until it is connected
 * @property {string} place what its owner's Orca calls it: `local`, `ssh:…`, `wsl:…`
 * @property {string | null} [orca] of a computer without an Orca of its own, the one that connected it, as src/cli/orca-name.ts calls it; null where that is not known
 * @property {string} folder where this program keeps what it has to remember: a file of its own there, called after the block
 * @property {(sessionId: string) => string | null} sharedIdOf what the server calls a session of this computer; null for one that it does not have
 * @property {import('./own-here.mjs').OwnHere} ownHere what was said in the sessions of this computer
 * @property {(sessionId: string) => Promise<object[]>} conversationOf all that is said in a session of this computer, as it stands here, with nothing taken out
 * @property {import('./live-session.mjs').Chats} [chats] the chats of the Orca on this computer; none where only a program of this one runs
 * @property {(line: string) => void} log never anything secret
 */
/**
 * @typedef {object} HostBegun
 * @property {Record<string, (params: any, callId: string) => unknown>} [methods] what this computer is asked for, by names that begin with that of the block, as `skills.list`; its owner's panel gets there with `team.ask(hostId, 'skills.list', params)` if the server's block has the name among its `ownerCalls`
 * @property {(signal: AbortSignal) => Promise<unknown>} [run] what goes on by itself while this computer is connected to a team, until `signal` aborts
 * @property {(type: string, data: any) => void} [hear] what the server sent to this computer under a name that begins with that of the block
 */
/** @typedef {{ name: string, create(needs: HostNeeds): HostBegun }} HostBlock */

/** @type {HostBlock[]} */
const BLOCKS = [feishu, knowledge, skills, cli, sessionFiles, sideActs]

/** @param {HostNeeds} needs */
export function hostBlocks(needs) {
  const begun = BLOCKS.map(({ name, create }) => ({ name, ...create(needs) }))
  return {
    methods: Object.assign({}, ...begun.map(({ methods }) => methods)),
    /** One that ends with an error does not end the others, nor the program. */
    run: (signal) => Promise.all(begun.map(({ name, run }) => run?.(signal).catch((error) => wentWrong(needs.log, name, error)))),
    hear: (type, data) => begun.find(({ name }) => type.startsWith(`${name}.`))?.hear?.(type, data)
  }
}
