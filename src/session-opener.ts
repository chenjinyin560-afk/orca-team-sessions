/**
 * Opens a session that Orca lists, in the order in which Orca's own history does it: goes to where it runs, or to the chat
 * that has it; or goes on with it in a new chat; and where Orca has no chat for it, or a terminal is wanted, in a terminal.
 * That is one in its workspace, where Orca resumes it, or one that goes to the folder first that the session is about. It
 * never starts one in another folder without a word, or one that runs already a second time. One that is in a chat stays
 * there, and goes on in a terminal only as a copy.
 */
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaWorkerApi } from 'orca/worker'
import { CLAUDE, IN_HISTORY, isTraced, nameOf } from './agents'
import { elsewhere, type Elsewhere } from './elsewhere'
import { NoChatError, ORCA, OrcaChats, type Chat } from './orca-chats'
import type { OrcaSessions } from './orca-sessions'
import { OrcaWindow } from './orca-window'
import { folderOf, isRoot, placeOf, wayInto } from './places'
import type { InChat, InOrca, Setup, Way } from './protocol'
import { isCopied } from './session-files'
import { isPlainId } from './session-line'
import { until } from './until'
import { COMPUTER, nameOfWorkspace, NO_TRACE, NotOpenedError, SessionStarter, type Started, type Workspace } from './session-starter'

/** `sought`: what is in the command line of its agent and of no other. */
type Begun = Started & { sought: string }

/**
 * What the program on a computer knows of a session: the terminal that it is in; or the workspace that its folder is in, and
 * whether it runs, in whichever terminal, which it can tell of Claude's alone.
 */
export type Whereabouts = { terminalId: string } | { workspaceId: string | null; isOpen: boolean } | There
/**
 * The same of one on another computer. `isOpen`: null where the program there cannot tell. `start` starts it in a terminal
 * there, and gives that; it is asked only when the session is not known to run. `movedTo`: see `Started`.
 */
type There = { isOpen: boolean | null; start: () => Promise<string>; movedTo?: string }

/** What is typed into a new terminal takes a while to run, the longer the more its shell does first: for so long an agent is not missed in it. */
const STARTING = 20_000
/** The same on another computer, where nobody sees whether the agent is there. */
const STARTING_THERE = 2 * 60_000
/** Orca has no limit of its own for bringing something to the front; mostly it takes less than a second. */
const BRING_LIMIT = 10_000
/** Orca lists a folder that was just added a moment later. */
const ADDED_LIMIT = 10_000
/** Two that write into one session mix it up. */
const openElsewhere = ({ program, isInOrca }: Elsewhere = {}) => new NotOpenedError(isInOrca ? '这个会话正在另一个 Orca 的聊天里开着。到那边接着用；要在这里打开，先把那边关掉' : program
  ? `这个会话正在${program}里开着，不在 Orca 里。到那边接着用；要在 Orca 里打开，先把那边关掉`
  : '这个会话正开着，但不在 Orca 的终端里。到你打开它的地方接着用；要在 Orca 里打开，先把那边关掉')

/** What Orca calls it when the workspace of a chat is no longer one of its own. */
const WORKSPACE_GONE = 'agent_session_workspace_removed'
/** All was asked for, and Orca's window is still somewhere else. */
class NotShownError extends Error {
  readonly workspaceId: string

  constructor(workspaceId: string) {
    super(`the window does not show ${workspaceId}`)
    this.workspaceId = workspaceId
  }
}
/** Of a session whose folder is gone, as Orca says it of a terminal: 原来的文件夹不在了，所以开在这里. */
const movedWords = (workspace: string) => `原来的文件夹不在了，所以开在这里：工作区「${workspace}」`
/** The same of one that a chat has: Orca lets no other chat go on with that, and the copy is another session, which nobody shared. */
const COPIED = '这是带着全部对话另开的一份，没有共享；原来那个聊天在 Orca 里开不起来了'

