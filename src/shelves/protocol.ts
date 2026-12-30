/** What goes over the line between the panel and the worker about the groups that this person puts the team's sessions into, and what they call one; see `server/shelves/`. `session`: by what the server calls it. */
import type { Answer, Shelf } from '../protocol'

declare module 'orca' {
  interface PluginRequests {
    /** `session`: the first that is in it. */
    'shelves.make': { input: { name: string; session?: string }; output: Answer<Shelf> }
    'shelves.name': { input: { id: string; name: string }; output: Answer<null> }
    /** All of them, the first one on top. */
    'shelves.order': { input: { ids: string[] }; output: Answer<null> }
    /** The sessions in it are in none then. */
    'shelves.remove': { input: { id: string }; output: Answer<null> }
    /** `shelf`: null takes it out of the one that it is in. */
    'shelves.put': { input: { session: string; shelf: string | null }; output: Answer<null> }
    /** `note`: '' has it called what its owner calls it. */
    'shelves.note': { input: { session: string; note: string }; output: Answer<null> }
  }
}
