/** What goes over the line between the panel and the worker about the colleagues' sessions on the left of Orca. */
import type { Answer } from '../protocol'

/** `on`: they stand there. `coming`: Orca has them in its list, and its window has not looked yet. `off`: this person never asked for it, or took it away. `trouble`: `why` says what is wrong; `isLeftover`: they took it away, and Orca still has the empty machine; `isRead`: they closed the line that says it. `isDeclined`: this person said no to it once, and is not asked again. */
export type OrcaSide = { state: 'on' | 'coming' | 'off' | 'trouble'; why?: string; isLeftover?: true; isRead?: true; isDeclined?: true }

declare module 'orca' {
  interface PluginRequests {
    'orca-side.shown': { input: void; output: Answer<OrcaSide> }
    'orca-side.show': { input: void; output: Answer<OrcaSide> }
    /** They have read this `why`: nothing else changes by it. */
    'orca-side.read': { input: { why: string }; output: Answer<OrcaSide> }
    /** Also where it does not stand there: this person does not want it. */
    'orca-side.takeAway': { input: void; output: Answer<OrcaSide> }
  }
}