const NO_WAY_IN = {
  gone: '这个会话没开着，它原来的文件夹不在了，可能删掉、改名或者挪走了，所以没有自动打开。请主人先自己打开它，再发',
  running: '这个会话在主人 Orca 的一个终端里开着，但看不出是哪一个，消息送不进去。主人关掉那个终端以后，再发',
  outside: '这个会话正在主人的 Orca 外面开着，消息送不进去。主人在那边关掉它以后，再发',
  inTerminal: '这个会话正开在主人的一个终端里，这种 AI 工具在终端里收不了送进去的话。主人关掉那个终端以后再发，它会自己在 Orca 的聊天里接着',
  onlyTerminals: '这个会话在主人经 SSH 或 WSL 连着的电脑上，Orca 在那里只能给它开终端，话送不进去。请主人直接到那个终端里说',
  noWorkspace: '这个会话没开着，它的文件夹没有加到主人的 Orca 里，所以没有自动打开。请主人先在 Orca 里打开它一次，再发',
  noChat: '这个会话没开着，主人的 Orca 没能把它开成聊天，话送不进去。请主人自己打开它看看'
}

/**
 * A message cannot be put into a session that is closed as far as is known. The words go through the team server to whoever
 * wrote it, so they do not say which folder it is. `gone`: that is not there any more, and where to go on with the session
 * then is for its owner to say, by opening it. `inTerminal`, `onlyTerminals`, `noWorkspace` and `noChat` are of other agents
 * than Claude, into which words get in one of Orca's chats alone.
 */
export class NoWayInError extends Error {
  readonly code = 'no_way_in'
  readonly why: keyof typeof NO_WAY_IN

  constructor(why: keyof typeof NO_WAY_IN) {
    super(NO_WAY_IN[why])
    this.why = why
  }
}

/** What is asked otherwise than through Orca's plugin interface. Tests have their own. */
const OUTSIDE = { ...COMPUTER, ...ORCA, elsewhere }

export class SessionOpener {
  readonly #orca: OrcaWorkerApi
  readonly #sessions: OrcaSessions
  readonly #computer: typeof OUTSIDE
  readonly #starter: SessionStarter
  readonly #chats: OrcaChats
  readonly #window: OrcaWindow
  /**
   * By what was pressed, a session or a copy of one: the terminal that was begun for it here. That of a session only until
   * Orca hears of the session itself: of Codex, with the first thing that is said in it.
   */
  readonly #begun = new Map<string, Begun>()
  readonly #opening = new Map<string, Promise<InChat | null>>()
  /** The same of what is opened for a message, and does not come to the front. */
  readonly #behind = new Map<string, Promise<boolean>>()
  /** What was pressed last. What takes longer does not come in front of it. */
  #pressed = ''
  /** Until what was brought to the front last is there, however that went. */
  #bringing: Promise<unknown> = Promise.resolve()

