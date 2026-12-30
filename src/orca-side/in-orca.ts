/**
 * Our machine in the list of remote machines that this person's Orca has: put there and taken away by Orca's own command, and by nothing
 * else. Orca can fail to answer, or be ended in the middle. So whatever is to be gone is noted first, and stays noted until Orca
 * says that it is not there: nothing is left in the list that this plugin knows nothing of any more.
 */
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { orcaFolders } from '../../host/agent-homes.mjs'
import { MACHINE, newKeys, pairingCode } from '../../host/orca-side/index.mjs'

/** Until Orca has said which one it is, by its name and its place: this person can give the same name to a machine of their own. */
type Old = { id?: string; name?: string; address?: string }
type Known = { environments: { id: string; name: string; endpoints: { endpoint: string }[] }[] }
const OLD = 'orca-side.old'
/** Port 9 is for what is thrown away: nothing of ours is there, nor does anybody get in anywhere with a login that nobody has. */
const NOWHERE = 'ws://127.0.0.1:9'

/** Whether Orca has a list of remote machines, be it an empty one. It is only looked for, and neither read nor written. */
export const hasList = () => orcaFolders().some((folder) => existsSync(path.join(folder, 'orca-environments.json')))

export class InOrca {
  readonly #storage: OrcaWorkerApi['storage']
  readonly #ask: <T>(...words: string[]) => Promise<T>

  constructor(storage: OrcaWorkerApi['storage'], ask: <T>(...words: string[]) => Promise<T>) {
    this.#storage = storage
    this.#ask = ask
  }

  async has(id: string): Promise<boolean> {
    return (await this.#all()).some((one) => one.id === id)
  }

  /** @param address where the machine is, as it stands in the code @param keep writes down which one it is; only then it counts as there */
  async add({ code, address }: { code: string; address: string }, keep: (id: string) => Promise<void>): Promise<void> {
    const taken = new Set((await this.#all()).map(({ name }) => name))
    let name = MACHINE
    for (let n = 2; taken.has(name); n++) name = `${MACHINE} ${n}` // two with one name Orca does not take
    await this.#note([...await this.#old(), { name, address }])
    try {
      const { environment } = await this.#ask<{ environment: { id: string } }>('environment', 'add', '--name', name, '--pairing-code', code)
      await keep(environment.id)
    } catch (error) {
      await this.clear().catch(() => {}) // Orca may have it all the same
      throw error
    }
    await this.#note((await this.#old()).filter((one) => one.name !== name))
  }

  /**
   * Orca hears at once of what comes into its list, but only once there is one: until then it looks for one twice a minute (REGISTRY_REBIND_SWEEP_MS in its source),
   * and whoever pressed for the first time waited for that. So one that leads nowhere is put in beforehand, and taken right out again: the list stays.
   */
  async beginsList(): Promise<void> {
    await this.#note([...await this.#old(), { name: MACHINE, address: NOWHERE }])
    const code = pairingCode({ endpoint: NOWHERE, deviceToken: randomBytes(32).toString('hex'), publicKeyB64: newKeys().publicKey.toString('base64') })
    await this.#ask('environment', 'add', '--name', MACHINE, '--pairing-code', code).finally(() => this.clear())
  }

  /** From now on this one is to be gone: `clear` sees to it, now or when Orca answers again. */
  async owes(id: string): Promise<void> {
    await this.#note([...await this.#old(), { id }])
  }

  /** Fails when Orca does not do it. @param kept one that is there by right, though it is noted by its name: this program was ended just before that was over */
  async clear(kept = ''): Promise<void> {
    for (const old of await this.#old()) {
      const one = (await this.#all()).find(({ id, name, endpoints }) => (old.id ? id === old.id : name === old.name && endpoints.some(({ endpoint }) => endpoint === old.address)))
      if (one && one.id !== kept) await this.#ask('environment', 'rm', '--environment', one.id)
      await this.#note((await this.#old()).slice(1))
    }
  }

  async #all() {
    return (await this.#ask<Known>('environment', 'list')).environments
  }
  async #old(): Promise<Old[]> {
    return (await this.#storage.get(OLD) as Old[] | undefined | null) ?? []
  }
  async #note(old: Old[]): Promise<void> {
    if (old.length > 0) await this.#storage.set(OLD, old)
    else await this.#storage.delete(OLD)
  }
}
