/** What the panel hears of a second copy of this plugin in the same Orca, and what it can have done about it. */
import type { Answer } from '../protocol'

/** `version`: '' where Orca does not say. `from`: how it was installed, from a folder as a package that was unpacked, or from an address. `isConnected`: it has a login of its own, and brings this computer's sessions to that team. `onlyReads`: it has one, of somebody who joined without connecting this computer. */
export type OtherCopy = { version: string; from: 'folder' | 'address'; isConnected: boolean; onlyReads?: true }

declare module 'orca' {
  interface PluginRequests {
    /** null: there is only this one, or Orca does not say. */
    'copies.other': { output: Answer<OtherCopy | null> }
    'copies.showOther': { output: Answer<null> }
    /** It is turned off in Orca, as in its settings, with all that it has kept. This one ends with that, and answers nothing any more. */
    'copies.turnOff': { input: { which: 'this' | 'other' }; output: Answer<null> }
  }
}
