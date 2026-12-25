/**
 * What this person saw last of something: it is there at once when they open that again, before anybody has said anything,
 * also after Orca was closed. It is kept in Orca's storage on this computer, for the login that read it alone: with that
 * login it is deleted. The team server never gets it. Feishu Project keeps the iterations, the lists and the defects here
 * that were looked at, and what people are called; the lists of the panel are kept here by last-read.ts.
 */
import type { OrcaWorkerApi } from 'orca/worker'

/** Orca takes 256 KiB as one value, and 5 MB and 1,024 values from a plugin in all: the drafts and what goes into sessions need room as well. */
const LARGEST = 240_000
/** Where nothing is new but the time, it is stored so often at most. */
const TIME_ALONE = 5 * 60_000

/**
 * What belongs together: under which name in the storage (`key`), what the log calls it (`about`), and how much of it is kept at most.
 * `quiet`: Orca writes all of the plugin's storage anew for each value, so it is stored so many ms after something was read, and
 * not at every reading. `isAllLookedAt`: whatever is read was asked for by somebody who looks at it; else that has to be said, see `look`.
 */
export type Room = { key: string; about: string; bytes: number; values: number; quiet: number; isAllLookedAt?: true }
type Owner = { id: string }

type Index = { login: string; those: Record<string, { lookedAt: number; bytes: number }> }
type Known = { login: string; index: Promise<Index> }
/** `said`: the value as JSON, without its time; `savedAt`: when it was stored as it is, 0 for not yet. */
type Value = { at: number; said: string; savedAt: number }
/** `at`: when it was read. */
type Read = { at: number }
/** `less`: makes one that is too large for Orca smaller; without it, such a one is not kept. */
export type Keep = <T extends Read>(name: string, value: T, less?: (value: T) => T) => void

/** Such as what people are called: there is one of it, and it is for everything. Of the others there are many, `page <defect>`. */
const isForAll = (name: string) => !name.includes(' ')
const said = (value: Read) => JSON.stringify({ ...value, at: undefined })
/** As Orca counts it: the text is a string in JSON once more. */
const sizeOf = (text: string) => Buffer.byteLength(JSON.stringify(text))

export class Seen {
  readonly #orca: OrcaWorkerApi
  readonly #login: () => Promise<Owner | null>
  readonly #room: Room
  #known: Known | null = null
  readonly #values = new Map<string, Value>()
  /** What they looked at since Orca was started, also where nothing was kept of it. */
  readonly #looked = new Map<string, number>()
  readonly #unsaved = new Set<string>()
  #timer: ReturnType<typeof setTimeout> | null = null
  /** What is asked of the storage goes one after the other. */
  #line: Promise<unknown> = Promise.resolve()
  /** Another one each time that everything was forgotten. */
  #turn = 0

  /** `login`: the one that goes on, which is known also while Feishu is not reached. */
  constructor(orca: OrcaWorkerApi, login: () => Promise<Owner | null>, room: Room) {
    this.#orca = orca
    this.#login = login
    this.#room = room
  }