  constructor(orca: OrcaWorkerApi, sessions: OrcaSessions, computer = OUTSIDE) {
    this.#orca = orca
    this.#sessions = sessions
    this.#computer = computer
    this.#starter = new SessionStarter(orca, computer)
    this.#chats = new OrcaChats(computer, (line) => orca.log(line))
    this.#window = new OrcaWindow(orca, computer.askRuntime)
    orca.events.on('agent.status.changed', ({ sessionId, workspaceId, workspaceListId = workspaceId }) => (sessionId && workspaceListId ? this.#heardOf(sessionId, workspaceListId) : undefined))
  }

  /** What was begun here for a session counts no more from when Orca lists that, and says itself where it is. */
  async #heardOf(sessionId: string, workspaceId: string): Promise<void> {
    const begun = [...this.#begun].filter(([, { sought }]) => sought === sessionId)
    if (begun.length === 0 || !await this.#sessions.lists(sessionId, workspaceId)) return
    for (const [what, one] of begun) if (this.#begun.get(what) === one) this.#begun.delete(what)
  }

  /**
   * Whoever presses while it is being opened waits for the same. `setup`: for a chat that is begun for it; in a terminal
   * Orca resumes it as its agent has it. @returns what is to be said of where it went on; null when there is nothing to say
   */
  open(session: InOrca, way: Way = 'chat', setup: Setup = {}): Promise<InChat | null> {
    return this.#once(nameOf(session.agent, session.sessionId), (what) => this.#open(what, session, false, way, setup))
  }

  /** The same for one that the program on a computer has read, and that has to be found first. It is not found when it is pressed, but that is when it counts as pressed. */
  openOwn(agent: string, sessionId: string, find: () => Promise<Whereabouts>, way: Way = 'chat'): Promise<InChat | null> {
    return this.#once(nameOf(agent, sessionId), async (what) => {
      const found = await find()
      if ('terminalId' in found) return this.#focus(what, found.terminalId)
      if ('start' in found) return this.#openThere(what, sessionId, found)
      return this.#open(what, { workspaceId: found.workspaceId, agent, sessionId }, found.isOpen, way)
    })
  }

  /**
   * Has a session that is closed go on, for a message that is to be put into it: in what a press would open it in, and
   * not once more when somebody presses it meanwhile. Nothing comes to the front by that, as its owner may be typing
   * elsewhere. One of another agent than Claude goes on in a chat, and nowhere else: words get into no terminal of theirs.
   * `added`: its owner wrote the message, so its folder may become a project of Orca's where it is none; it is told which.
   * @returns whether it is in a chat now
   * @throws NoWayInError where its folder is gone, or a terminal of Orca's has it already, and it is not known which; and of
   *   another agent than Claude wherever it is in no chat
   */
  async openBehind(agent: string, sessionId: string, find: () => Promise<Whereabouts>, added?: (folder: string) => void): Promise<boolean> {
    const what = nameOf(agent, sessionId)
    await this.#opening.get(what)?.catch(() => {})
    const going = this.#behind.get(what)
    // It is opened for somebody else's words now, for whom no folder is added.
    if (going && added) return going.catch((error) => {
      if (!(error instanceof NoWayInError) || error.why !== 'noWorkspace') throw error
      return this.openBehind(agent, sessionId, find, added)
    })
    const opening = going ?? this.#openBehind(what, { agent, sessionId }, find, added).finally(() => this.#behind.delete(what))
    this.#behind.set(what, opening)
    return opening
  }

  /** A chat that nobody knows as a session yet, as one that was just begun, comes to the front. */
  async showChat(id: string): Promise<void> {
    await this.#once(`chat ${id}`, (what) => this.#bring(what, { id, workspaceId: null, title: null }))
  }

  /** Whether a session that is closed can go on nowhere before its owner has said where, as its folder is gone. One that a chat has goes on there only where its agent works in the folder of the chat, whichever the session was about; Claude does not. */
  async needsPlace(session: Pick<InOrca, 'agent' | 'sessionId'>): Promise<boolean> {
    return await this.#starter.isFolderGone(session) && (session.agent === CLAUDE.kind || await this.#chats.find(session.sessionId) === null)
  }

  /** Makes the folder that a session is about a project of Orca's, in which there are chats for it then. @returns that folder */
  async addFolder({ agent, sessionId }: Pick<InOrca, 'agent' | 'sessionId'>): Promise<string> {
    const going = isTraced(agent) && isPlainId(sessionId) ? await this.#starter.trace(agent, sessionId) : null
    if (!going) throw new NotOpenedError(`${NO_TRACE}。到 Orca 左边栏里自己添加那个文件夹`)
    const { folder } = going
    if (!await this.#computer.hasFolder(folder)) throw new NotOpenedError(`找不到文件夹 ${folder}，可能删掉、改名或者挪走了`)
    // Orca takes a folder for a repository unless it is told that it is none.
    const kind = await this.#computer.hasFolder(path.join(folder, '.git')) ? 'git' : 'folder'
    await this.#computer.askOrca('repo', 'add', '--path', folder, '--kind', kind).catch((error: Error) => {
      this.#orca.log(`没能把 ${folder} 加到 Orca：${error.message}`)
      throw new NotOpenedError(`Orca 没有加上文件夹 ${folder}。到 Orca 左边栏里自己添加它`)
    })
    return folder
  }

  async #openBehind(what: string, { agent, sessionId }: Omit<InOrca, 'workspaceId'>, find: () => Promise<Whereabouts>, added?: (folder: string) => void): Promise<boolean> {
    const found = await find()
    if (agent !== CLAUDE.kind) return this.#chatBehind(what, { agent, sessionId }, found, added)
    const begun = this.#begun.get(what)
    if ('terminalId' in found || found.isOpen) return false
    if ('start' in found) {
      // Whether it runs there, nothing here can see: a shell can take long before it does what was typed, and nobody writes that down meanwhile.
      if (begun && (Date.now() - begun.at < STARTING_THERE || found.isOpen === null)) return false
      if (found.movedTo) throw new NoWayInError('gone')
      this.#begun.set(what, { terminalId: await found.start(), at: Date.now(), sought: sessionId })
      return false
    }
    if (begun && await this.#isThere(begun)) return false
    if (await this.#chats.find(sessionId)) return true
    const session = { workspaceId: found.workspaceId, agent, sessionId }
    if (await this.#outside(session, false)) throw new NoWayInError('outside')
    if (await this.#starter.isFolderGone(session)) throw new NoWayInError('gone')
    const workspace = await this.#placeForChat(session)
    const chat = workspace ? await this.#chats.open(session.agent, session.sessionId, workspace.id).catch((error: Error) => error) : new NoChatError('cannot')
    if (!(chat instanceof Error)) return true
    if (!(chat instanceof NoChatError)) throw chat
    // One that a terminal has already is not begun in another one as well: two would write into one session.
    if (chat.why === 'running') throw new NoWayInError('running')
    this.#begun.set(what, { ...await this.#starter.begin(session), sought: sessionId })
    return false
  }

  /**
   * Of another agent than Claude: in the workspace of the very folder that it was about. Codex works in the folder of the
   * workspace, so in one around it, or in whichever is in front, what somebody writes would be done to other files.
   */
  async #chatBehind(what: string, { agent, sessionId }: Omit<InOrca, 'workspaceId'>, found: Whereabouts, added?: (folder: string) => void): Promise<true> {
    const begun = this.#begun.get(what)
    if ('terminalId' in found || (begun && await this.#isThere(begun))) throw new NoWayInError('inTerminal')
    const session = { workspaceId: null, agent, sessionId }
    // Whether it runs, Orca knows, and what else is seen of it. A chat that had it before is found, too, while a terminal has it.
    const place = await this.#sessions.whereIs(session)
    if (place?.terminalId) throw new NoWayInError('inTerminal')
    if (await this.#chats.find(sessionId)) return true
    if ('start' in found) throw new NoWayInError('onlyTerminals')
    if (place) throw new NoWayInError('inTerminal')
    if (await this.#outside(session, false)) throw new NoWayInError('outside')
    if (await this.#starter.isFolderGone(session)) throw new NoWayInError('gone')
    const going = isTraced(agent) && isPlainId(sessionId) ? await this.#starter.trace(agent, sessionId) : null
    if (!going) throw new NoWayInError('noChat')
    const workspace = await this.#workspaceOf(going.folder) ?? await this.#addPlaceFor(session, going.folder, added)
    await this.#chats.open(agent, sessionId, workspace.id).catch((error: Error) => {
      if (!(error instanceof NoChatError)) throw error
      this.#orca.log(`没能为一条消息把 ${agent} 会话 ${sessionId} 开成聊天：${error.why} ${error.message}`)
      throw new NoWayInError(error.why === 'running' ? 'inTerminal' : 'noChat')
    })
    return true
  }

  /** The workspace on this computer whose folder is this very one. */
  async #workspaceOf(folder: string): Promise<Workspace | undefined> {
    const { workspaces } = await this.#orca.host.call('workspace.list', { includeStatus: true })
    return workspaces.find((one) => placeOf(one) === 'local' && wayInto(folderOf(one), folder) === '')
  }

  /**
   * The workspace of a session's folder that is none of Orca's yet, once it is added. Not a whole disk or share, nor the home
   * folder or what is around that: Orca would go through all that is in there, and that is for its owner to want.
   */
  async #addPlaceFor(session: Pick<InOrca, 'agent' | 'sessionId'>, folder: string, added?: (folder: string) => void): Promise<Workspace> {
    const isTooMuch = async () => isRoot(folder) || wayInto(folder, homedir()) !== null || await this.#computer.isMounted(folder)
    if (!added || await isTooMuch()) throw new NoWayInError('noWorkspace')
    await this.addFolder(session).catch(() => { throw new NoWayInError('noWorkspace') }) // why is in the log
    let found: Workspace | undefined
    await until(ADDED_LIMIT, async () => {
      found = await this.#workspaceOf(folder)
      return found
    })
    if (!found) throw new NoWayInError('noWorkspace')
    added(folder)
    return found
  }

  /** Goes on in a terminal with a copy of one that is in a chat, which stays as it is. Whoever asks again gets to that terminal, as long as the copy goes on in it. */
  async copy(session: InOrca): Promise<void> {
    await this.#once(`a copy of ${nameOf(session.agent, session.sessionId)}`, (what) => this.#copy(what, session))
  }

  #once(what: string, work: (what: string) => Promise<InChat | void>): Promise<InChat | null> {
    this.#pressed = what
    const isDone = this.#behind.get(what)?.catch(() => {}) ?? Promise.resolve()
    const opening = this.#opening.get(what) ?? isDone.then(() => work(what)).then((found) => found ?? null).finally(() => this.#opening.delete(what))
    this.#opening.set(what, opening)
    return opening
  }

  async #open(what: string, session: InOrca, isOpen: boolean, way: Way, setup: Setup = {}): Promise<InChat | void> {
    const { sessionId } = session
    try {
      // Looked up first: Orca may hear of the session itself while it is asked where that is, and say neither.
      const begun = this.#begun.get(what)
      const place = await this.#sessions.whereIs(session)
      if (place?.terminalId) return await this.#focus(what, place.terminalId)
      if (await this.#goBack(what, begun)) return
      const chat = await this.#chats.find(sessionId)
      const outside = await this.#outside(session, chat !== null || (session.agent === CLAUDE.kind && Boolean(place)))
      if (outside) throw openElsewhere(outside)
      if (chat) return await this.#inChat(what, session, chat, way === 'terminal' ? '它在 Orca 的聊天里，已经切过去了' : '')
      if (place) throw new NotOpenedError(`它在 Orca 里开着，但不知道是哪个标签。${await this.#toFront(what, place.workspaceId) ? '已经切到它的工作区，在那里的标签里找它' : IN_HISTORY}`)
      if (isOpen) throw openElsewhere()
      const inChat = way === 'chat' ? await this.#asChat(what, session, setup) : null
      if (inChat && !(inChat instanceof NoChatError)) return inChat
      const now = await this.#starter.begin(session)
      this.#begun.set(what, { ...now, sought: sessionId })
      await this.#focus(what, now.terminalId)
      if (now.movedTo) return { said: movedWords(now.movedTo), copy: null }
      if (inChat) return await this.#insteadOf(inChat, session) ?? undefined
    } catch (error) {
      if (error instanceof NotOpenedError && error.terminalId) await this.#focus(what, error.terminalId).catch(() => {})
      throw this.#whyNot(error as Error & { code?: string }, session)
    }
  }

  /** One that cannot be looked for is taken not to be there: else it would never be opened where that does not work. */
  #outside(session: InOrca, isInChat: boolean): Promise<Elsewhere | null> {
    return this.#computer.elsewhere(session, isInChat).catch((error: Error) => {
      this.#orca.log(`没能看出 ${session.agent} 会话 ${session.sessionId} 是不是在 Orca 外面开着：${error.message}`)
      return null
    })
  }

