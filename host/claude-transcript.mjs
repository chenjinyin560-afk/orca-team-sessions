/** Follows a Claude Code session file for the server's copy of the session: what each new record means for that. */
import { SignIns } from './account-files.mjs'
import { CLAUDE } from './agents.mjs'
import { ConversationReader } from './conversation.mjs'
import { FileFollower, modeNotedIn, parse } from './files.mjs'
import { retryIn } from './retrying.mjs'

/**
 * What one record means for the server's copy of a session, whichever agent wrote it. Most mean only one of these things.
 * `ids`: what the server may call the item that is changed. `cwd`: a folder that the session is in. `record`: itself,
 * where it can tell whose account it is. `customTitle`, `aiTitle`: what the session is called from now on, by a person
 * or by its agent. `mode`: whether the agent asked its owner first at that moment, in the agent's own word, see
 * `modeNotedIn`; not said of an agent whose files do not tell. `retrying`: that it did not get through and tries again; likewise.
 * `change`: as `ConversationReader.read` gives it.
 * @typedef {{ ids: string[], cwd?: string, record?: object, customTitle?: string, aiTitle?: string, mode?: { mode: string, at: number } | null, retrying?: import('./retrying.mjs').Retrying | null,
 *   change: { item: object, after: string | null, reset: boolean } | null }} Part
 */

export class ClaudeTranscript {
  #follower
  #reader = new ConversationReader()
  #signIns = new SignIns(CLAUDE.kind)

  /** @param {{ file: string }} session */
  constructor({ file }) {
    this.#follower = new FileFollower(file)
  }

  /** How much of it was read, as `newestFiles` measures it. */
  get size() {
    return this.#follower.position
  }

  get changedAt() {
    return this.#follower.changedAt
  }

  get behind() {
    return this.#follower.behind
  }

  /** What the session is at, as far as its file says. Claude Code's says nothing of that: see `runningSessions`. */
  get state() {
    return undefined
  }

  /** @returns {Promise<Part[] | null>} what is new, a bounded piece at a time; null when the file was replaced by a shorter one */
  async read() {
    const lines = await this.#follower.read()
    return lines && [...await this.#signIns.news(), ...lines.map(parse).filter(Boolean).map((record) => this.#partFrom(record))]
  }

  /**
   * What is none of the conversation any more, though the server can still have it, and is not in what `read` gives. Of
   * Claude's, all that was taken back in this very file is.
   * @returns {AsyncGenerator<Part[]>}
   */
  async * takenBack() {}

  #partFrom(record) {
    const { cwd, customTitle, aiTitle } = record
    return { ids: namesOf(record), cwd, record, customTitle, aiTitle, mode: modeNotedIn(record), retrying: retryIn(record), change: this.#reader.read(record) }
  }
}

/** What the server may call the item of this record: what was said before a chat was rewound has another id since. */
const namesOf = ({ uuid, forkedFrom }) => [uuid, forkedFrom?.messageUuid].filter(Boolean)
