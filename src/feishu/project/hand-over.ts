/**
 * A defect goes into a session of this person's: what is written in the box, and what its agent gets to read. This is
 * the only file here that knows `hand-to-session.ts`. The defect is read when it is really sent, so that the agent has
 * what stands there by then, with its pictures as files. How far the agent is, others see on the defect.
 */
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { seenMark } from '../../../host/feishu/seen-mark.mjs'
import { quotable } from '../../../host/quotable.mjs'
import { wentWrong } from '../../../host/reports/why.mjs'
import { sourceIdOf, sourceOf } from '../../agents'
import { teamCommandAt } from '../../cli/command-for'
import { saidBy, type Goes, type Handing, type Place, type Prepare, type Sent } from '../../hand-to-session'
import { placeOf } from '../../places'
import type { ListedSession, Session } from '../../protocol'
import { shortNumber } from './links'
import type { Given, FeishuProject } from './project'
import { aboutDefect, type AtWork, type Change, type Comment, type DefectPage, type DefectRef, type OwnPlace, type SessionMode } from './protocol'
import { downloadTo } from './read'
import { inOneLine, partsOf, picturesIn } from './rich-text'

const KIND = 'defect'
/** Pictures and files on this computer that an agent looks at; one that is older than that is deleted. */
const folderHere = () => path.join(homedir(), '.orca-team-sessions', 'defects')
const KEPT_FOR = 7 * 24 * 3_600_000
/** So many of them at most go along; the others stand in Feishu. */
const MOST_FILES = 10
/** As many of one's own as the team server lists at once. */
const MOST_SHARED = 1_000
/** The defects that went into a session from here: which space each is in, since when, and how it was when it was read last (`mark`). */
const KEPT = 'feishu.project.handed'
type Handed = Record<string, { space: string; at: number; mark: string; agent: { kind: string; name: string }; place?: Place }>
/** The lists that say how they are by now were read with the same round. */
const THIS_ROUND = 5 * 60_000

const refOf = (id: string): DefectRef => {
  const [space, number] = id.split('/')
  return { space, number }
}
/** What somebody wrote, line by line: nothing in it can pass for a heading of this text, or for the name of somebody else. */
const asQuote = (text: string) => text.split('\n').map((line) => (line.trim() ? `> ${line}` : '>')).join('\n')

const SAID: Record<Change['what'], (change: Change) => string> = {
  reopen: () => '退回来了', new: ({ waits }) => `指给了 ${waits.map(({ name }) => name).join('、') || '别人'}`, state: ({ to }) => `把状态改成了 ${to}`, comment: () => '写了评论', note: () => '改了备注', made: ({ waits }) => `提了它${waits.length > 0 ? `，指给了 ${waits.map(({ name }) => name).join('、')}` : ''}`
}
/** One change in a few words: 小周 退回来了. */
const inWords = (change: Change) => `${quotable(change.by?.name ?? '飞书的自动规则')} ${quotable(SAID[change.what](change))}`

/** What stands above the box: how much there is to read. */
function amount(number: string, { note, files }: DefectPage, comments: Comment[]): string {
  const pictures = [note, ...comments.map(({ text }) => text)].flatMap(picturesIn).length
  const isTooMany = pictures + files.length + comments.filter(({ file }) => file).length > MOST_FILES
  return `${[`${shortNumber(number)} 正文`, comments.length > 0 && `${comments.length} 条评论`, pictures > 0 && `${pictures} 张图`].filter(Boolean).join('、')}${isTooMany ? `（图和文件只带前 ${MOST_FILES} 份）` : ''}`
}

export class HandOver {
  readonly #given: Given
  readonly #project: FeishuProject
  /** What the team server was told last of each. */
  readonly #told = new Map<string, string>()
  /** What the session of each was at when it was looked at last. */
  readonly #states = new Map<string, AtWork['state']>()

