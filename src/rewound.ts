/**
 * A chat of Orca's that is taken back to something said before goes on in a new file of its agent's, under another name, and the
 * file from before stays where it was. For whoever has the chat it is one, and Orca's own history lists it once, as it is now
 * (`oneRowPerChat` in its source); a plugin is told of both. So 我的 leaves the one from before out, too, but for one on which
 * something hangs that its owner can end from its row alone, and the one from after goes by the title that the chat had. What was
 * split off into a chat of its own is another session, and is marked as a branch, as Orca marks it: both have the same title.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { withoutForkMark } from '../host/files.mjs'
import type { OrcaChats } from './orca-chats'
import type { ListedSession } from './protocol'

/** `splitFrom`: the session that its file was split off from, by what that is called in its agent's files. */
export type Split = { splitFrom?: string; /** Which sessions it was before, as the program here has written down: its chat was rewound, or it was moved, see `MovesOn`. */ was?: string[] }
type Row = Pick<ListedSession, 'id' | 'title' | 'sharedId' | 'hasTwin' | 'updatedAt' | 'state'> & Split
type Needs = {
  chats: Pick<OrcaChats, 'which'>
  /** What else hangs on sessions of this person's that no server has, by their names. Fails where that cannot be found out. */
  held(): Promise<Iterable<string>>
  /** The list is another one by now than the one that was given. */
  tell(): void
}
/** `isOne`: null where nobody can say, or neither is in a chat. `wait`: so long it stands at least. */
type Asked = { at: number; wait: number; isOne: Promise<boolean | null> }

/** Orca is asked by its command, which takes a moment for each: the list waits for that so long at most, and is told of the rest. */
const PATIENCE = 1_500
/**
 * Orca notes a chat's new name some time after the file is there, so a no is asked for once more, unless the file is an old one. One that goes on is
 * new for as long as it does, and each time takes a program or more: so it is waited longer each time, `LONGER` times as long.
 */
const [AGAIN_AFTER, LONGER, STILL_NEW] = [3_000, 3, 3_600_000]

export class Rewound {
  readonly #needs: Needs
  /** Whether one chat has had both, by the name of the later one, as Orca said it last. */
  readonly #asked = new Map<string, Asked>()
  /** What a chat was before it was taken back. */
  readonly #before = new Set<string>()
  /** What such a chat is by now, and what it was. */
  readonly #after = new Map<string, string[]>()
  /** What was split off into a chat of its own. */
  readonly #branches = new Set<string>()

  constructor(needs: Needs) {
    this.#needs = needs
  }

  /** These rows of this computer, without those that are only what a chat was before. While it is not known that nothing hangs on such a one, it stays. `patience`: how long Orca is waited for. */
  async without<T extends Row>(all: T[], patience = PATIENCE): Promise<(T & { isBranch?: true })[]> {
    const looking = Promise.all(all.map((row) => this.#look(row)))
    const isDone = await Promise.race([looking.then(() => true), sleep(patience, false, { ref: false })])
    const known = this.#before.size + this.#branches.size
    if (!isDone) void looking.then(() => { if (this.#before.size + this.#branches.size > known) this.#needs.tell() })
    const isBranch = (id: string) => [id, ...this.#after.get(id) ?? []].some((one) => this.#branches.has(one)) // also once it was taken back itself
    const rows = all.map((row) => ({ ...row, ...(this.#after.has(row.id) && { title: withoutForkMark(row.title), was: this.#after.get(row.id) }), ...(isBranch(row.id) && { isBranch: true as const }) }))
    // One that is open somewhere was gone on with by itself. Of all agents but Claude nobody says that they are closed.
    const isLeftOut = ({ id, sharedId, hasTwin, state }: T) => this.#before.has(id) && (state === 'closed' || state === 'unknown') && sharedId === null && !hasTwin
    if (!rows.some(isLeftOut)) return rows
    const held = await Promise.race([this.#needs.held().then((ids) => new Set(ids), () => null), sleep(PATIENCE, null, { ref: false })])
    return held ? rows.filter((row) => !isLeftOut(row) || held.has(row.id)) : rows
  }

  async #look({ id, splitFrom, was, updatedAt }: Row): Promise<void> {
    if (was) {
      for (const one of was) this.#before.add(one)
      this.#after.set(id, was)
    }
    if (!splitFrom || this.#after.has(id)) return
    const last = this.#asked.get(id)
    if (last && Date.now() - last.at > last.wait && Date.now() - updatedAt < STILL_NEW) {
      // The list goes by the answer from before meanwhile, and is told when there is another one.
      const again = { at: Date.now(), wait: last.wait * LONGER, isOne: this.#isOneChat(id, splitFrom) }
      this.#asked.set(id, again)
      void last.isOne.then(() => this.#take(id, splitFrom, again)).then((isNew) => { if (isNew) this.#needs.tell() })
    }
    const asked = last ?? { at: Date.now(), wait: AGAIN_AFTER, isOne: this.#isOneChat(id, splitFrom) }
    if (!last) this.#asked.set(id, asked)
    await this.#take(id, splitFrom, asked)
  }

  /** @returns whether the list is another one by that */
  async #take(id: string, splitFrom: string, asked: Asked): Promise<boolean> {
    const isOne = await asked.isOne
    if (isOne === null || this.#after.has(id) || (!isOne && this.#branches.has(id))) return false
    if (!isOne) {
      this.#branches.add(id)
      return true
    }
    this.#branches.delete(id)
    this.#before.add(splitFrom)
    this.#after.set(id, [splitFrom])
    return true
  }

  async #isOneChat(id: string, splitFrom: string): Promise<boolean | null> {
    try {
      const chat = await this.#needs.chats.which(id)
      return chat && (await this.#needs.chats.which(splitFrom))?.id === chat.id
    } catch {
      return null // Orca does not say: both are listed
    }
  }
}
