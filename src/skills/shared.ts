/**
 * What the team shares, as the server said it last, and what both kinds have to do with the server: to say what is on this
 * computer, to hear what is no longer in the team, and what only administrators do: whether somebody is one, the server says.
 */
import type { Team } from '../team'
import type { Person } from '../protocol'
import type { Card, Suggestion, Taken, TeamServer, TeamSkill } from './protocol'

/** As the server gives it: what is on this computer it does not know. */
export type SkillThere = Omit<TeamSkill, 'here'> & { kind: 'skill' }
export type ServerThere = Omit<TeamServer, 'here' | 'line' | 'card'> & { kind: 'mcp'; card: Card }
export type There = SkillThere | ServerThere
type Said = { isAdmin: boolean; admins: Person[]; skills: There[]; waiting: Suggestion[]; own: Suggestion[] }

/** What the lists of this computer say of one as the team has it: its title; and, once it is not shared any more, who decided that and why. */
export const asInTeam = (one?: There): { title?: string; why?: string; endedBy?: string } => ({ title: one?.title, ...(one?.state === 'stopped' && { why: one.why, endedBy: one.by ?? '' }) })

/** Sending a skill of many megabytes takes a while. */
export const SEND_LIMIT = 100_000

export class SharedSkills {
  readonly #team: Team
  #last: { server: string; said: Said } | null = null
  /** It was told that the list is another one, or nothing was read yet. */
  #isOld = true
  #reading: Promise<Said> | null = null
  /** What the server was told already since this worker began. */
  readonly #told = new Set<string>()

  constructor(team: Team) {
    this.#team = team
  }

  get server(): string {
    return this.#team.status.server
  }

  get me(): string {
    return this.#team.status.me?.id ?? ''
  }

  call(method: string, path: string, body?: object, timeout?: number) {
    return this.#team.link.call(method, `/api/skills${path}`, body, timeout === undefined ? undefined : { timeout })
  }

  /** The server says when anything changed. */
  isOld(): void {
    this.#isOld = true
  }

  /** While the server cannot be reached, what it said before holds; if there is nothing of that, the error says why. */
  async read(): Promise<Said> {
    const { server } = this
    const last = this.#last?.server === server ? this.#last.said : null
    if (last && !this.#isOld) return last
    this.#isOld = false
    this.#reading ??= (this.call('GET', '') as Promise<Said>).finally(() => { this.#reading = null })
    try {
      const said = await this.#reading
      this.#last = { server, said }
      return said
    } catch (error) {
      this.#isOld = true
      if (last) return last
      throw error
    }
  }

  async skills(): Promise<SkillThere[]> {
    return (await this.read()).skills.filter((one): one is SkillThere => one.kind === 'skill')
  }

  async servers(): Promise<ServerThere[]> {
    return (await this.read()).skills.filter((one): one is ServerThere => one.kind === 'mcp')
  }

  async find(id: string): Promise<There> {
    const found = (await this.read()).skills.find((one) => one.id === id)
    if (!found) throw new Error('已经不在了：它下架了')
    return found
  }

  /** The same is not said twice; what did not get through is said again the next time that anything is looked at. */
  async tellInstalled(id: string, version: number, state: 'installed' | 'removed' | 'withdrawn', { computer, name }: { computer: string; name: string }): Promise<void> {
    const words = (what: string) => `${this.server} ${computer} ${id} ${version} ${what}`
    if (this.#told.has(words(state))) return
    await this.call('POST', `/${id}/installed`, { computer, name, version, state })
    for (const one of ['installed', 'removed', 'withdrawn']) this.#told.delete(words(one))
    this.#told.add(words(state))
  }

  /** What one after the other came to; one that is refused does not keep the others from it. */
  async stop(ids: string[], how: { why: string; isAway: boolean }): Promise<{ failed: { id: string; text: string }[] }> {
    const failed: { id: string; text: string }[] = []
    for (const id of ids) await this.call('POST', `/${id}/stop`, how).catch((error: Error) => failed.push({ id, text: error.message }))
    this.isOld()
    return { failed }
  }

  async again(ids: string[]): Promise<void> {
    for (const id of ids) await this.call('POST', `/${id}/again`)
    this.isOld()
  }

  /** From whose computers they are gone, and from whose not yet. */
  async taken(ids: string[]): Promise<Taken[]> {
    return (await Promise.all(ids.map((id): Promise<{ taken?: Taken[] }> => this.call('GET', `/${id}`)))).flatMap(({ taken = [] }) => taken)
  }
}
