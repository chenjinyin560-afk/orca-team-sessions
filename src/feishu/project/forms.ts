/**
 * What the spaces are made of, as it was read last. That takes four commands, and is seldom something else than before: so it
 * is kept for the next start of Orca as well, for the login that read it alone (src/seen.ts). What only shows something takes
 * what is known, however old, while it is read anew; what changes something in Feishu does not take what is older than an hour.
 */
import type { Seen } from '../../seen'
import type { Space } from './protocol'
import { formFrom, readParts, type Form, type Parts } from './space'
import { ToolError } from './tool'

type Known = { at: number; parts: Parts }
/** What a space is made of changes when somebody sets it up anew, which is seldom. */
const KEPT_FOR = 3_600_000
const isOld = ({ at }: Known) => Date.now() - at >= KEPT_FOR
/** Without a blank in it: it is for all of the space, and does not make room for one more defect that was looked at. */
const nameOf = ({ key }: Space) => `form:${key}`

export class Forms {
  readonly #seen: Seen
  readonly #changed: () => void
  #known = new Map<string, Known>()
  #reading = new Map<string, Promise<Known>>()

  /** `changed`: a space is set up otherwise than was taken for so until now. */
  constructor(seen: Seen, changed: () => void) {
    this.#seen = seen
    this.#changed = changed
  }

  /** As it was read last, for what is only shown. */
  async last(space: Space): Promise<Form> {
    const known = await this.#find(space)
    if (known && isOld(known)) this.#read(space).catch(() => {}) // what is asked with the old one says why, if anything does
    return formFrom(space, (known ?? await this.#read(space)).parts)
  }

  /** As it is, or was within the last hour. */
  async sure(space: Space): Promise<Form> {
    const known = await this.#find(space)
    return formFrom(space, (known && !isOld(known) ? known : await this.#read(space)).parts)
  }

  /** What was read with a login that is no longer there is not for whoever signs in next. What is being read just then goes nowhere. */
  forget(): void {
    this.#known = new Map()
    this.#reading = new Map()
  }

  async #find(space: Space): Promise<Known | undefined> {
    const known = this.#known
    if (!known.has(space.key)) {
      const kept = await this.#seen.look<Known>(nameOf(space))
      if (kept && !known.has(space.key)) known.set(space.key, kept)
    }
    return known.get(space.key)
  }

  #read(space: Space): Promise<Known> {
    const [known, reading, keep] = [this.#known, this.#reading, this.#seen.keeping()]
    const going = reading.get(space.key)
    if (going) return going
    const read = readParts(space).then((parts) => {
      const [before, now] = [known.get(space.key), { at: Date.now(), parts }]
      known.set(space.key, now)
      keep(nameOf(space), now)
      if (before && known === this.#known && JSON.stringify(before.parts) !== JSON.stringify(parts)) this.#changed()
      return now
    }).catch((error: unknown) => {
      // It has no defects any more, or this person may not look into it.
      if (error instanceof ToolError && ['refused', 'no_defect'].includes(error.code) && known.delete(space.key) && known === this.#known) void this.#seen.drop([nameOf(space)])
      throw error
    }).finally(() => reading.delete(space.key))
    reading.set(space.key, read)
    return read
  }
}
