/**
 * Of one's own sessions on this computer, those that Orca cannot open, though it could one of that agent: known before anybody
 * presses. Most agents are started in their folder, wherever that is. The others go on in a workspace of that folder alone.
 */
import { isStartedInFolder } from './agents'
import type { ListedSession } from './protocol'
import { isTooMuch } from './session-place'
import { COMPUTER } from './session-starter'

export async function withNoWay(rows: ListedSession[], computer: Pick<typeof COMPUTER, 'hasFolder' | 'isMounted'> = COMPUTER): Promise<ListedSession[]> {
  const known = new Map<string, Promise<ListedSession['noWay']>>()
  const whyNot = async (folder: string) => (!await computer.hasFolder(folder) ? 'gone' : await isTooMuch(folder, computer) ? 'whole' : undefined)
  return Promise.all(rows.map(async (row) => {
    const folder = row.workspace === null && !isStartedInFolder(row.agent.kind) ? row.space?.folder : undefined
    if (!folder) return row
    if (!known.has(folder)) known.set(folder, whyNot(folder))
    const noWay = await known.get(folder)
    return noWay ? { ...row, noWay } : row
  }))
}
