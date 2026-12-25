/**
 * Two copies of this plugin in one Orca. It calls a plugin after where it comes from, so that one from an unpacked folder and
 * one from an address are two: each has a panel under the same name, a worker, and a place for its login that the other
 * cannot read, as Orca seals it. So nobody but its owner can take a login from the one to the other. What can be done from
 * here is to say that there are two, to show the other one, and to turn one of them off.
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { orcaFolders } from '../../host/agent-homes.mjs'
import { listIn, recordIn, textIn } from '../unknown'
import { askOrca } from '../orca-command'
import { askRuntime } from '../orca-runtime'
import { PANEL } from '../show-panel'
import { LOGIN, UNCONNECTED } from '../team'
import { changing, reading } from '../worker/answers'
import { done, type Parts } from '../worker/parts'
import type { OtherCopy } from './protocol'

const LIMIT = 5_000
/** How what Orca calls a copy ends: with the id in the manifest. */
const ENDS = '.team-sessions'
/** Those that are turned on, whether their worker has been needed yet or not. */
const IS_ON = ['running', 'restarting', 'idle']

type Copies = { mine: string; other: { key: string; about: OtherCopy } | null }

/** What Orca calls this one: that is the name of the folder in which it keeps the plugin. '' for one that is being developed, which runs from wherever it lies. */
const nameFrom = (url: string): string => /[\\/]plugins[\\/]([\w-]+\.team-sessions)[\\/]/.exec(fileURLToPath(url))?.[1] ?? ''

const listed = async () => listIn(await askRuntime('plugins.list', undefined, LIMIT)).map(recordIn).filter(({ pluginKey }) => textIn(pluginKey).endsWith(ENDS))

/** From which address this one was installed, with its version where that is a beta: from the address alone Orca takes the newest release. '' where it came from a package. */
export async function addressOfThis(here = import.meta.url): Promise<string> {
  const mine = (await listed()).find(({ pluginKey }) => pluginKey === nameFrom(here))
  const [url, version] = [textIn(recordIn(mine?.source).url), textIn(mine?.version)]
  return url && version.includes('-beta') ? `${url}#v${version}` : url
}

/** Which version of the plugin runs here, as Orca has it; '' for one that is being developed. */
export const versionOfThis = async (here = import.meta.url): Promise<string> => textIn((await listed()).find(({ pluginKey }) => pluginKey === nameFrom(here))?.version)

/** @param here where this file is @returns null where it cannot be told which of them this one is: nobody is told anything then */
export async function copiesOf(here = import.meta.url): Promise<Copies | null> {
  const mine = nameFrom(here)
  if (!mine) return null
  const all = await listed()
  if (!all.some(({ pluginKey }) => pluginKey === mine)) return null
  // Whoever develops it knows that there are two.
  const other = all.find(({ pluginKey, isDev, status }) => pluginKey !== mine && isDev !== true && IS_ON.includes(textIn(status)))
  if (!other) return { mine, other: null }
  const key = textIn(other.pluginKey)
  return { mine, other: { key, about: { version: textIn(other.version), from: recordIn(other.source).kind === 'local-path' ? 'folder' : 'address', ...await loginOf(key) } } }
}

/** Whether it is in a team, and whether it connects this computer: by the name alone under which a copy keeps its login (see `keyFor` in team.ts), in either of the two files that Orca has for it: what stands there under that name is not looked at. */
async function loginOf(key: string): Promise<Pick<OtherCopy, 'isConnected' | 'onlyReads'>> {
  const namesIn = async (file: string, isSealed: boolean): Promise<string[]> => {
    const all = await readFile(file, 'utf8').then((text) => recordIn(JSON.parse(text))).catch(() => ({})) // not there, or not whole
    return Object.keys(isSealed ? recordIn(recordIn(all).ciphertexts) : all)
  }
  const files = orcaFolders().map((folder) => path.join(folder, 'plugins-data', key))
  const names = await Promise.all(files.flatMap((folder) => [namesIn(path.join(folder, 'storage.json'), false), namesIn(path.join(folder, 'secrets.json.enc'), true)]))
  const isConnected = names.flat().includes(LOGIN)
  return { isConnected, ...(!isConnected && names.flat().includes(UNCONNECTED) && { onlyReads: true }) }
}

export function answerCopies({ orca }: Parts, here?: string): void {
  const other = async () => {
    const found = (await copiesOf(here))?.other
    if (!found) throw new Error('Orca 里现在没有另一份团队会话了')
    return found.key
  }
  orca.panels.handle('copies.other', reading(async () => (await copiesOf(here))?.other?.about ?? null))
  orca.panels.handle('copies.showOther', changing(async () => done(askOrca('plugin', 'open', await other(), '--panel', PANEL))))
  orca.panels.handle('copies.turnOff', changing(async ({ which }) => {
    const name = which === 'this' ? (await copiesOf(here))?.mine : await other()
    if (!name) throw new Error('Orca 没有说这一份叫什么')
    return done(askOrca('plugin', 'disable', name))
  }))
}
