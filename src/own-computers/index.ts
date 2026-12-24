/** This person's computers, at the worker: which could be connected, and what they call them. The list itself, and connecting one, are in computers.ts. */
import { changing, reading } from '../worker/answers'
import { done, type Parts } from '../worker/parts'
import { rename } from './about'
import { knownToOrca } from './known'
import type { Reachable } from './protocol'
import { isWsl } from './wsl'

export function answerOwnComputers({ orca, team, computers }: Parts): void {
  orca.panels.handle('computers.reachable', reading(async () => {
    const [listed, known] = await Promise.all([computers.list(), knownToOrca((line) => orca.log(line))])
    const names = new Map(known.map(({ place, name }) => [place, name]))
    const reached = listed.flatMap(({ place, name, online, needsFolder = false, usedBy = null, hostId }): Reachable[] => {
      const kind = isWsl(place) ? 'wsl' : place.startsWith('ssh:') ? 'ssh' : null
      // One that has told its name has it; else Orca's name for it says more than ours.
      return kind ? [{ place, hostId, kind, online, usedBy, needsFolder, name: hostId ? name : names.get(place) ?? name }] : []
    })
    const others = known.filter(({ place }) => !reached.some((one) => one.place === place))
    return [...reached, ...others.map((one): Reachable => ({ ...one, hostId: null, online: false, needsFolder: one.kind === 'ssh', usedBy: null }))]
  }))
  orca.panels.handle('computers.rename', changing(({ hostId, name }) => done(rename(team, hostId, name))))
}