  #keyOf(name: string): string {
    return `${this.#room.key} ${name}`
  }
  #failed(what: string): (error: Error) => void {
    return (error) => this.#orca.log(`${what}${this.#room.about}：${error.message}`)
  }

  /** They are looking at it now. @returns what was kept under this name; null where there is nothing for whoever is signed in */
  async look<T extends Read>(name: string): Promise<T | null> {
    const now = Date.now()
    this.#looked.set(name, now)
    const index = await (await this.#own())?.index
    if (!index?.those[name]) return null
    index.those[name].lookedAt = now
    this.#saveSoon()
    const value = this.#values.get(name)
    if (value) return { ...JSON.parse(value.said), at: value.at } as T
    try {
      const { at, said: text } = await this.#orca.storage.get(this.#keyOf(name)) as Pick<Value, 'at' | 'said'>
      return { ...JSON.parse(text), at } as T
    } catch {
      return null
    }
  }

  /** The one that was looked at last of those whose name begins so. */
  async lastOf(start: string): Promise<string | null> {
    const those = Object.entries((await (await this.#own())?.index)?.those ?? {}).filter(([name]) => name.startsWith(start))
    return those.sort(([, one], [, other]) => other.lookedAt - one.lookedAt)[0]?.[0] ?? null
  }

  /** To be asked for before something is read: what comes after this login is over is not kept. */
  keeping(): Keep {
    const turn = this.#turn
    return (name, value, less) => {
      if (turn === this.#turn) void this.#keep(turn, name, value, less).catch(this.#failed('没有记下'))
    }
  }

  async #keep<T extends Read>(turn: number, name: string, value: T, less?: (value: T) => T): Promise<void> {
    const index = await (await this.#own())?.index
    const lookedAt = this.#room.isAllLookedAt ? Date.now() : this.#looked.get(name) ?? index?.those[name]?.lookedAt ?? (isForAll(name) ? Date.now() : undefined)
    if (!index || turn !== this.#turn || lookedAt === undefined) return
    let text = said(value)
    for (let now = value; sizeOf(text) > LARGEST;) {
      const smaller = less && said(now = less(now))
      if (!smaller || smaller.length >= text.length) return this.drop([name])
      text = smaller
    }
    const before = this.#values.get(name)
    const savedAt = before?.said === text ? before.savedAt : 0
    this.#values.set(name, { at: value.at, said: text, savedAt })
    index.those[name] = { lookedAt, bytes: sizeOf(text) }
    if (Date.now() - savedAt < TIME_ALONE) return
    this.#unsaved.add(name)
    this.#saveSoon()
  }

  /** They are not there any more, or not for this person. */
  async drop(names: string[]): Promise<void> {
    const index = await (await this.#own())?.index
    if (!index) return
    for (const name of names.filter((one) => index.those[one])) {
      delete index.those[name]
      this.#values.delete(name)
      await this.#inLine(() => this.#orca.storage.delete(this.#keyOf(name)))
    }
    this.#saveSoon()
  }

  /** Nothing that was read with one login is there for the next. */
  forget(): Promise<void> {
    this.#turn++
    this.#known = null
    this.#values.clear()
    this.#looked.clear()
    this.#unsaved.clear()
    return this.#inLine(() => this.#deleteAll()).catch(this.#failed('没有删掉'))
  }

  // ----- the storage -----

  #inLine<T>(work: () => Promise<T>): Promise<T> {
    const done = this.#line.then(work)
    this.#line = done.catch(() => {})
    return done
  }

  /** In an object, as a promise would be waited for on the way. */
  async #own(): Promise<Known | null> {
    const id = (await this.#login())?.id
    if (!id) return null
    if (this.#known?.login !== id) this.#known = { login: id, index: this.#inLine(() => this.#read(id)) }
    return this.#known
  }

  async #read(login: string): Promise<Index> {
    const kept = await this.#orca.storage.get(this.#room.key).catch(() => null) as Index | null
    if (kept?.login === login) return kept
    await this.#deleteAll()
    return { login, those: {} }
  }

  async #deleteAll(): Promise<void> {
    const { storage } = this.#orca
    for (const key of await storage.keys()) if (key === this.#room.key || key.startsWith(this.#keyOf(''))) await storage.delete(key)
  }

  #saveSoon(): void {
    if (this.#timer) return
    this.#timer = setTimeout(() => {
      this.#timer = null
      void this.save()
    }, this.#room.quiet)
    this.#timer.unref()
  }

  /** What was not stored yet. */
  save(): Promise<void> {
    const known = this.#known
    if (!known) return Promise.resolve()
    return this.#inLine(async () => {
      const index = await known.index
      if (this.#known === known) await this.#write(index)
    }).catch(this.#failed('没有记下'))
  }

  async #write(index: Index): Promise<void> {
    const { storage } = this.#orca
    const names = [...this.#unsaved]
    this.#unsaved.clear()
    const gone = tooMany(index.those, this.#room)
    for (const name of gone) await this.#remove(index, name)
    for (const name of names) {
      const value = this.#values.get(name)
      if (!value || gone.includes(name)) continue
      try {
        await storage.set(this.#keyOf(name), { at: value.at, said: value.said })
        value.savedAt = Date.now()
      } catch (error) {
        await this.#remove(index, name)
        this.#failed('没有记下')(error as Error)
      }
    }
    await storage.set(this.#room.key, index)
  }

  async #remove(index: Index, name: string): Promise<void> {
    delete index.those[name]
    this.#values.delete(name)
    await this.#orca.storage.delete(this.#keyOf(name))
  }
}

/** Those for which there is no room: what was looked at longest ago. */
function tooMany(those: Index['those'], { bytes: most, values }: Room): string[] {
  const left = { bytes: most, values }
  return Object.entries(those).sort(([name, one], [another, other]) => Number(isForAll(another)) - Number(isForAll(name)) || other.lookedAt - one.lookedAt).filter(([, { bytes }]) => {
    left.bytes -= bytes
    left.values--
    return left.bytes < 0 || left.values < 0
  }).map(([name]) => name)
}
