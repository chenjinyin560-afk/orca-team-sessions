/**
 * What goes on by itself for the skills and MCP servers on this computer while a team server can be reached: what was taken
 * back there is taken away here, and its owner is told; what everybody is to have is put there (needed.ts); the server hears what is installed here, and how often it was used;
 * and while somebody has the page in sight, they see it when a file changed.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { copiesLeft } from '../../host/mcp/gone-words.mjs'
import type { SkillsComputer, Standing } from '../../host/skills/computer.mjs'
import type { InstalledServer } from '../../host/skills/notes.mjs'
import { countUses } from '../../host/skills/uses.mjs'
import type { Team } from '../team'
import type { Needed } from './needed'
import type { Reach } from './reach'
import { type ServersHere, stillThere } from './servers-here'
import type { SharedSkills } from './shared'
import type { SkillsHere } from './skills-here'

/** How often it is seen to that the server is there again; how often the files are looked at while the page is in sight, which it is for so long after it asked last; how often uses are counted. */
const [EVERY, LOOK_EVERY, IN_SIGHT_FOR, COUNT_EVERY] = [30_000, 6_000, 90_000, 10 * 60_000]
/** A computer that is connected again tells nobody here: so often it is seen to that all have what everybody is to have. */
const SETTLE_EVERY = 5 * 60_000

export class SkillsKeeper {
  readonly #orca: OrcaWorkerApi
  readonly #team: Team
  readonly #shared: SharedSkills
  readonly #here: SkillsComputer
  readonly #reach: Reach
  readonly #skills: SkillsHere
  readonly #servers: ServersHere
  readonly #needed: Needed
  readonly #tell: () => void
  readonly #timers: NodeJS.Timeout[]
  #wasOnline = false
  #askedAt = 0
  #countedAt = 0
  #settledAt = 0
  #isLooking = false
  #looked = ''
  #settling: Promise<void> = Promise.resolve()

  /** `tell`: the panel reads its lists anew. */
  constructor(given: { orca: OrcaWorkerApi; team: Team; shared: SharedSkills; here: SkillsComputer; reach: Reach; skills: SkillsHere; servers: ServersHere; needed: Needed; tell: () => void }) {
    this.#orca = given.orca
    this.#team = given.team
    this.#shared = given.shared
    this.#here = given.here
    this.#reach = given.reach
    this.#skills = given.skills
    this.#servers = given.servers
    this.#needed = given.needed
    this.#tell = given.tell
    this.#timers = [setInterval(() => this.#goOn(), EVERY), setInterval(() => void this.#look(), LOOK_EVERY)]
  }

  stop(): void {
    this.#timers.forEach(clearInterval)
  }

  /** The page has just asked for its lists. Whoever has only just joined, or opened Orca, is told at once what there is to do. */
  isInSight(): void {
    this.#askedAt = Date.now()
    if (!this.#wasOnline && this.#isOn()) this.#goOn()
  }

  /** The server says that something is another one than before. */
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
    if (isOn && !this.#wasOnline) this.changed()
    else if (isOn && Date.now() - this.#settledAt > SETTLE_EVERY) void this.settle()
    this.#wasOnline = isOn
    if (isOn && Date.now() - this.#countedAt > COUNT_EVERY) void this.#count()
  }

  /** One after the other: two at once would take the same thing away twice. */
  settle(): Promise<void> {
    this.#settling = this.#settling.then(() => (this.#isOn() ? this.#settle() : undefined)).catch((error: Error) => this.#orca.log(`技能：${error.message}`))
    return this.#settling
  }

  /** What was taken back is this computer's alone: any other does the same by itself in the program that runs there. */
  async #settle(): Promise<void> {
    this.#settledAt = Date.now()
    await this.#here.whole.recover().catch((error: Error) => this.#orca.log(`技能：上次没装完的没能还原：${error.message}`))
    const own = await this.#reach.nameOf('local')
    await this.#here.settle(
      this.#shared.server,
      (ids) => this.#shared.call('POST', '/states', { ids }),
      (id, version, state) => this.#shared.tellInstalled(id, version, state, own),
      (taken) => this.#tookBack(taken),
      (one) => this.#servers.outOfOrca(one)
    )
    if (await this.#needed.see()) this.#tell()
  }

  /** The row stays in the list until it was read; the notification says it now, wherever this person is. */
  async #tookBack({ standing: { id, kind, name, about, why, by }, to, was, others, copies }: { standing: Standing; to: string; was: InstalledServer[]; others: string[]; copies: string[] }): Promise<void> {
    const keys = [...new Set(was.flatMap((one) => one.keys))]
    const what = kind === 'skill' ? (to ? `已经从这台电脑移走，放在 ${to}` : '它已经不在这台电脑上了') : [
      was.some(({ way }) => way === 'paste') ? '你是自己粘贴进去的，请到 Orca 的“设置 → MCP 服务器”里移除它' : others.length > 0 ? stillThere(others) : '已经从这台电脑上拿掉',
      ...(copies.length > 0 ? [copiesLeft(copies)] : []),
      ...(keys.length > 0 ? [`填过的 ${keys.join('、')} 请换掉`] : [])
    ].join('。')
    await this.#here.notes.change((notes) => {
      notes.taken = [...notes.taken.filter((one) => one.id !== id), { id, kind, name, about, by, why, at: Date.now(), to: what }]
    })
    await this.#orca.host.call('notifications.show', { title: `${by} 下架了${kind === 'mcp' ? ' MCP' : '技能'} ${name}`, body: `${why}。${what}。已经开着的对话可能用过它，请关掉重开` }).catch((error: Error) => this.#orca.log(`技能：${error.message}`))
    this.#shared.isOld()
    this.#tell()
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
      this.#orca.log(`技能：${(error as Error).message}`)
    } finally {
      this.#isLooking = false
    }
  }

  /** What could not be told is told the next time. */
  async #count(): Promise<void> {
    this.#countedAt = Date.now()
    try {
      const mine = (await this.#skills.list()).local.flatMap(({ name, id, group }): [string, string][] => (id && group === 'shared' ? [[name, id]] : []))
      await this.#here.notes.change(async (notes) => {
        const installed = notes.installed.filter(({ server }) => server === this.#shared.server).map(({ name, id }): [string, string] => [name, id])
        notes.untold = [...notes.untold, ...await countUses(notes.counted, new Map([...mine, ...installed]))].slice(-1_000)
        if (notes.untold.length === 0) return
        await this.#shared.call('POST', '/uses', { uses: notes.untold }).then(() => { notes.untold = [] }, () => {})
      })
    } catch (error) {
      this.#orca.log(`技能：没能数用了几次：${(error as Error).message}`)
    }
  }
}