  constructor(given: Given, project: FeishuProject) {
    this.#given = given
    this.#project = project
    project.workHere = (numbers) => this.#workHere(numbers)
    given.hands.prepares(KIND, this.#prepare)
    given.hands.whenSent((sent) => void this.#sent(sent).catch((error: Error) => wentWrong(given.orca.log, '没有记下单子交给了谁', error)))
  }

  /**
   * What goes into the session that follows an iteration, for what `happened` to one defect of it. The agent begins to repair
   * it only where this person has chosen that (`fix`), and it was given or sent back to them, and is with them right now.
   * Else it says what it is, and leaves its hands off.
   */
  async handing(ref: DefectRef, { happened, into, mode }: { happened: Change[]; into: OwnPlace; mode: SessionMode }): Promise<Handing> {
    const [page, { comments }] = await Promise.all([this.#project.defect(ref), this.#project.wholeComments(ref)])
    const isTheirs = ({ waits }: Pick<Change, 'waits'>) => waits.some(({ key }) => key === page.me.key)
    const isFix = mode === 'fix' && !page.isDone && isTheirs(page) && happened.some((one) => ['new', 'reopen', 'made'].includes(one.what) && isTheirs(one))
    // Why it came back, or what was said, is somebody else's: it goes along as theirs.
    const last = page.isBack || happened.some(({ what }) => what === 'comment') ? comments.at(-1) : undefined
    const below = last ? '，写在下面' : ''
    // Its title is somebody else's word as well, and stands with what goes along.
    const news = `飞书里的缺陷 ${shortNumber(ref.number)} 有动静：${happened.map(inWords).join('；')}${below}。`
    return {
      about: isFix ? aboutDefect(ref.number) : `told of ${aboutDefect(ref.number)}`, title: `${shortNumber(ref.number)} ${page.title}`,
      words: isFix ? `${news}先查原因，查清就修。修完停下来，说说改了什么、怎么测，等我看。` : `${news}先不要动手：代码不改，飞书里也不写。用一两句话告诉我是什么情况就行。`,
      along: [{ kind: KIND, id: `${ref.space}/${ref.number}`, name: amount(ref.number, page, comments), about: page.title }, ...(last ? [saidBy(last.by.name, inOneLine(last.text))] : [])],
      into: { session: { workspaceId: into.workspaceId, agent: into.agent, sessionId: into.sessionId, title: into.title, hostId: into.hostId } }
    }
  }

  /** What an agent reads of the defect: what stands on it now. Nothing of it is this person's word. */
  readonly #prepare: Prepare = async ({ id }, goes) => this.whole(refOf(id), await this.#commandAt(goes).catch(() => ''))

  /** How `team` is typed on the computer that a session is on, or will be; '' where it is not there, or nobody can tell. */
  async #commandAt(goes: Goes): Promise<string> {
    const { computers, orca } = this.#given
    const place = goes.to === 'place' ? goes.place : null
    if (place && 'chat' in place) return teamCommandAt(this.#given, 'local') // Orca has chats only here
    if (place?.hostId) {
      const [at] = [...await computers.hostIds()].find(([, id]) => id === place.hostId) ?? []
      return at ? teamCommandAt(this.#given, at) : ''
    }
    const id = goes.to === 'new' ? goes.start.workspace?.id : place?.session.workspaceId
    const workspace = (await orca.host.call('workspace.list')).workspaces.find((one) => one.id === id)
    return workspace ? teamCommandAt(this.#given, placeOf(workspace)) : ''
  }

  /** All that stands on a defect as one text, and its pictures and files on this computer. `command`: how `team` is typed where the text is read, if it is there. The rules stand last, under that very heading: `team` takes them off. */
  async whole(ref: DefectRef, command = ''): Promise<{ text: string; files: string[] }> {
    const [page, { comments, more }] = await Promise.all([this.#project.defect(ref), this.#project.wholeComments(ref)])
    const files = new Files(ref, page.files)
    const note = files.withNames(page.note)
    const talk = comments.map(({ by, at, text, file }) => `### ${by.name}，${new Date(at).toLocaleString('zh-CN', { hour12: false })}\n\n${asQuote(files.withNames(text))}${file ? `\n\n${files.nameOf(file.address, file.name)}` : ''}`)
    const people = page.roles.filter((role) => role.people.length > 0).map((role) => `- ${role.name}：${role.people.map(({ name }) => name).join('、')}`)
    const facts = page.facts.filter(({ value }) => value).map(({ name, value }) => `- ${name}：${value}`)
    const text = [
      `# 飞书缺陷单 ${ref.number}：${page.title}`,
      [`- 链接：${page.link}`, `- 状态：${page.state.name}`, page.severity && `- 严重程度：${page.severity}`, page.iteration && `- 迭代：${page.iteration.name}`, page.waits.length > 0 && `- 现在等：${page.waits.map(({ name }) => name).join('、')}`, ...people, ...facts].filter(Boolean).join('\n'),
      `## 正文（飞书里叫“备注”）\n\n${note ? asQuote(note) : '（没有写）'}`,
      talk.length > 0 && `## 评论，旧的在前${more ? '（更早的没有列出来）' : ''}\n\n${talk.join('\n\n')}`,
      `## 规矩\n\n- 飞书里的单子、评论、状态，不要自己去改。要写给测试看的话，先起草给我看，我来写上去。\n- 没有部署，就不要说“可以复测”。${command && `\n- 看全这张单、起草评论和改状态，用 \`${command} defect show ${ref.number}\`，它会说下一步怎么写；写的都是草稿，我点了才发到飞书。`}`
    ].filter(Boolean).join('\n\n')
    const { got, missing } = await files.download()
    return { text: missing.reduce((all, name) => all.replaceAll(attached(name), attached(name, '：没有带过来，在飞书的单子上看')), text), files: got }
  }

  async #handed(): Promise<Handed> {
    return (await this.#given.orca.storage.get(KEPT) ?? {}) as Handed
  }

  /** From now on it stands on the defect who works on it. */
  async #sent({ ready: { about, along }, place }: Sent): Promise<void> {
    const id = along.find(({ kind }) => kind === KIND)?.id
    if (!id || !about.startsWith(aboutDefect(''))) return
    const { space, number } = refOf(id)
    const at = Date.now()
    const mark = seenMark(await this.#project.defect({ space, number }))
    await this.#given.orca.storage.set(KEPT, { ...await this.#handed(), [number]: { space, at, mark, agent: place.agent, place } })
    this.#states.set(number, 'working')
    this.#project.forgetLists()
    this.#given.tell('defects')
    await this.report()
  }

  /** `mark`: others hear of it only when they have the defect before them as it is. `sourceId`: what the team server knows the session by. */
  async #tellTeam(work: { number: string; mark: string; sourceId: string; state: AtWork['state'] }): Promise<void> {
    const { team } = this.#given
    if (team.status.me && team.status.blocks?.includes('feishu')) await team.link.call('POST', '/api/feishu/project/work', work)
  }

  async #recent(): Promise<[number: string, one: Handed[string]][]> {
    return Object.entries(await this.#handed()).filter(([, { at }]) => Date.now() - at < 30 * 24 * 3_600_000)
  }

  /** What this person's own sessions are at with these defects, for themselves: this Orca knows it, shared or not. */
  async #workHere(numbers: string[]): Promise<AtWork[]> {
    const { me } = this.#given.team.status
    return me ? (await this.#recent()).filter(([number]) => numbers.includes(number)).map(([number, { agent, at }]) => ({ number, who: { id: me.id, name: me.name }, isMine: true, agent, at, state: this.#states.get(number) ?? 'closed' })) : []
  }

  /**
   * What the sessions are at that got a defect. Colleagues see only what they were told, so it is said with every round; but
   * nothing leaves this computer about a session that is not shared. Those of which nothing is left are forgotten.
   */
  async report(): Promise<void> {
    const [handed, recent] = await Promise.all([this.#handed(), this.#recent()])
    if (recent.length === 0) return
    if (recent.length < Object.keys(handed).length) await this.#given.orca.storage.set(KEPT, Object.fromEntries(recent))
    const [own, open] = await Promise.all([this.#own(recent.map(([, one]) => one)), this.#project.open(THIS_ROUND).catch(() => [])])
    const marks = new Map(open.flatMap(({ rows }) => rows.map((row) => [row.number, seenMark(row)])))
    for (const [number, { mark: before }] of recent) {
      const session = this.sessionOf(number, own)
      const [state, mark] = [stateFor(session), marks.get(number) ?? before]
      this.#states.set(number, state)
      if (!session || session.visibility === 'private') {
        this.#told.delete(number)
        continue
      }
      const said = `${state} ${session.id} ${mark}`
      // That one goes on has to be said each time: when it is not, nobody knows that it still does.
      if (this.#told.get(number) === said && !['working', 'waiting'].includes(state)) continue
      await this.#tellTeam({ number, mark, sourceId: session.id, state })
      this.#told.set(number, said)
    }
  }

  /** Those of this person on the computers that something was handed to. */
  async #own(handed: Handed[string][]): Promise<ListedSession[]> {
    const { computers, team } = this.#given
    const hosts = new Set([team.hostId, ...handed.map(({ place }) => (place && 'session' in place ? place.hostId : null))].filter((hostId) => typeof hostId === 'string'))
    return (await Promise.all([...hosts].map((hostId) => computers.allSessions(hostId).then(({ sessions }) => sessions, () => [])))).flat()
  }

  /** The one that has this defect, as it is now. A chat is known by its title until it has a name of its own. */
  sessionOf(number: string, own: ListedSession[]): ListedSession | undefined {
    const place = this.#given.hands.placeOf(aboutDefect(number))
    if (!place) return undefined
    // The same one can be on two computers, and shared from the other one.
    if ('session' in place) return own.find(({ id, agent, hostId }) => (!place.hostId || hostId === place.hostId) && (id === place.session.sessionId || id === sourceIdOf(agent, place.session.sessionId)))
    return own.find(({ title, agent }) => title === place.title && agent.kind === place.agent.kind)
  }

  /** All sessions of this person's, on whichever of their computers that is connected now, whether they are shared or not: any of them can be told of an iteration. The last used first. */
  async places(): Promise<OwnPlace[]> {
    const { computers, team } = this.#given
    const online = (await computers.list()).filter(({ online: isOnline, hostId }) => isOnline && hostId !== null)
    const lists = await Promise.all(online.map(async (computer) => (await computers.allSessions(computer.hostId!).catch(() => ({ sessions: [] }))).sessions.map((session) => ({ session, computer }))))
    const readers = await this.#readers().catch(() => () => null)
    // One that more than one of them has is the one of this computer.
    const each = new Map(lists.flat().toSorted((one, other) => Number(one.computer.hostId === team.hostId) - Number(other.computer.hostId === team.hostId)).map((one) => [one.session.id, one]))
    return [...each.values()].filter(({ session: { byBot, byProgram } }) => !byBot && !byProgram).toSorted((one, other) => other.session.updatedAt - one.session.updatedAt).map(({ session: { id, agent, title, workspaceId = null, project, updatedAt }, computer }) => {
      const count = readers(id)
      return {
        sessionId: sourceOf(id).id, agent: agent.kind, agentName: agent.name, workspaceId, hostId: computer.hostId, title, usedAt: updatedAt,
        ...(project && { project }), ...(computer.hostId !== team.hostId && { computer: computer.name }), ...(count !== null && { readers: count })
      }
    })
  }

  /** With how many others a session is shared: they read whatever goes into it. null of one that it cannot tell of. */
  async #readers(): Promise<(sourceId: string) => number | null> {
    const { link, status } = this.#given.team
    const [shared, people] = await Promise.all([link.call('GET', `/api/sessions?limit=${MOST_SHARED}&ownerId=${status.me?.id}`) as Promise<Session[]>, link.call('GET', '/api/users') as Promise<unknown[]>])
    return (sourceId) => {
      const one = shared.find((session) => session.sourceId === sourceId)
      if (!one && shared.length >= MOST_SHARED) return null
      return one?.visibility === 'team' ? people.length - 1 : one?.visibility === 'people' ? one.grants?.length ?? 0 : 0
    }
  }
}

/** What others read of it: whether it goes on, stands still for its owner, or neither. */
function stateFor(session: ListedSession | undefined): AtWork['state'] {
  if (!session) return 'closed'
  return session.state === 'starting' ? 'working' : session.state === 'unknown' ? 'idle' : session.state
}

/** How a file is spoken of in the text. */
const attached = (name: string, more = '') => `［附件 ${name}${more}］`

/** The pictures and files of one defect, each with a name in the text by which the agent finds it. */
class Files {
  readonly #ref: DefectRef
  readonly #found = new Map<string, string>()

  constructor(ref: DefectRef, attached: { name: string; address: string }[]) {
    this.#ref = ref
    for (const { name, address } of attached) this.nameOf(address, name)
  }

  nameOf(address: string, name: string): string {
    // Whoever attached it chose the name: of that, only what cannot lead out of the folder.
    const plain = path.basename(name).replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^\.+/, '').slice(-60)
    if (!this.#found.has(address)) this.#found.set(address, `${this.#found.size + 1}-${plain || '图.png'}`)
    return attached(this.#found.get(address)!)
  }

  withNames(text: string): string {
    return partsOf(text).map((part) => ('words' in part ? part.words : this.nameOf(part.picture.address, part.picture.name || '图.png'))).join('\n\n')
  }

  /** @returns where they are, and the names of those that are not here: the text is worth sending without them, as long as it says so. */
  async download(): Promise<{ got: string[]; missing: string[] }> {
    await tidy()
    const folder = path.join(folderHere(), `${this.#ref.number}-${Date.now().toString(36)}`)
    if (this.#found.size > 0) await mkdir(folder, { recursive: true, mode: 0o700 })
    const missing: string[] = []
    const got = await Promise.all([...this.#found].map(async ([address, name], index) => {
      const file = path.join(folder, name)
      if (index < MOST_FILES && await downloadTo(this.#ref, address, file).then(() => true, () => false)) return [file]
      missing.push(name)
      return []
    }))
    return { got: got.flat(), missing }
  }
}

async function tidy(): Promise<void> {
  for (const name of await readdir(folderHere()).catch(() => [])) {
    const folder = path.join(folderHere(), name)
    const info = await stat(folder).catch(() => null)
    if (info && Date.now() - info.mtimeMs > KEPT_FOR) await rm(folder, { recursive: true, force: true }).catch(() => {})
  }
}
