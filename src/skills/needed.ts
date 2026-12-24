/**
 * What everybody in the team is to have: 团队助手, 团队知识, and whatever an administrator said that of. It goes onto each
 * computer of this person that can be reached, for all their agents and all projects, and to its newest version by itself.
 *
 * Two things are not done by themselves. The first time, this person is told what would be written where, and says yes.
 * And what would run something here that they have not seen, a script or the command of an MCP server, waits until they
 * have looked at it, in whatever version it comes; until then the one before stays in use. That a skill is the one that
 * was published, its fingerprint says, before anything of it is written.
 */
import type { SkillsComputer } from '../../host/skills/computer.mjs'
import type { How, News, Wanted } from './protocol'
import type { Reach, There } from './reach'
import type { ServersHere } from './servers-here'
import type { ServerThere, SharedSkills, SkillThere } from './shared'
import type { SkillsHere } from './skills-here'

const MOST_NEWS = 20

/** Of the two only one has anything in it. */
type Found = { missing: There[]; behind: There[] }

export class Needed {
  readonly #shared: SharedSkills
  readonly #here: SkillsComputer
  readonly #reach: Reach
  readonly #skills: SkillsHere
  readonly #servers: ServersHere
  readonly #log: (line: string) => void
  /** What was found to be done, and was not, as somebody has to look at it. */
  wanted: Wanted[] = []

  constructor(given: { shared: SharedSkills; here: SkillsComputer; reach: Reach; skills: SkillsHere; servers: ServersHere; log: (line: string) => void }) {
    this.#shared = given.shared
    this.#here = given.here
    this.#reach = given.reach
    this.#skills = given.skills
    this.#servers = given.servers
    this.#log = given.log
  }

  /** This person says yes to what is for everybody in this team, now and from now on. */
  async agree(): Promise<void> {
    const { server } = this.#shared
    await this.#here.notes.change((notes) => { notes.agreed = [...new Set([...notes.agreed, server])] })
  }

  /** Sees to all of them. @returns whether anything is another one than before */
  async see(): Promise<boolean> {
    const before = JSON.stringify(this.wanted)
    const [{ skills }, there, { agreed }] = await Promise.all([this.#shared.read(), this.#reach.everywhere(), this.#here.notes.read()])
    const isAgreed = agreed.includes(this.#shared.server)
    const [wanted, news] = [[] as Wanted[], [] as string[]]
    for (const one of skills.filter(({ needed, state }) => needed && state === 'shared')) {
      const { missing, behind } = whereOf(one, there)
      // What is in the way on one computer keeps no other one from its new version.
      for (const found of [{ missing, behind: [] }, { missing: [], behind }].filter((each) => each.missing.length + each.behind.length > 0)) {
        try {
          const { waits, did } = one.kind === 'skill' ? await this.#skill(one, found, isAgreed) : await this.#server(one, found, isAgreed)
          if (waits) wanted.push(waits)
          if (did) news.push(did)
        } catch (error) {
          // The others go on; this one is tried again the next time.
          this.#log(`技能：${one.name} 没有自动装好：${(error as Error).message}`)
        }
      }
    }
    this.wanted = wanted
    if (news.length > 0) await this.#tell(news)
    return news.length > 0 || JSON.stringify(wanted) !== before
  }

  async #skill(one: SkillThere, { missing, behind }: Found, isAgreed: boolean): Promise<{ waits?: Wanted; did?: string }> {
    const isNew = missing.length > 0
    const how: How = { agents: 'all', where: 'everywhere', computers: (isNew ? missing : behind).map(({ place }) => place) }
    const look = await this.#skills.look(one.id, how)
    const folders = look.clashes.map(({ name, clash }) => ({ computer: name, folders: clash.goes }))
    const isEdited = !isNew && behind.some(({ installed }) => installed.some(({ id, state }) => id === one.id && state === 'changed'))
    // Their own changes are put aside and not lost, and where something of its name is in the way it is left out below; what would run is another matter.
    const why = look.runs
    const isFirst = isNew && !isAgreed
    const waits = { id: one.id, kind: 'skill' as const, name: one.name, title: one.title, about: one.about, isUpdate: !isNew, isFirst, why, computers: how.computers, folders }
    if (why || isFirst) return { waits }
    const done = isNew ? await this.#skills.install(one.id, { fingerprint: one.fingerprint, how, needed: true }) : await this.#skills.update(one.id, one.fingerprint, true)
    const bad = done.filter(({ text }) => text !== null)
    // Something of its name is in the way there, or that computer could not write it: this person is told, and decides.
    const left = bad.length > 0 && { waits: { ...waits, computers: bad.map(({ place }) => place), why: bad.map(({ name, text }) => `${name}：${text}`).join('；') } }
    if (bad.length === done.length) return left || {}
    return { ...left, did: isNew ? `装上了团队的技能“${one.title}”` : `团队的技能“${one.title}”换成第 ${one.version} 版了${one.note && `：${one.note}`}${isEdited ? '。你改过的那份存到旁边了，找得回来' : ''}` }
  }

  /** To add one is to start a program or go to an address with each new session. So only one that does just the same, and says it in other words, goes in by itself; and that starts nothing. */
  async #server(one: ServerThere, { missing, behind }: Found, isAgreed: boolean): Promise<{ waits?: Wanted; did?: string }> {
    const waits = { id: one.id, kind: 'mcp' as const, name: one.name, title: one.title, about: one.about, isUpdate: missing.length === 0, isFirst: !isAgreed, computers: (missing.length > 0 ? missing : behind).map(({ place }) => place), folders: [] }
    if (missing.length > 0) return { waits: { ...waits, why: one.card.type === 'command' ? '会在电脑上启动一个程序' : '会连到一个地址' } }
    // On each computer against what is there: one of them can be several versions behind another.
    const { isSame, on, line, newKeys } = await this.#servers.changes(one.id)
    if (isSame && newKeys.length === 0) {
      await this.#servers.renote(one.id)
      return {}
    }
    const isOther = on.some(({ before }) => before !== line)
    return { waits: { ...waits, why: isOther ? (one.card.type === 'command' ? '启动的命令变了' : '连到的地址变了') : newKeys.length > 0 ? `多了要填的 ${newKeys.map(({ name }) => name).join('、')}` : '启动时带的东西变了' } }
  }

  async #tell(texts: string[]): Promise<void> {
    const at = Date.now()
    const news = texts.map((text, nth): News => ({ id: `news ${at} ${nth}`, text, at }))
    await this.#here.notes.change((notes) => { notes.news = [...news, ...notes.news].slice(0, MOST_NEWS) })
  }
}

/** On which of the computers that can be asked it is not, and on which in an older version. */
function whereOf({ id, version }: { id: string; version: number }, there: There[]): Found {
  const versionsOn = ({ installed, servers }: There) => [...installed, ...servers].filter((one) => one.id === id).map((one) => one.version)
  return { missing: there.filter((one) => versionsOn(one).length === 0), behind: there.filter((one) => versionsOn(one).some((has) => has < version)) }
}
