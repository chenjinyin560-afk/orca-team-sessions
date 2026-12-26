/** What nobody else may read, such as logins: in the system's key store, or in the plugin's own storage where there is none. */
import type { OrcaWorkerApi } from 'orca/worker'

export class Vault {
  readonly #orca: OrcaWorkerApi

  constructor(orca: OrcaWorkerApi) {
    this.#orca = orca
  }

  /** @returns null when there is nothing; an error when the key store has it and cannot be opened */
  async read<T>(key: string): Promise<T | null> {
    for (const place of await this.#places()) {
      const saved = await place.get(key).catch((error: Error) => {
        throw new Error('系统的密码库现在打不开，登录信息在里面，读不出来', { cause: error })
      })
      if (typeof saved === 'string') return JSON.parse(saved) as T
    }
    return null
  }

  async save(key: string, value: object): Promise<void> {
    const [best, other] = await this.#places()
    await best.set(key, JSON.stringify(value))
    await other.delete(key)
  }

  async forget(key: string): Promise<void> {
    for (const place of await this.#places()) await place.delete(key)
  }

  /** The better one first. There can be a key store the next time Orca starts, or none any more: how it is started decides that. */
  async #places() {
    const { status } = await this.#orca.host.call('secrets.protection')
    const { secrets, storage } = this.#orca
    return status === 'os-keyring' ? [secrets, storage] : [storage, secrets]
  }
}
