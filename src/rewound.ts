/**
 * A chat of Orca's that is taken back to something said before goes on in a new file of its agent's, under another name, and the
 * file from before stays where it was. For whoever has the chat it is one, and Orca's own history lists it once, as it is now
 * (`oneRowPerChat` in its source); a plugin is told of both. So 我的 leaves the one from before out, too, but for one on which
 * something hangs that its owner can end from its row alone. What was split off into a chat of its own is another session.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaChats } from './orca-chats'
import type { ListedSession } from './protocol'

/** `splitFrom`: the session that its file was split off from, by what that is called in its agent's files. */
export type Split = { splitFrom?: string }
type Row = Pick<ListedSession, 'id' | 'sharedId' | 'hasTwin' | 'updatedAt' | 'state'> & Split
type Needs = {
  chats: Pick<OrcaChats, 'which'>
  /** What else hangs on sessions of this person's that no server has, by their names. Fails where that cannot be found out. */
  held(): Promise<Iterable<string>>
  /** The list is another one by now than the one that was given. */
  tell(): void
}
type Asked = { at: number; isOne: Promise<boolean> }

/** Orca is asked by its command, which takes a moment for each: the list waits for that so long at most, and is told of the rest. */
const PATIENCE = 1_500
/** Orca notes a chat's new name some time after the file is there, so a no is asked for once more, unless the file is an old one. */
const [AGAIN_AFTER, STILL_NEW] = [3_000, 3_600_000]

export class Rewound {
  readonly #needs: Needs
  /** Whether one chat has had both, by the name of the later one, as Orca said it last. */
  readonly #asked = new Map<string, Asked>()
  /** What a chat was before it was taken back. */
  readonly #before = new Set<string>()

  constructor(needs: Needs) {
    this.#needs = needs
  }

  /** These rows of this computer, without those that are only what a chat was before. While it is not known that nothing hangs on such a one, it stays. `patience`: how long Orca is waited for. */
  async without<T extends Row>(rows: T[], patience = PATIENCE): Promise<T[]> {
    const looking = Promise.all(rows.map((row) => this.#look(row)))
    const isDone = await Promise.race([looking.then(() => true), sleep(patience, false, { ref: false })])
    const known = this.#before.size
    if (!isDone) void looking.then(() => { if (this.#before.size > known) this.#needs.tell() })
    // One that is open somewhere was gone on with by itself.
    const isLeftOut = ({ id, sharedId, hasTwin, state }: T) => this.#before.has(id) && state === 'closed' && sharedId === null && !hasTwin
    if (!rows.some(isLeftOut)) return rows
    const held = await Promise.race([this.#needs.held().then((ids) => new Set(ids), () => null), sleep(PATIENCE, null, { ref: false })])
    return held ? rows.filter((row) => !isLeftOut(row) || held.has(row.id)) : rows
  }

  async #look({ id, splitFrom, updatedAt }: Row): Promise<void> {
    if (!splitFrom || this.#before.has(splitFrom)) return
    const last = this.#asked.get(id)
    const isOver = last && Date.now() - last.at > AGAIN_AFTER && Date.now() - updatedAt < STILL_NEW
    const asked = last && !isOver ? last : { at: Date.now(), isOne: this.#isOneChat(id, splitFrom) }
    this.#asked.set(id, asked)
    if (await asked.isOne) this.#before.add(splitFrom)
  }

  async #isOneChat(id: string, splitFrom: string): Promise<boolean> {
    try {
      const chat = await this.#needs.chats.which(id)
      return chat !== null && (await this.#needs.chats.which(splitFrom))?.id === chat.id
    } catch {
      return false // Orca does not say: both are listed
    }
  }
}
