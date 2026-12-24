/**
 * What this person sees of a draft, and what is sent with it: made here in one go, from the ids that an agent gave and from
 * what is read of them there and then, and sealed together. There is one for each version of a draft, and it never changes.
 * Nothing of it is on the disk: after Orca was started anew, or something of a draft went out, it is made anew.
 */
import { createHash } from 'node:crypto'
import { DRAFT_KINDS } from '../../host/cli/index.mjs'
import { TeamError, type Card } from '../../host/cli/part.mjs'
import { asJson } from '../worker/answers'
import { AskedError, type Answered } from './asks'
import { dataOf, type File } from './draft-files'

/** What an agent wants, as far as a card is made of it. `computer`: the one that asked for it; null for the one that Orca runs on. */
export type Wanted = { kind: string; text: string; params: unknown; files: readonly File[]; computer: string | null }
type Draft = Omit<Wanted, 'computer'> & { id: number; version: number; folder: string; origins: { hostId: string | null }[] }
/** `of`: the version of the draft that this is, with its words and files. */
export type View<T> = { of: T; card: Required<Card>; seal: string }
export type Ask = (name: string, input?: object) => Promise<any>

const NO_CARD: Required<Card> = { about: '', title: '', to: '', facts: [], effects: [], press: '', less: '', sends: null, isUrgent: false }
const markOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export const kindOf = (kind: string) => {
  const found = Object.hasOwn(DRAFT_KINDS, kind) ? DRAFT_KINDS[kind] : undefined
  if (!found) throw new Error(`不认识这一种草稿：${kind}`)
  return found
}

export function asking(ask: (name: string, input?: object) => Promise<Answered>): Ask {
  return async (name, input = {}) => {
    const answer = await ask(name, input)
    if (answer.ok) return answer.value
    if (answer.kind === 'said') throw new TeamError(answer.as as 'failed', answer.text, answer.next)
    throw new AskedError(answer)
  }
}

function frozen<T>(value: T): T {
  if (value !== null && typeof value === 'object') Object.values(Object.freeze(value)).forEach(frozen)
  return value
}

export class Cards<T extends Draft> {
  readonly #ask: Ask
  readonly #views = new Map<number, View<T>>()
  /** By version: it is made once, however many ask for it at the same time. */
  readonly #making = new Map<string, Promise<void>>()
  readonly #unread = new Map<string, string>()

  constructor(ask: Ask) {
    this.#ask = ask
  }

  async make({ kind, text, params, files, computer }: Wanted): Promise<Required<Card>> {
    const look: Ask = (name, input) => this.#ask(name, input).catch(() => null)
    const card = await kindOf(kind).card({ text, params, files: files.map(({ name, bytes }) => ({ name, bytes })) }, { ask: this.#ask, look, computer })
    return { ...NO_CARD, ...asJson(card) }
  }

  /** That of a version, once it was made. */
  at({ id, version }: Pick<Draft, 'id' | 'version'>): View<T> | undefined {
    const view = this.#views.get(id)
    return view?.of.version === version ? view : undefined
  }

  /** What tells this version from any other, also where no card could be made of it: to say no to it, that is enough. */
  sealOf(draft: T): string {
    return this.at(draft)?.seal ?? `unread ${draft.id} ${draft.version}`
  }

  /** Why nobody can tell now what a version would send. */
  whyNot = ({ id, version }: T): string | undefined => this.#unread.get(`${id} ${version}`)

  put(draft: T, card: Required<Card>): void {
    const of = frozen(structuredClone(draft))
    this.#views.set(draft.id, { of, card: frozen(card), seal: markOf([of.id, of.version, of.kind, of.text, card, of.files.map(({ name, hash }) => [name, hash])]) })
    this.#unread.delete(`${draft.id} ${draft.version}`)
  }

  /** `isNow`: whether this is still the version that counts once the card is there; what came too late is thrown away. */
  ensure(draft: T, isNow: () => boolean): Promise<void> {
    const key = `${draft.id} ${draft.version}`
    if (this.at(draft)) return Promise.resolve()
    const known = this.#making.get(key)
    if (known) return known
    const made = this.#make(draft, isNow).finally(() => this.#making.delete(key))
    this.#making.set(key, made)
    return made
  }

  async #make(draft: T, isNow: () => boolean): Promise<void> {
    try {
      await dataOf(draft)
      const card = await this.make({ ...draft, computer: draft.origins.at(-1)?.hostId ?? null })
      if (isNow()) this.put(draft, card)
    } catch (error) {
      if (isNow()) this.#unread.set(`${draft.id} ${draft.version}`, (error as Error).message)
    }
  }

  forget(id: number): void {
    this.#views.delete(id)
    for (const key of this.#unread.keys()) if (key.startsWith(`${id} `)) this.#unread.delete(key)
  }

  clear(): void {
    this.#views.clear()
    this.#unread.clear()
  }
}
