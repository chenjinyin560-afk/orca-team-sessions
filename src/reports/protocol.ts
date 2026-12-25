/** What the panel tells the worker of what went wrong in it. The worker takes out whatever is not to leave this computer: see `Reports` in host/reports/reports.mjs. */
import type { CODES } from '../../host/reports/codes.mjs'
import type { Step } from '../../host/reports/steps.mjs'
import type { Answer } from '../protocol'

export type { Step }
export type Code = keyof typeof CODES
export type Level = 'error' | 'warn' | 'info'
/** `text`: in one sentence. `ms`: how long it took, where that is what is wrong. `trail`: what was done before it. */
export type Noted = { code: Code; level: Level; text: string; at: number; stack?: string; times?: number; ms?: number; trail?: Step[] }

declare module 'orca' {
  interface PluginRequests {
    /** Nobody waits for it, and nothing in the panel changes by it. */
    'reports.note': { input: Noted; output: Answer<null> }
  }
}
