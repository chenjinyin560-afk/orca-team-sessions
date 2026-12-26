/**
 * The team server knows of a session that is only on this computer which one it is, and not what it is called. Its title is
 * put in here, on its owner's own computer, into what the server says of it to them (`here`). One that is not found here, as
 * it is on another computer of theirs, keeps the words that the server has for such a one.
 */
import { wentWrong } from '../../../host/reports/why.mjs'
import type { Parts } from '../../worker/parts'

/** So long what was read holds; and one that was not there is not looked for more often than this. */
const [FRESH, AGAIN] = [15_000, 2_000]

type Named = { here: string; title: string }
const isNamed = (one: object): one is Named => 'here' in one && 'title' in one && typeof one.here === 'string'
const namedIn = (said: unknown): Named[] => (!said || typeof said !== 'object' ? [] : [...(isNamed(said) ? [said] : []), ...Object.values(said).flatMap(namedIn)])

export class Titles {
  readonly #parts: Pick<Parts, 'orca' | 'team' | 'computers'>
  readonly #clock: () => number
  #known = new Map<string, string>()
  #readAt = -Infinity
  #reading: Promise<void> | null = null

  constructor(parts: Pick<Parts, 'orca' | 'team' | 'computers'>, clock = Date.now) {
    this.#parts = parts
    this.#clock = clock
  }

  /** @param said what the server has just said, which nobody else holds: the titles are put into it as it is */
  async put<T>(said: T): Promise<T> {
    const theirs = namedIn(said)
    if (theirs.length === 0) return said
    const age = this.#clock() - this.#readAt
    if (age > FRESH || (age > AGAIN && theirs.some(({ here }) => !this.#known.has(here)))) await (this.#reading ??= this.#read().finally(() => { this.#reading = null }))
    for (const one of theirs) one.title = this.#known.get(one.here) ?? one.title
    return said
  }

  async #read(): Promise<void> {
    const { orca, team, computers } = this.#parts
    if (!team.hostId) return
    try {
      const { sessions } = await computers.allSessions(team.hostId, { soon: true })
      this.#known = new Map(sessions.map(({ id, title }) => [id, title]))
      this.#readAt = this.#clock()
    } catch (error) {
      wentWrong(orca.log, '没能读到这台电脑上的会话叫什么', error)
    }
  }
}
