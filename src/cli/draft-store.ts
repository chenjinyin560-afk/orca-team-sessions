/** Where drafts are written down, on this computer alone: each under a key of its own, as Orca takes no value over 256 KiB, and one writing after the other. */
import type { OrcaWorkerApi } from 'orca/worker'
import { asJson } from '../worker/answers'

const KEY = 'agent-draft '
const COUNT = 'agent-drafts count'

export class DraftStore<T extends { id: number }> {
  readonly #storage: OrcaWorkerApi['storage']
  #line: Promise<unknown> = Promise.resolve()

  constructor({ storage }: OrcaWorkerApi) {
    this.#storage = storage
  }

  /** `last`: the highest number that any had. */
  async read(): Promise<{ drafts: T[]; last: number }> {
    const keys = (await this.#storage.keys()).filter((key) => key.startsWith(KEY))
    const drafts = await Promise.all(keys.map((key) => this.#storage.get(key))) as unknown as T[]
    return { drafts, last: Math.max(Number(await this.#storage.get(COUNT)) || 0, 0, ...drafts.map(({ id }) => id)) }
  }

  /** It is there once this is done: whoever is told that something was kept is told after it. A number is not used twice, whatever became of the one that had it. */
  write(draft: T): Promise<void> {
    return this.#then(async () => {
      if ((Number(await this.#storage.get(COUNT)) || 0) < draft.id) await this.#storage.set(COUNT, draft.id)
      await this.#storage.set(`${KEY}${draft.id}`, asJson(draft) as never)
    })
  }

  delete(id: number): Promise<void> {
    return this.#then(() => this.#storage.delete(`${KEY}${id}`))
  }

  #then(work: () => Promise<unknown>): Promise<void> {
    const done = this.#line.then(work)
    this.#line = done.catch(() => {})
    return done.then(() => {})
  }
}
