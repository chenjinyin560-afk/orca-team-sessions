/**
 * This person's own messages that wait in the queue of a session, until it is known what became of each. The queue is
 * on the disk of the session's owner, who can take a message out, or take the right to write away; the author may have no
 * panel open then, or no Orca. So this is kept in the plugin's storage, and asked for whenever the server is there again.
 * A message that did not go in comes back to its author with the reason, like one that was never sent.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { wentWrong } from '../../host/reports/why.mjs'
import type { Failure, Work } from '../protocol'
import type { Team } from '../team'
import { unsharedIn, type Unshared } from '../unshared'

/** Each is kept under a key of its own: Orca takes no value over 256 KiB, and any number of messages may wait. */
const KEY = 'waiting '
/** The server tells what becomes of a message; that can get lost on the way. */
const ASK_AGAIN = 10 * 60_000
/** Of one that waits in a session which is on no server, nobody tells: it is asked for so often. */
const ASK_OWN_AGAIN = 30_000
/** After so long, nobody waits for it any more: the owner's Orca was never seen again. */
const TOO_OLD = 7 * 24 * 3_600_000
const HEARD = 200
/** What Orca did not write down where it came back to, or did not take away here, is tried again. */
const TRY_AGAIN = 60_000

export type Said = Extract<Work, { kind: 'say' }>
/** `isOver`: what became of it is known, and its author has it back if it did not go in; it is only that Orca did not take this note of it away. */
type Waiting = { id: string; work: Said; at: number; isOver?: true }
/** As the server says it; `waits` is no end. `why`: for a message that did not go in; '' when its author took it out. `isLost`: see `Delivery`. */
export type FateSaid = { fate: 'waits' | 'in' | 'withdrawn' | 'unknown'; why: string; isLost?: true }

/** Why one that waited is back with its author, in the words that they read. */
export const whyItIsBack = ({ fate, why, isLost }: FateSaid): Failure => (
  isLost ? { ok: false, kind: 'refused', text: why } : fate === 'withdrawn' ? { ok: false, kind: 'refused', text: `它在排队时，${why}，所以没有送进去` } : { ok: false, kind: 'unsure', text: why || '它排过队，后来怎么样了查不到，不确定送到没有' }
)

export class WaitingMessages {
  readonly #orca: Pick<OrcaWorkerApi, 'storage' | 'log'>
  readonly #team: Pick<Team, 'link'>
  readonly #cameBack: (work: Said, failure: Failure, id: string, isLost: boolean) => Promise<boolean>
  readonly #trying = new Set<ReturnType<typeof setTimeout>>()
  readonly #ofOwn: (own: Unshared, ids: string[]) => Promise<Record<string, FateSaid>>
  #waiting: Waiting[] = []
  /** What was heard of messages that nobody here knew yet: the answer that names one can come after the news of it, and so can what was kept of it. */
  readonly #heard = new Map<string, FateSaid>()
  #timer: ReturnType<typeof setTimeout> | null = null
  #isOver = false
  /** Counts the logins that have ended: what was asked or read for one of them is nothing to the next. */
  #ended = 0
  readonly ready: Promise<void>

  /**
   * `cameBack` puts a message that did not go in before its author again, once under each name that it had here, and says whether it is written down there.
   * `ofOwn`: what became of those in a session that is on no server, see `fatesInOwn`.
   */
  constructor(orca: Pick<OrcaWorkerApi, 'storage' | 'log'>, team: Pick<Team, 'link'>, cameBack: (work: Said, failure: Failure, id: string, isLost: boolean) => Promise<boolean>, ofOwn: (own: Unshared, ids: string[]) => Promise<Record<string, FateSaid>> = async () => ({})) {
    this.#orca = orca
    this.#team = team
    this.#cameBack = cameBack
    this.#ofOwn = ofOwn
    this.ready = this.#read().catch((error: Error) => wentWrong(orca.log, '读取还在排队的消息失败', error))
  }

