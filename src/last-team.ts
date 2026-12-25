/**
 * Which team somebody was in last on this computer. It is noted beside what else stays when the plugin is uninstalled, in
 * their home folder: what Orca keeps for a plugin is gone then, and whoever installs it again would stand before empty
 * fields. Nothing in it lets anybody in; it is the address, their name, and who can help them back.
 */
import { homedir } from 'node:os'
import path from 'node:path'
import type { ServerLink } from '../host/link.mjs'
import { wentWrong } from '../host/reports/why.mjs'
import { readState, savePrivately } from '../host/state-file.mjs'
import type { Colleague, LastTeam, Status } from './protocol'

const inFolder = (name: string) => path.join(homedir(), '.orca-team-sessions', name)
const FILE = 'team.json'
/** What the program on this computer notes: from before there was the file above, the server alone stands here. */
const BEFORE = 'desktop.json'

type Log = (line: string) => void
/** What was written last, and where. */
let written = ''

/**
 * Notes it anew each time that the server is there: who is an administrator, and which computers there are, changes. `hostId`: what
 * the server calls this computer. `isBeingConnected`: it has not said that yet, and may count this one among them already: so
 * none are noted until it has, rather than this one as another one of theirs.
 */
export async function noteTeam(link: ServerLink, { server, me, hostId, isBeingConnected }: { server: string; me: NonNullable<Status['me']>; hostId: string | null; isBeingConnected: boolean }, log: Log): Promise<void> {
  try {
    const [people, hosts] = await Promise.all([link.call('GET', '/api/users') as Promise<Colleague[]>, link.call('GET', '/api/hosts') as Promise<{ id: string; name: string; place: string }[]>])
    const team: LastTeam = {
      server, name: me.name, isAdmin: me.isAdmin,
      // An older server does not say who is one.
      admins: people.some(({ isAdmin }) => isAdmin !== undefined) ? people.filter(({ id, isAdmin }) => isAdmin && id !== me.id).map(({ name }) => name) : null,
      others: isBeingConnected ? [] : hosts.filter(({ id, place }) => place === 'local' && id !== hostId).map(({ name }) => name)
    }
    const [file, text] = [inFolder(FILE), JSON.stringify(team)]
    if (`${file} ${text}` === written) return
    await savePrivately(file, text)
    written = `${file} ${text}`
  } catch (error) {
    wentWrong(log, '没能记下现在在哪个团队', error)
  }
}

/** Whatever stands in the file: somebody may have changed it by hand. */
export async function lastTeam(log: Log): Promise<LastTeam | null> {
  const read = (name: string) => readState(inFolder(name), log).catch(() => ({})) as Promise<Partial<Record<keyof LastTeam, unknown>>>
  const { server, name, isAdmin, admins, others } = await read(FILE)
  const names = (value: unknown) => (Array.isArray(value) ? value.filter((one) => typeof one === 'string') : null)
  if (typeof server === 'string') return { server, name: typeof name === 'string' ? name : '', isAdmin: isAdmin === true, admins: names(admins), others: names(others) ?? [] }
  const before = await read(BEFORE)
  return typeof before.server === 'string' ? { server: before.server, name: '', isAdmin: false, admins: null, others: [] } : null
}
