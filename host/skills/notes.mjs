/**
 * What this computer remembers of the skills and MCP servers that were installed from the team: which one, whose, which
 * version, and what was put where. It stands in a file of this program's own and never in the skill, which would be
 * another one then. Only what is written here is ever changed or taken away by the plugin; everything else on this
 * computer is its owner's.
 */
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { readState, saveState } from '../state-file.mjs'

/** This program's own folder: what is taken away is moved into one below it, and never deleted. */
export const ownFolder = (home = homedir()) => path.join(home, '.orca-team-sessions')

/**
 * For whom something is put where, on one computer. `agents`: all that are there, or these. `where`: for all projects, or
 * in the folder of one; `git` says of that one whether its owner keeps it to themselves (`mine`: Git does not see it),
 * or commits it for everybody who has the code (`code`), or whether there is no Git (`none`).
 * @typedef {{ agents: 'all' | string[], where: 'everywhere' | { folder: string, name: string, git: 'mine' | 'code' | 'none' } }} How
 * One place where a skill was put. `way`: the files themselves, a link to those, or a copy of them.
 * @typedef {{ folder: string, way: 'original' | 'link' | 'copy', agent: string | null }} Put
 */
/**
 * One installation: the same skill can be there for all projects and in one of them as well, each with a line of its own.
 * `key` is that of the line. `id`: what the team server at `server` calls the skill, and `shared` the fingerprint that it
 * has there. `name`: its folder here, which can be another one than it has in the team; `fingerprint`: of what was put
 * there, to see whether somebody changed it since. `leftAt`: a newer version that its owner does not want; the next one
 * after it is told of again.
 * @typedef {{ key: string, id: string, server: string, name: string, by: { id: string, name: string }, version: number, shared: string, fingerprint: string, at: number, how: How, puts: Put[], leftAt?: number }} Installed
 * `way`: it is in Orca's own list, as `inOrca` there; or in these files of the agents; or somebody pasted it themselves, so
 * that nothing here can take it away. `start`: all that decides what it does here, as this person agreed to it. `inOrcaIs`:
 * the mark of what was put into Orca's list, see `outOfOrca` in src/skills/servers-here.ts. `aside`: where that lies which this person had under its name before. `keys`: the names of what was filled in, never what that was.
 * @typedef {{ key: string, id: string, server: string, name: string, by: { id: string, name: string }, version: number, fingerprint: string, start: string, at: number, keys: string[], how: How,
 *   way: 'orca' | 'files' | 'paste', inOrca?: string, inOrcaIs?: string, files?: import('../mcp/agent-files.mjs').AgentFile[], leftAt?: number, aside?: string }} InstalledServer
 * What was taken away or replaced at one moment: where each part lies now, and what was noted of it, for putting it back.
 * @typedef {{ at: number, name: string, was: Installed | null, parts: { from: string, to: string }[] }} Moved
 * `tried`: how it went the last time that somebody had an MCP server started, by its key: another command is another key.
 * `lastChange`: the last change to folders that came to its end, see undo.mjs.
 * `agreed`: the team servers of which this person takes what is for everybody. `news`: what was done by itself, until it was read.
 * `computer`: what this one calls itself towards the team server. `settled`: the lines of which their owner has said that
 * they are no passwords. `taken`: what was taken back, as it stands in the list until it was read.
 * @typedef {{ computer: string, installed: Installed[], servers: InstalledServer[], settled: string[], moved: Moved[],
 *   taken: { id: string, kind: 'skill' | 'mcp', name: string, about: string, by: string, why: string, at: number, to: string }[], counted: Record<string, number>, untold: { id: string, day: number, count: number }[], agreed: string[], tried: Record<string, { at: number, text: string, isGood: boolean }>, news: { id: string, text: string, at: number }[], lastChange: string }} Notes
 */

const MOST_SETTLED = 2_000

export class SkillNotes {
  #file
  #log
  #last = Promise.resolve()

  /** @param {string} file @param {(line: string) => void} log */
  constructor(file, log) {
    this.#file = file
    this.#log = log
  }

  /** @returns {Promise<Notes>} */
  async read() {
    const { computer, installed = [], servers = [], settled = [], moved = [], taken = [], counted = {}, untold = [], agreed = [], tried = {}, news = [], lastChange = '' } = await readState(this.#file, this.#log)
    return { computer: computer ?? '', installed, servers, settled, moved, taken, counted, untold, agreed, tried, news, lastChange }
  }

  /**
   * One change after the other, each made to what the file says then: another Orca on this computer has the same file.
   * @template T
   * @param {(notes: Notes) => T | Promise<T>} change
   * @returns {Promise<T>}
   */
  change(change) {
    return this.inTurn(async ({ read, save }) => {
      const notes = await read()
      const result = await change(notes)
      await save(notes)
      return result
    })
  }

  /**
   * For a change that is more than one to the notes, see undo.mjs: while it goes on, nobody else changes them.
   * @template T
   * @param {(turn: { read: () => Promise<Notes>, save: (notes: Notes) => Promise<void> }) => Promise<T>} work
   * @returns {Promise<T>}
   */
  inTurn(work) {
    const made = this.#last.then(() => work({
      read: async () => {
        const notes = await this.read()
        notes.computer ||= randomUUID()
        return notes
      },
      save: (notes) => saveState(this.#file, { ...notes, settled: notes.settled.slice(-MOST_SETTLED) })
    }))
    this.#last = made.then(() => {}, () => {})
    return made
  }

  /** What this computer is called, given to it the first time that somebody asks. */
  async computer() {
    return (await this.read()).computer || this.change(({ computer }) => computer)
  }
}
