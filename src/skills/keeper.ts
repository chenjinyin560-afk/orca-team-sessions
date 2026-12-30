/**
 * What goes on by itself for the skills and MCP servers on this computer while a team server can be reached: what the team
 * provides itself goes on to its new version (own-of-team.ts); the server hears what is installed here; and while somebody
 * has the page in sight, they see it when a file changed.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { wentWrong } from '../../host/reports/why.mjs'
import type { SkillsComputer } from '../../host/skills/computer.mjs'
import type { Team } from '../team'
import type { OwnOfTeam } from './own-of-team'
import type { Reach } from './reach'
import type { ServersHere } from './servers-here'
import type { SharedSkills } from './shared'
import type { SkillsHere } from './skills-here'

/** How often it is seen to that the server is there again; how often the files are looked at while the page is in sight, which it is for so long after it asked last. */
const [EVERY, LOOK_EVERY, IN_SIGHT_FOR] = [30_000, 6_000, 90_000]
/** A computer that is connected again tells nobody here: so often it is seen to that all have the newest of what the team provides. */
const SETTLE_EVERY = 5 * 60_000

export class SkillsKeeper {
  readonly #orca: OrcaWorkerApi
  readonly #team: Team
  readonly #shared: SharedSkills
  readonly #here: SkillsComputer
  readonly #reach: Reach
  readonly #skills: SkillsHere
  readonly #servers: ServersHere
  readonly #ofTeam: OwnOfTeam
  readonly #tell: () => void
  readonly #timers: NodeJS.Timeout[]
  #wasOnline = false
  #askedAt = 0
  #settledAt = 0
  #isLooking = false
  #looked = ''
  #settling: Promise<void> = Promise.resolve()

  /** `tell`: the panel reads its lists anew. */
  constructor(given: { orca: OrcaWorkerApi; team: Team; shared: SharedSkills; here: SkillsComputer; reach: Reach; skills: SkillsHere; servers: ServersHere; ofTeam: OwnOfTeam; tell: () => void }) {
    this.#orca = given.orca
    this.#team = given.team
    this.#shared = given.shared
    this.#here = given.here
    this.#reach = given.reach
    this.#skills = given.skills
    this.#servers = given.servers
    this.#ofTeam = given.ofTeam
    this.#tell = given.tell
    this.#timers = [setInterval(() => this.#goOn(), EVERY), setInterval(() => void this.#look(), LOOK_EVERY)]
  }

  stop(): void {
    this.#timers.forEach(clearInterval)
  }

  /** The page has just asked for its lists. */
  isInSight(): void {
    this.#askedAt = Date.now()
  }

  /** The server says that something is another one than before, or may have said so while it could not be heard. */
  changed(): void {
    this.#shared.isOld()
    this.#reach.isOld()
    this.#tell()
    void this.settle()
  }

  #isOn(): boolean {
    const { me, online, blocks = [] } = this.#team.status
    return Boolean(me) && online && blocks.includes('skills')
  }

  #goOn(): void {
    const isOn = this.#isOn()
    // What was changed while the server was away, nobody told of.
    if (isOn && !this.#wasOnline) {
      this.#shared.tellAnew()
      this.changed()
    } else if (isOn && Date.now() - this.#settledAt > SETTLE_EVERY) void this.settle()
    this.#wasOnline = isOn
  }

  /** One after the other: two at once would bring the same thing up to date twice. */
  settle(): Promise<void> {
    this.#settling = this.#settling.then(() => (this.#isOn() ? this.#settle() : undefined)).catch((error: Error) => wentWrong(this.#orca.log, '技能', error))
    return this.#settling
  }

  async #settle(): Promise<void> {
    this.#settledAt = Date.now()
    await this.#here.whole.recover().catch((error: Error) => wentWrong(this.#orca.log, '技能：上次没装完的没能还原', error))
    const own = await this.#reach.nameOf('local')
    await this.#here.settle(this.#shared.server, (id, version, state) => this.#shared.tellInstalled(id, version, state, own))
    if (await this.#ofTeam.goOn()) this.#tell()
  }

  /** While nobody looks at the page, nothing is read for it. */
  async #look(): Promise<void> {
    if (this.#isLooking || Date.now() - this.#askedAt > IN_SIGHT_FOR) return
    this.#isLooking = true
    try {
      const now = `${await this.#skills.lookAgain()}\n${await this.#servers.lookAgain()}`
      if (this.#looked !== '' && now !== this.#looked) this.#tell()
      this.#looked = now
    } catch (error) {
      wentWrong(this.#orca.log, '技能', error)
    } finally {
      this.#isLooking = false
    }
  }
}
