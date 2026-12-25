/** What the panel hears of this person's computers besides the list of them: what else could be connected, and how connecting one goes. */
import type { Answer } from '../protocol'

/**
 * A computer that Orca reaches, or could: over SSH, or a WSL on this one. `online`: it is connected to the team already.
 * `hostId`: what the server calls it, once it was connected. `needsFolder`: it can be connected once a folder there is open in Orca, which only Orca's own window can do.
 */
export type Reachable = { place: string; hostId: string | null; name: string; kind: 'ssh' | 'wsl'; online: boolean; needsFolder: boolean; usedBy: string | null }

/** How far connecting one is: a terminal is opened there, the small program is loaded and begun, and it finds the team server. */
export const STEPS = ['opening', 'loading', 'joining'] as const
/** `asking`: before the program is begun, somebody has to confirm that in the terminal there, as the plugin does not know it. */
export type ConnectStep = typeof STEPS[number] | 'asking'

declare module 'orca' {
  interface PluginRequests {
    'computers.reachable': { output: Answer<Reachable[]> }
    /** An empty `name`: it goes by its own again. */
    'computers.rename': { input: { hostId: string; name: string }; output: Answer<null> }
  }
}
