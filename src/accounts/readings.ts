/**
 * How much of each account was used over the last days. Orca notes that for its own drawing of it, in a file that is
 * nobody else's business (usage-readings-types.ts in its source): so whatever is not as expected there counts as nothing
 * noted, and all that comes of it is that no time is estimated.
 */
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { orcaFolders } from '../../host/agent-homes.mjs'
import type { Point } from './forecast'
import { listIn, numberIn, recordIn } from './unknown'

const FILE = 'orca-usage-readings.json'
/** Orca itself reads none that is larger than half of this. */
const MOST = 4 * 1024 * 1024

/** What was noted of one account and span, the oldest first. `provider`, `account`, `key`: in Orca's words. */
export type Readings = (provider: string, account: string, key: string) => Point[]

export async function readings(): Promise<Readings> {
  const series = await noted()
  return (provider, account, key) => {
    const name = ['local', provider, account, key].map((part) => part.replaceAll('|', '_')).join('|')
    return listIn(recordIn(series[name]).points).flatMap((point) => {
      const [at, used, resetsAt] = listIn(point).map(numberIn)
      return at && used !== null && used !== undefined ? [{ at: at * 1000, used, resetsAt: resetsAt ? resetsAt * 1000 : null }] : []
    }).sort((one, other) => one.at - other.at)
  }
}

async function noted(): Promise<Record<string, unknown>> {
  for (const folder of orcaFolders()) {
    const file = path.join(folder, FILE)
    try {
      if ((await stat(file)).size > MOST) continue
      const { version, series } = recordIn(JSON.parse(await readFile(file, 'utf8')))
      if (version === 1) return recordIn(series)
    } catch { /* there is none here, or it is just being written: another folder may have it, and there is a next time */ }
  }
  return {}
}
