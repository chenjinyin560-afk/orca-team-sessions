/**
 * What the team shares, as the server said it last, and what both kinds have to do with the server: to say what is on this
 * computer, to hear what is no longer in the team, and what only administrators do: whether somebody is one, the server says.
 */
import type { Team } from '../team'
import type { Person } from '../protocol'
import type { Card, Ended, Suggestion, TeamServer, TeamSkill } from './protocol'

/** As the server gives it: what is on this computer it does not know. */
export type SkillThere = Omit<TeamSkill, 'here'> & { kind: 'skill' }
export type ServerThere = Omit<TeamServer, 'here' | 'line' | 'card'> & { kind: 'mcp'; card: Card }
export type There = SkillThere | ServerThere
type Said = { isAdmin: boolean; admins: Person[]; skills: There[]; waiting: Suggestion[]; own: Suggestion[] }

/** What the lists of this computer say of one as the team has it: its title; and, once it is not shared any more, who decided that and why. */
export const asInTeam = (one?: There): { title?: string; why?: string; endedBy?: string } => ({ title: one?.title, ...(one?.state === 'stopped' && { why: one.why, endedBy: one.by ?? '' }) })

/** A server of before says who has each: that goes no further than here. */
const withoutNames = (said: Said): Said => ({ ...said, skills: said.skills.map((one) => { const { users: _, ...rest } = one as There & { users?: unknown }; return rest as There }) })

/** Who gave it back, and why; '' where they have not written that. */
export const whyReturned = ({ decider, said }: Pick<Suggestion, 'decider' | 'said'>): string => (said ? `${decider ?? '管理员'}：${said}` : '')

/** For an administrator, who can put them back into the team: whoever else has one sees that in what is on their computer. */
export const endedOf = (all: There[]): Ended[] => all.filter(({ state }) => state === 'stopped').map(({ id, name, title, why, by, changedAt }) => ({ id, name, title, why, by: by ?? '', at: changedAt }))

const MOST_READ = 3
/** Who has installed something is not told to everybody as it happens: whoever looks again sees it after so long. */
const FRESH_FOR = 60_000

/** Sending a skill of many megabytes takes a while. */
export const SEND_LIMIT = 100_000

export class SharedSkills {
  readonly #team: Team
  #last: { server: string; said: Said; at: number } | null = null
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
    if (last && !this.#isOld && !this.#reading && Date.now() - this.#last!.at < FRESH_FOR) return last
    this.#reading ??= this.#readAnew().finally(() => { this.#reading = null })
    try {
      const said = await this.#reading
      this.#last = { server, said, at: Date.now() }
      return said
    } catch (error) {
      this.#isOld = true
      if (last) return last
      throw error
    }
  }

  /** What was asked for before something changed can be from before that: then it is asked for once more. While it changes all the time, whoever asks next sees to the rest. */
  async #readAnew(): Promise<Said> {
    for (let tries = 1; ; tries++) {
      this.#isOld = false
      const said = withoutNames(await this.call('GET', '') as Said)
      if (!this.#isOld || tries === MOST_READ) return said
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

  /** The server may have forgotten since what this computer has, as it does when this person signs out: it is told once more. */
  tellAnew(): void {
    this.#told.clear()
  }

  /** The same is not said twice; what did not get through is said again the next time that anything is looked at. */
  async tellInstalled(id: string, version: number, state: 'installed' | 'removed', { computer, name }: { computer: string; name: string }): Promise<void> {
    const words = (what: string) => `${this.server} ${computer} ${id} ${version} ${what}`
    if (this.#told.has(words(state))) return
    await this.call('POST', `/${id}/installed`, { computer, name, version, state })
    for (const one of ['installed', 'removed']) this.#told.delete(words(one))
    this.#told.add(words(state))
  }

  /** What one after the other came to; one that is refused does not keep the others from it. */
  async #each(ids: string[], what: string, how?: object): Promise<{ failed: { id: string; text: string }[] }> {
    const failed: { id: string; text: string }[] = []
    for (const id of ids) await this.call('POST', `/${id}/${what}`, how).catch((error: Error) => failed.push({ id, text: error.message }))
    this.isOld()
    return { failed }
  }

  stop(ids: string[], why: string): Promise<{ failed: { id: string; text: string }[] }> {
    return this.#each(ids, 'stop', { why })
  }

  again(ids: string[]): Promise<{ failed: { id: string; text: string }[] }> {
    return this.#each(ids, 'again')
  }
}