  /** What runs on another computer cannot be looked up from here: whether the session does is what the program there said. Where that cannot tell, what was begun is taken to run, as two would write into one session. */
  async #openThere(what: string, sessionId: string, { isOpen, start, movedTo }: There): Promise<InChat | void> {
    if (await this.#goBack(what, this.#begun.get(what), async () => isOpen !== false)) return
    if (isOpen) throw openElsewhere()
    const terminalId = await start()
    this.#begun.set(what, { terminalId, at: Date.now(), sought: sessionId })
    await this.#focus(what, terminalId)
    if (movedTo) return { said: movedWords(movedTo), copy: null }
  }

  async #copy(what: string, session: InOrca): Promise<void> {
    await this.#toCopy(what, session).catch((error: Error & { code?: string }) => { throw this.#whyNot(error, session) })
  }

  /** @param what was pressed: a copy, or the session itself @returns the workspace that it goes on in as its own folder is gone, if it was begun now */
  async #toCopy(what: string, session: InOrca): Promise<string | undefined> {
    const copy = `a copy of ${nameOf(session.agent, session.sessionId)}`
    const begun = this.#begun.get(copy)
    // Orca knows a copy by a name that the agent gave it, which is not known here, but also by the terminal.
    if (begun && await this.#sessions.hasAgentIn(begun.terminalId)) return void await this.#focus(what, begun.terminalId)
    if (await this.#goBack(what, begun)) return
    const now = await this.#starter.beginCopy(session)
    this.#begun.set(copy, now)
    await this.#focus(what, now.terminalId)
    return now.movedTo
  }

  async #focus(what: string, terminalId: string): Promise<void> {
    await this.#inFront(what, () => this.#orca.host.call('terminal.focus', { terminalId }))
  }

  /**
   * One after the other: Orca takes longer over a workspace than over a terminal, and what is done last stays in front.
   * Whether this was pressed last counts when its turn has come. @returns whether it was, and so was brought there
   */
  #inFront(what: string, bring: () => Promise<unknown>): Promise<boolean> {
    const brought = this.#bringing.then(async () => {
      if (this.#pressed !== what) return false
      await bring()
      return true
    })
    // One that Orca never answers holds up nobody for longer than this.
    this.#bringing = Promise.race([brought.catch(() => {}), sleep(BRING_LIMIT, undefined, { ref: false })])
    return brought
  }

  /** To the terminal that was begun for it here, as long as its agent is there. @returns whether it could */
  async #goBack(what: string, begun: Begun | undefined, runs?: () => Promise<boolean>): Promise<boolean> {
    if (!begun || !await this.#isThere(begun, runs)) return false
    return this.#focus(what, begun.terminalId).then(() => true, () => false)
  }

  /** Whether the agent is there that was begun in this terminal, which stays open after it has ended. */
  async #isThere({ at, sought }: Begun, runs = () => this.#starter.runs(sought)): Promise<boolean> {
    return Date.now() - at < STARTING || runs()
  }

  /** Goes on with it in a chat, and brings that to the front. @returns what is to be said, or why there is no chat for it */
  async #asChat(what: string, session: InOrca, setup: Setup): Promise<InChat | NoChatError> {
    const workspace = await this.#placeForChat(session)
    if (!workspace) return new NoChatError('cannot')
    const chat = await this.#chats.open(session.agent, session.sessionId, workspace.id, setup).catch((error: Error) => error)
    if (chat instanceof NoChatError && chat.why === 'running') throw new NotOpenedError('它正在 Orca 的一个终端里开着，但不知道是哪一个。在 Orca 里找到那个终端，在那里接着用；要换成聊天，先把那个终端关掉，再点一次')
    if (chat instanceof NoChatError) return chat
    if (chat instanceof Error) throw chat
    this.#begun.delete(what)
    return this.#inChat(what, session, chat, await this.#movedTo(workspace, session))
  }

  /** Its own workspace, or the one in front, as Orca does it. What is on another computer, or in WSL, Orca goes on with in a terminal alone: null. */
  async #placeForChat(session: InOrca): Promise<Workspace | null> {
    const workspace = await this.#starter.placeFor(session)
    return workspace && placeOf(workspace) === 'local' && isPlainId(session.sessionId) ? workspace : null
  }

  /** Codex goes on in the workspace of its chat, whichever folder the session was about; every other agent stays in that folder, or Orca refuses. @returns what is to be said of that */
  async #movedTo(workspace: Workspace, { agent, sessionId }: InOrca): Promise<string> {
    const going = agent === 'codex' ? await this.#starter.trace(agent, sessionId) : null
    if (going && await this.#starter.isFolderGone({ agent, sessionId })) return movedWords(nameOfWorkspace(workspace))
    return !going || wayInto(folderOf(workspace), going.folder) === '' ? '' : `这个聊天在工作区「${nameOfWorkspace(workspace)}」里接着聊，它原来的文件夹是 ${going.folder}`
  }

  /** What is to be said of a terminal in which it goes on because there is no chat for it. Of an agent or a computer that has none in Orca there is nothing to say. */
  async #insteadOf({ why, message }: NoChatError, { agent, sessionId }: InOrca): Promise<InChat | null> {
    if (why === 'cannot') return null
    if (why === 'trouble') return { said: `${message}，所以开在了终端里。点那个终端上方的“在聊天中继续”，就能换成聊天`, copy: null }
    const going = isTraced(agent) ? await this.#starter.trace(agent, sessionId) : null
    return { said: `它的文件夹${going ? ` ${going.folder} ` : ''}没有加到 Orca 里，所以只能开在终端里`, copy: null, ...(going && { folder: going.folder }) }
  }

  /** `said`: what there is to say besides, once it is in front. A copy goes on where the session itself belongs. Orca's command names the workspace of the chat in another way than its list of workspaces does, in which that is looked for. */
  async #inChat(what: string, session: InOrca, chat: Chat, said: string): Promise<InChat> {
    const trouble = await this.#bring(what, chat).then(() => null, (error: Error) => error)
    if (trouble) this.#orca.log(`没能切到 ${session.agent} 会话 ${session.sessionId} 的聊天：${trouble.message}`)
    const copy = isCopied(session.agent) ? session : null
    if (copy && trouble?.message.includes(WORKSPACE_GONE) && await this.#starter.isFolderGone(session)) {
      const workspace = await this.#toCopy(what, session)
      return { said: `${workspace ? `${movedWords(workspace)}。` : ''}${COPIED}`, copy: null }
    }
    return { said: trouble ? await this.#notInFront(what, trouble, chat) : said, copy }
  }

  /** The chat comes to the front, with its tab there again if that was closed. */
  async #bring(what: string, chat: Chat): Promise<void> {
    const workspaceId = await this.#chats.reopen(chat)
    await this.#inFront(what, async () => {
      if (!await this.#window.show(workspaceId, () => this.#chats.select(chat, workspaceId))) throw new NotShownError(workspaceId)
    })
  }

  /**
   * Of a chat that did not come to the front by itself: the workspace in which it is open does, for an Orca that cannot do
   * more. @returns where it is, and what to press next
   */
  async #notInFront(what: string, trouble: Error, { workspaceId, title }: Chat): Promise<string> {
    if (trouble.message.includes(WORKSPACE_GONE)) return `它在 Orca 的聊天里，但那个聊天的工作区已经从 Orca 里去掉了。把那个文件夹加回 Orca，再点一次`
    const place = trouble instanceof NotShownError ? trouble.workspaceId : workspaceId
    if (place === null) return `它在 Orca 的聊天里，聊天标签关着，Orca 没有重新打开它。再点一次；还是不行，就${IN_HISTORY}`
    const tab = `点聊天标签${title ? `“${title}”` : ''}就能接着用`
    if (!(trouble instanceof NotShownError) && await this.#toFront(what, place)) return `它在 Orca 的聊天里。已经切到它的工作区，${tab}`
    const name = await this.#nameOf(place).catch(() => null)
    return `它在 Orca 的聊天里${name ? `，在工作区「${name}」` : ''}。Orca 的窗口没有切过去：再点一次；还是不行，就在 Orca 左边栏里点${name ? '这个' : '它的'}工作区，${tab}`
  }

  /** What people know the workspace of a chat by. Orca names it here in another way than in its list, but both have its folder. */
  async #nameOf(workspaceId: string): Promise<string | null> {
    const folder = workspaceId.split('::').slice(1).join('::')
    const { workspaces } = await this.#orca.host.call('workspace.list')
    const found = workspaces.find((one) => one.id === workspaceId || (folder && placeOf(one) === 'local' && wayInto(folderOf(one), folder) === ''))
    return found ? nameOfWorkspace(found) : null
  }

  /** @returns whether it is in front now: not when something else was pressed meanwhile */
  #toFront(what: string, workspaceId: string): Promise<boolean> {
    let isShown = false
    return this.#inFront(what, async () => { isShown = await this.#window.show(workspaceId) }).then((isBrought) => isBrought && isShown, (error: Error) => {
      this.#orca.log(`没能切到工作区 ${workspaceId}：${error.message}`)
      return false
    })
  }

  #whyNot(error: Error & { code?: string }, { agent, sessionId }: InOrca): NotOpenedError {
    if (error instanceof NotOpenedError) return error
    this.#orca.log(`没有打开 ${agent} 会话 ${sessionId}：${error.message}`)
    if (error.code === 'consent_required' || error.code === 'capability_denied') return new NotOpenedError('Orca 没有允许这个插件打开会话。到 Orca 左边的“插件”里批准，再点一次')
    if (error.code === 'cut_off') return new NotOpenedError('Orca 没有及时回答，可能已经开了。先到 Orca 里看一眼，没有的话再点一次')
    if (/--shell .* cannot be applied/.test(error.message)) return new NotOpenedError('它在 Windows 上，而 Orca 里现在这个工作区的终端开在 WSL 里。切到一个终端开在 Windows 上的工作区，再点一次')
    return new NotOpenedError(`Orca 没有打开它，原因记在 Orca 左边“插件 → 团队会话”的日志里。过一会儿再点一次；还是不行，就${IN_HISTORY}`)
  }
}
