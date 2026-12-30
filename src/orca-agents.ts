/**
 * Where Orca has the sessions that are open in it on this computer. On Windows nothing else tells that: a process there
 * does not show what it was started with. Orca's status scripts tell Orca, and it tells the plugin.
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaWorkerApi } from 'orca/worker'
import { chatOf, type Place } from '../host/live-session.mjs'
import { placeOf } from './places'
import type { SessionState, Unreachable } from './protocol'

/** Orca hears of a session a moment after Claude Code opened it. */
const HEARS_WITHIN = 5_000
/** As many as Orca gives of a workspace at most, and it does not say when there are more. */
const MOST = 50
/** Asking goes through every workspace. For this long a session that was there is taken to be there still, where nothing is typed. */
const GOOD_FOR = 10_000

/** By session, the terminals that Orca has it in; null stands for a place without one, which a chat is. */
type Listed = { places: Map<string, Set<string | null>>; isWhole: boolean }

export class OrcaAgents {
  readonly #orca: OrcaWorkerApi
  #last: { at: number; listed: Listed } | null = null
  #asking: Promise<Listed> | null = null

  constructor(orca: OrcaWorkerApi) {
    this.#orca = orca
  }

  /** Where Orca has a session that is open now. Neither a chat nor a terminal: it knows of none, or of more than one. */
  async whereIs(sessionId: string): Promise<Place> {
    const command = orcaCommand()
    if (!command) return {}
    const find = async () => [...(await this.#list()).places.get(sessionId) ?? []]
    let found = await find()
    for (const end = Date.now() + HEARS_WITHIN; found.length === 0 && Date.now() < end; found = await find()) await sleep(500)
    if (found.length !== 1) return { ...command, isSeveral: found.length > 1 }
    const [terminal] = found
    if (terminal) return { ...command, terminal }
    const chat = await chatOf(command, sessionId)
    return { ...command, ...(chat && { chat }) }
  }

  /** Which of these sessions are open, but not in one place in Orca. None, when it cannot be asked; and of one that starts, it hears in a moment. */
  async unreachable(sessions: { id: string; state: SessionState }[]): Promise<Map<string, Unreachable>> {
    const open = sessions.filter(({ state }) => state !== 'closed' && state !== 'starting').map(({ id }) => id)
    if (open.length === 0) return new Map()
    const among = ({ places, isWhole }: Listed) => new Map(open.flatMap((id): [string, Unreachable][] => {
      const count = places.get(id)?.size ?? 0
      if (count > 1) return [[id, 'several']]
      return count === 0 && isWhole ? [[id, 'outside']] : []
    }))
    if (this.#last && Date.now() - this.#last.at < GOOD_FOR && among(this.#last.listed).size === 0) return new Map()
    return this.#list().then(among, () => new Map())
  }

  /** Whoever asks while it is being asked gets the same answer. */
  #list(): Promise<Listed> {
    this.#asking ??= this.#ask().finally(() => {
      this.#asking = null
    })
    return this.#asking
  }

  async #ask(): Promise<Listed> {
    const { workspaces, truncated } = await this.#orca.host.call('workspace.list')
    const here = workspaces.filter((one) => placeOf(one) === 'local')
    const answers = await Promise.all(here.map(({ id }) => this.#orca.host.call('agents.list', { workspaceId: id }).then(({ agents }) => agents, () => null)))
    const places: Listed['places'] = new Map()
    for (const { sessionId, terminalId } of answers.flatMap((agents) => agents ?? [])) {
      if (sessionId) places.set(sessionId, (places.get(sessionId) ?? new Set()).add(terminalId))
    }
    const listed = { places, isWhole: !truncated && answers.every((agents) => agents !== null && agents.length < MOST) }
    this.#last = { at: Date.now(), listed }
    return listed
  }
}

/**
 * Orca's command as this program finds it on Windows. It is an .exe that comes with the app, whether or not Orca put its
 * folder on the PATH. Orca tells its plugins where the app is, or runs them with the app itself; and which profile it
 * runs with, or else the command looks into the usual one, for which it needs a variable that Orca hands on since 1.4.280.
 * In neither place, there is none. It is not looked for by its name: that could find `orca.cmd`, and `cmd.exe` would read
 * a teammate's words as part of a command.
 */
function orcaCommand(): Pick<Place, 'orca' | 'env'> | null {
  const { ORCA_APP_RESOURCES_PATH: resources, ORCA_USER_DATA_PATH: profile, APPDATA = path.join(homedir(), 'AppData', 'Roaming') } = process.env
  const folders = [resources, path.join(path.dirname(process.execPath), 'resources')].filter((folder) => folder !== undefined)
  const orca = folders.map((folder) => path.join(folder, 'bin', 'orca.exe')).find((file) => existsSync(file))
  return orca ? { orca, env: { APPDATA, ...(profile && { ORCA_USER_DATA_PATH: profile }) } } : null
}