  async #read(): Promise<void> {
    const ended = this.#ended
    const { storage } = this.#orca
    const kept = await Promise.all((await this.#keys()).map((key) => storage.get(key))) as (Waiting | null)[]
    if (ended !== this.#ended) return
    const [over = [], before = []] = [true, false].map((isOver) => kept.filter((one) => one !== null && Boolean(one.isOver) === isOver) as Waiting[])
    before.sort((one, other) => one.at - other.at)
    this.#waiting = [...before, ...this.#waiting]
    for (const one of over) void this.#forget(one)
    for (const one of before) this.#end(one, this.#heard.get(one.id))
  }

  async #keys(): Promise<string[]> {
    return (await this.#orca.storage.keys()).filter((key) => key.startsWith(KEY))
  }

  /** A message is in the queue, under this name. @returns whether that is written down: else it is only known for as long as this Orca runs */
  async add(work: Said, id: string): Promise<boolean> {
    const ended = this.#ended
    await this.ready
    if (ended !== this.#ended) return true
    const one = { id, work, at: Date.now() }
    this.#waiting = [...this.#waiting.filter((other) => other.id !== id), one]
    const isKept = await this.#orca.storage.set(`${KEY}${id}`, one).then(() => true, (error: Error) => {
      wentWrong(this.#orca.log, '记下还在排队的消息失败', error)
      return false
    })
    if (ended !== this.#ended) await this.#forget(one)
    this.#end(one, this.#heard.get(id))
    this.#askLater()
    return isKept
  }

  /** The server says what became of one. */
  hear({ id, fate, why, isLost }: FateSaid & { id: string }): void {
    const [one, said] = [this.#waiting.find((waiting) => waiting.id === id), { fate, why, ...(isLost && { isLost }) }]
    if (one) return this.#end(one, said)
    this.#heard.set(id, said)
    if (this.#heard.size > HEARD) this.#heard.delete(this.#heard.keys().next().value!)
  }

  #end(one: Waiting, said: FateSaid | undefined): void {
    if (!said || said.fate === 'waits' || !this.#waiting.includes(one)) return
    const { fate, why } = said
    this.#waiting = this.#waiting.filter((waiting) => waiting !== one)
    const isDone = fate === 'in' || (fate === 'withdrawn' && why === '')
    void (isDone ? this.#forget(one) : this.#bringBack(one, whyItIsBack(said), said.isLost === true))
  }

  /** Its words are written down where they come back to before they go from here. As long as they are not, an Orca that starts anew finds them here, and asks once more what became of them. */
  async #bringBack(one: Waiting, failure: Failure, isLost: boolean): Promise<void> {
    const ended = this.#ended
    const isKept = await this.#cameBack(one.work, failure, one.id, isLost)
    if (ended !== this.#ended || this.#isOver) return
    if (isKept) return this.#forget(one)
    this.#tryLater(() => void this.#bringBack(one, failure, isLost))
  }

  /** An Orca that starts anew would ask what became of it, and bring it to its author a second time. So where the note of it is not taken away, that says itself that it is over, until it is gone. */
  async #forget(one: Waiting): Promise<void> {
    const { storage } = this.#orca
    const [key, ended] = [`${KEY}${one.id}`, this.#ended]
    const isGone = await storage.delete(key).then(() => true, (error: Error) => {
      wentWrong(this.#orca.log, '去掉排过队的消息失败', error)
      return false
    })
    // Sent once more under its old name, it waits there again.
    const isStill = () => !this.#isOver && ended === this.#ended && !this.#waiting.some(({ id }) => id === one.id)
    if (isGone || !isStill()) return
    await storage.set(key, { ...one, isOver: true }).catch(() => {})
    if (isStill()) this.#tryLater(() => void (isStill() && this.#forget(one)))
  }

  #tryLater(work: () => void): void {
    const again = setTimeout(() => {
      this.#trying.delete(again)
      work()
    }, TRY_AGAIN)
    this.#trying.add(again)
  }

  /** What became of all of them, as when the server or this Orca was away for a while. */
  async askAll(): Promise<void> {
    await this.ready
    const ended = this.#ended
    const bySession = Map.groupBy(this.#waiting, ({ work }) => work.id)
    for (const [sessionId, all] of bySession) {
      const fates = await this.#fatesOf(sessionId, all.map(({ id }) => id)).catch((): Record<string, FateSaid> => ({}))
      if (ended !== this.#ended) return
      for (const one of all) this.#end(one, fates[one.id] ?? (Date.now() - one.at > TOO_OLD ? { fate: 'unknown', why: '' } : undefined))
    }
    this.#askLater()
  }

  async #fatesOf(sessionId: string, ids: string[]): Promise<Record<string, FateSaid>> {
    const own = unsharedIn(sessionId)
    return own ? this.#ofOwn(own, ids) : (await this.#team.link.call('POST', `/api/sessions/${sessionId}/queue/fates`, { ids })).fates
  }

  #askLater(): void {
    clearTimeout(this.#timer ?? undefined)
    const wait = this.#waiting.some(({ work }) => unsharedIn(work.id)) ? ASK_OWN_AGAIN : ASK_AGAIN
    this.#timer = this.#waiting.length > 0 && !this.#isOver ? setTimeout(() => void this.askAll(), wait) : null
  }

  /** With the login, what was sent with it goes, also what is still being read or asked for. */
  async clear(): Promise<void> {
    this.#ended++
    this.#waiting = []
    this.#heard.clear()
    this.#tryNoMore()
    this.#askLater()
    await this.ready
    for (const key of await this.#keys()) await this.#orca.storage.delete(key)
  }

  stop(): void {
    this.#isOver = true
    this.#tryNoMore()
    clearTimeout(this.#timer ?? undefined)
  }

  #tryNoMore(): void {
    for (const one of this.#trying) clearTimeout(one)
    this.#trying.clear()
  }
}
