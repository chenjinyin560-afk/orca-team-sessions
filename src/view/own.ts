/** 我的 besides the lists of the computers: what was read of older sessions since, and how much of each place is in sight. */
import type { Failure } from '../protocol'

/**
 * The sessions of a computer from before those that its list has, as far back as they were asked for. `since`: how far
 * back that is, and null once there are none before it; not there while none were asked for. `failure`: why it did not say more.
 * `asked`: it is being asked for more; `late`, when that takes so long that the others go on without it.
 */
export type Older = { keys: string[]; since?: number | null; failure: Failure | null; asked?: 'now' | 'late' }
export const NONE_OLDER: Older = { keys: [], failure: null }

export type OwnState = {
  /** What is in the box, once something was typed there; the rows are narrowed down by it once the typing stops. */
  typed: string | null
  /** By the place of the computer. `reading`: more of them are being asked for, of whichever that is waited for. */
  older: Record<string, Older>
  reading: boolean
  /** How far back the list went while one computer did not say what it has there, null for all the way: it is not made shorter again when that one does. Not there when none was passed over. */
  end?: number | null
  /** This person said that it need not be looked any further. */
  isStopped: boolean
  /** By `OwnPlace.id`: how many more rows of it than at first, see `rowsOf`. */
  rows: Record<string, number>
}
export const initialOwn = (): OwnState => ({ typed: null, older: {}, reading: false, isStopped: false, rows: {} })
