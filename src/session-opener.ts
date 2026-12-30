/**
 * Opens a session that Orca lists, in the order in which Orca's own history does it: goes to where it runs, or to the chat
 * that has it; or goes on with it in a new chat; and where Orca has no chat for it, or a terminal is wanted, in a terminal.
 * That is one in its workspace, where Orca resumes it, or one that goes to the folder first that the session is about. It
 * never starts one in another folder without a word, or one that runs already a second time. One that is in a chat stays
 * there.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaWorkerApi } from 'orca/worker'
import { logged, wentWrong } from '../host/reports/why.mjs'
import { hasEnded } from './agent-ended'
import { CLAUDE, goesOnInChat, IN_HISTORY, nameOf } from './agents'
import { elsewhere, type Elsewhere } from './elsewhere'
import { NoChatError, ORCA, OrcaChats, type Chat } from './orca-chats'
import type { OrcaSessions } from './orca-sessions'
import { OrcaWindow } from './orca-window'
import { folderOf, nameOfFolder, placeOf, wayInto } from './places'
import type { InChat, InOrca, Setup, Way } from './protocol'
import { isPlainId } from './session-line'
import { SessionPlaces } from './session-place'
import { addedWords } from './worker/writing'
import { COMPUTER, nameOfWorkspace, NotOpenedError, SessionStarter, type Started, type Workspace } from './session-starter'
import { until } from './until'

/** `sought`: what is in the command line of its agent and of no other. */
type Begun = Started & { sought: string }

/**
 * What the program on a computer knows of a session: the terminal that it is in; or the workspace that its folder is in, and
 * whether it runs, in whichever terminal, which it can tell of Claude's alone.
 */
export type Whereabouts = { terminalId: string } | { workspaceId: string | null; isOpen: boolean } | There
/**
 * The same of one on another computer. `isOpen`: null where the program there cannot tell. `start` starts it in a terminal
 * there, and gives that; it is asked only when the session is not known to run. `movedTo`: see `Started`. `from`: its folder is in
 * none of Orca's projects there, and the terminal is one of this workspace, from which it goes to that folder.
 */
type There = { isOpen: boolean | null; start: () => Promise<string>; movedTo?: string; from?: string }

/** Has a session go on in another folder, as its own is gone, or in this workspace of its own folder. @returns what it is called there, and what is to be said of that */
type MovesOn = (staysIn?: string) => Promise<{ workspaceId: string; sessionId: string; said: string }>

/** What is typed into a new terminal takes a while to run, the longer the more its shell does first: for so long an agent is not missed in it. */
const STARTING = 20_000
/** The same on another computer, where nobody sees whether the agent is there. */
const STARTING_THERE = 2 * 60_000
/** One that does not find its session ends as soon as it runs. For so long it is looked, each time after so long without a word of it from Orca. */
const [ENDS_WITHIN, LOOK_AFTER] = [10_000, 2_000]
/** Orca has no limit of its own for bringing something to the front; mostly it takes less than a second. */
const BRING_LIMIT = 10_000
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
/** Of one that a chat has, whose workspace and folder are gone: Orca starts that chat never again, and lets no other one go on with the session. */
const CHAT_OVER = '它原来的文件夹和工作区都不在了，那个聊天在 Orca 里开不起来了。点“接管”，带着全部对话另开一份'

/** The same where the folder is there. To add that anew does not help: Orca gives it another name then than the chat knows. */
const CHAT_LOST = '那个聊天的工作区从 Orca 里去掉了，那个聊天在 Orca 里开不起来了。点“接管”，带着全部对话另开一份'

/** Orca's command adds a project on this computer only, or on one that runs an Orca of its own. */
export const CANNOT_ADD_THERE = '在 SSH 电脑和 WSL 里，Orca 只让人在它自己的窗口里加'

const NO_WAY_IN = {
  gone: '这个会话没开着，它原来的文件夹不在了，可能删掉、改名或者挪走了，所以没有自动打开。请主人先自己打开它，再发',
  running: '这个会话在主人 Orca 的一个终端里开着，但看不出是哪一个，消息送不进去。主人关掉那个终端以后，再发',
  outside: '这个会话正在主人的 Orca 外面开着，消息送不进去。主人在那边关掉它以后，再发',
  inTerminal: '这个会话正开在主人的一个终端里，这种 AI 工具在终端里收不了送进去的话。主人关掉那个终端以后再发，它会自己在 Orca 的聊天里接着',
  onlyTerminals: '这个会话在主人经 SSH 或 WSL 连着的电脑上，Orca 在那里只能给它开终端，话送不进去。请主人直接到那个终端里说',
  noWorkspace: '这个会话没开着，它的文件夹没能自动加到主人的 Orca 里（整个主文件夹、整个盘不会自己加），所以没有打开。请主人自己把那个文件夹加到 Orca，再发',
  noChat: '这个会话没开着，主人的 Orca 没能把它开成聊天，话送不进去。请主人自己打开它看看',
  cannot: '这种 AI 的旧会话，Orca 开不成聊天，话送不进去。主人自己在 Orca 的聊天里开着它时，才能接着聊；要接着做，点“接管”'
}

/**
 * A message cannot be put into a session that is closed as far as is known. The words go through the team server to whoever
 * wrote it, so they do not say which folder it is. `gone`: that is not there any more, and where to go on with the session
 * then is for its owner to say, by opening it. `inTerminal`, `onlyTerminals`, `noWorkspace`, `noChat` and `cannot` are of other agents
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
  readonly #places: SessionPlaces
  readonly #window: OrcaWindow
  /**
   * By what was pressed: the terminal that was begun for it here. That of a session only until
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
    this.#chats = new OrcaChats(computer, orca.log)
    this.#places = new SessionPlaces(orca, computer)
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

  /**
   * Whether the agent has ended again that was begun here in a terminal for a session just now, as one does that does not find it. Only for an
   * agent of which Orca hears as soon as it runs, as of Claude: of any other it is waited for in vain. Where it cannot be seen, it is not known to have ended.
   */
  async hasEndedAtOnce({ workspaceId, agent, sessionId }: InOrca & { workspaceId: string }): Promise<boolean> {
    const what = nameOf(agent, sessionId)
    const begun = this.#begun.get(what)
    if (!begun) return false
    const isHeardOf = async () => (await this.#orca.host.call('agents.list', { workspaceId })).agents.some((one) => one.sessionId === sessionId)
    try {
      for (const end = Date.now() + ENDS_WITHIN; Date.now() < end;) {
        if (await until(LOOK_AFTER, isHeardOf)) return false
        if (!await hasEnded(begun.terminalId, this.#computer.askOrca)) continue
        this.#begun.delete(what) // the next press starts it anew
        return true
      }
    } catch (error) {
      wentWrong(this.#orca.log, `没能看出 ${agent} 会话 ${sessionId} 的终端里还有没有它`, error)
    }
    return false
  }

  /** The same for one that the program on a computer has read, and that has to be found first. It is not found when it is pressed, but that is when it counts as pressed. */
  openOwn(agent: string, sessionId: string, find: () => Promise<Whereabouts>, movesOn?: MovesOn): Promise<InChat | null> {
    return this.#once(nameOf(agent, sessionId), async (what) => {
      const found = await find()
      if ('terminalId' in found) return this.#focus(what, found.terminalId)
      if ('start' in found) return this.#openThere(what, sessionId, found)
      return this.#open(what, { workspaceId: found.workspaceId, agent, sessionId }, found.isOpen, 'chat', {}, movesOn)
    })
  }

  /**
   * Has a session that is closed go on, for a message that is to be put into it: in what a press would open it in, and
   * not once more when somebody presses it meanwhile. Nothing comes to the front by that, as its owner may be typing
   * elsewhere. One of another agent than Claude goes on in a chat, and nowhere else: words get into no terminal of theirs.
   * Where its folder is none of Orca's projects, it becomes one, whoever wrote: its owner has nothing to do for that. `added` is told which.
   * @returns whether it is in a chat now
   * @throws NoWayInError where its folder is gone, or a terminal of Orca's has it already, and it is not known which; and of
   *   another agent than Claude wherever it is in no chat
   */
  async openBehind(agent: string, sessionId: string, find: () => Promise<Whereabouts>, added: (folder: string) => void = () => {}): Promise<boolean> {
    const what = nameOf(agent, sessionId)
    await this.#opening.get(what)?.catch(() => {})
    const opening = this.#behind.get(what) ?? this.#openBehind(what, { agent, sessionId }, find, added).finally(() => this.#behind.delete(what))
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

  /**
   * Where a session goes on for words that its chat could not take for want of a workspace, see `CHAT_LOST`: in the one of its
   * very folder, which is added where Orca has it not. @returns null where its chat lacks nothing, or there is no such place
   */
  async placeOfLost({ agent, sessionId }: Pick<InOrca, 'agent' | 'sessionId'>, added: (folder: string) => void): Promise<Workspace | null> {
    const chat = await this.#chats.find(sessionId)
    const folder = chat && this.#chats.isLost(chat) ? await this.#starter.folderOf({ agent, sessionId }) : null
    return folder ? this.#places.forWords(folder, agent, added).catch((error: Error) => {
      wentWrong(this.#orca.log, `没能给 ${agent} 会话 ${sessionId} 找到换聊天的工作区`, error)
      return null
    }) : null
  }

  /** Whether the chat that has a session, and rests, can never go on: its folder is gone, and Orca shows it no more, or its agent works in that folder alone. */
  async #isOver(session: InOrca, chat: Chat): Promise<boolean> {
    if (!await this.#starter.isFolderGone(session)) return false
    return session.agent === CLAUDE.kind || this.#chats.reopen(chat).then(() => false, ({ message }: Error) => message.includes(WORKSPACE_GONE))
  }

  async #openBehind(what: string, { agent, sessionId }: Omit<InOrca, 'workspaceId'>, find: () => Promise<Whereabouts>, added: (folder: string) => void): Promise<boolean> {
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
    const known = { workspaceId: found.workspaceId, agent, sessionId }
    if (await this.#outside(known, false)) throw new NoWayInError('outside')
    if (await this.#starter.isFolderGone(known)) throw new NoWayInError('gone')
    const folder = found.workspaceId ? null : await this.#starter.folderOf(known)
    const session = { ...known, workspaceId: found.workspaceId ?? (folder ? (await this.#places.forWords(folder, agent, added))?.id ?? null : null) }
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
   * Of another agent than Claude: in the workspace of its folder, see `SessionPlaces.of`. In whichever is in front, what
   * somebody writes would be done to other files.
   */
  async #chatBehind(what: string, { agent, sessionId }: Omit<InOrca, 'workspaceId'>, found: Whereabouts, added: (folder: string) => void): Promise<true> {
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
    const folder = await this.#starter.folderOf(session)
    if (!folder) throw new NoWayInError('noChat')
    // No folder is added for an agent that Orca would refuse then all the same.
    const workspace = goesOnInChat({ kind: agent }) ? await this.#places.forWords(folder, agent, added) : await this.#places.of(folder, agent)
    if (!workspace) throw new NoWayInError(goesOnInChat({ kind: agent }) ? 'noWorkspace' : 'cannot')
    await this.#chats.open(agent, sessionId, workspace.id).catch((error: Error) => {
      if (!(error instanceof NoChatError)) throw error
      wentWrong(this.#orca.log, `没能为一条消息把 ${agent} 会话 ${sessionId} 开成聊天（${error.why}）`, error)
      throw new NoWayInError(error.why === 'running' ? 'inTerminal' : error.why === 'cannot' ? 'cannot' : 'noChat')
    })
    return true
  }

  #once(what: string, work: (what: string) => Promise<InChat | void>): Promise<InChat | null> {
    this.#pressed = what
    const isDone = this.#behind.get(what)?.catch(() => {}) ?? Promise.resolve()
    const opening = this.#opening.get(what) ?? isDone.then(() => work(what)).then((found) => found ?? null).finally(() => this.#opening.delete(what))
    this.#opening.set(what, opening)
    return opening
  }

  async #open(what: string, session: InOrca, isOpen: boolean, way: Way, setup: Setup = {}, movesOn?: MovesOn): Promise<InChat | void> {
    const { sessionId } = session
    let added = ''
    try {
      // Looked up first: Orca may hear of the session itself while it is asked where that is, and say neither.
      const begun = this.#begun.get(what)
      const place = await this.#sessions.whereIs(session)
      if (place?.terminalId) return await this.#focus(what, place.terminalId)
      if (await this.#goBack(what, begun)) return
      const chat = await this.#chats.find(sessionId)
      const outside = await this.#outside(session, chat !== null || (session.agent === CLAUDE.kind && Boolean(place)))
      if (outside) throw openElsewhere(outside)
      const anew = async (staysIn?: string): Promise<InChat> => {
        const { said, ...next } = await movesOn!(staysIn)
        const found = await this.#open(what, { ...next, agent: session.agent }, false, way)
        return { isChat: found?.isChat ?? false, said: [added, said, found?.said].filter(Boolean).join('。') }
      }
      if (chat && movesOn && !place && await this.#isOver(session, chat)) return await anew()
      if (chat) {
        const inChat = await this.#inChat(what, session, chat, way === 'terminal' ? '它在 Orca 的聊天里，已经切过去了' : '')
        if (inChat) return inChat
        if (!movesOn || place || isOpen) return { said: CHAT_LOST, isChat: true }
        const { workspaceId } = await this.#places.forPress({ ...session, workspaceId: null }, await this.#starter.folderOf(session), (folder) => { added = addedWords(nameOfFolder(folder)) })
        return workspaceId ? await anew(workspaceId) : { said: CHAT_LOST, isChat: true }
      }
      if (place) throw new NotOpenedError(`它在 Orca 里开着，但不知道是哪个标签。${await this.#toFront(what, place.workspaceId) ? '已经切到它的工作区，在那里的标签里找它' : IN_HISTORY}`)
      if (isOpen) throw openElsewhere()
      const at = session.workspaceId ? session : await this.#places.forPress(session, await this.#starter.folderOf(session), (folder) => { added = addedWords(nameOfFolder(folder)) })
      const inChat = way === 'chat' ? await this.#asChat(what, at, setup) : null
      if (inChat && !(inChat instanceof NoChatError)) return { ...inChat, said: [added, inChat.said].filter(Boolean).join('。') }
      const now = await this.#starter.begin(at)
      this.#begun.set(what, { ...now, sought: sessionId })
      await this.#focus(what, now.terminalId)
      if (now.movedTo) return { said: movedWords(now.movedTo), isChat: false }
      const said = [added, inChat && await this.#insteadOf(inChat, session)].filter(Boolean).join('。')
      if (said) return { said, isChat: false }
    } catch (error) {
      if (error instanceof NotOpenedError && error.terminalId) await this.#focus(what, error.terminalId).catch(() => {})
      const why = this.#whyNot(error as Error & { code?: string }, session)
      if (added) why.message += `。${added}` // it is among their projects now, whatever else went wrong
      throw why
    }
  }

  /** One that cannot be looked for is taken not to be there: else it would never be opened where that does not work. */
  #outside(session: InOrca, isInChat: boolean): Promise<Elsewhere | null> {
    return this.#computer.elsewhere(session, isInChat).catch((error: Error) => {
      wentWrong(this.#orca.log, `没能看出 ${session.agent} 会话 ${session.sessionId} 是不是在 Orca 外面开着`, error)
      return null
    })
  }

  /** What runs on another computer cannot be looked up from here: whether the session does is what the program there said. Where that cannot tell, what was begun is taken to run, as two would write into one session. */
  async #openThere(what: string, sessionId: string, { isOpen, start, movedTo, from }: There): Promise<InChat | void> {
    if (await this.#goBack(what, this.#begun.get(what), async () => isOpen !== false)) return
    if (isOpen) throw openElsewhere()
    const terminalId = await start()
    this.#begun.set(what, { terminalId, at: Date.now(), sought: sessionId })
    await this.#focus(what, terminalId)
    if (movedTo) return { said: movedWords(movedTo), isChat: false }
    if (from) return { said: `它的文件夹没有加到 Orca：${CANNOT_ADD_THERE}。所以开在工作区「${from}」的终端里，已经进到它的文件夹`, isChat: false }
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
    return await this.#inChat(what, session, chat, await this.#movedTo(workspace, session)) ?? { said: CHAT_LOST, isChat: true }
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
  async #insteadOf({ why, message }: NoChatError, session: InOrca): Promise<string> {
    if (why === 'cannot') return ''
    if (why === 'trouble') return `${message}，所以开在了终端里。点那个终端上方的“在聊天中继续”，就能换成聊天`
    const folder = await this.#starter.folderOf(session)
    const isWhole = folder !== null && await this.#places.isTooMuch(folder)
    return `它的文件夹${folder ? ` ${folder} ` : ''}${isWhole ? '是整个主文件夹或者整个盘，不会自己加到 Orca' : '没有加到 Orca 里'}，所以只能开在终端里`
  }

  /** `said`: what there is to say besides, once it is in front. Orca's command names the workspace of the chat in another way than its list of workspaces does, in which that is looked for. @returns null where the workspace of the chat is gone, and its folder is there */
  async #inChat(what: string, session: InOrca, chat: Chat, said: string): Promise<InChat | null> {
    const trouble = await this.#bring(what, chat).then(() => null, (error: Error) => error)
    if (trouble?.message.includes(WORKSPACE_GONE)) return await this.#starter.isFolderGone(session) ? { said: CHAT_OVER, isChat: true } : null
    if (trouble) wentWrong(this.#orca.log, `没能切到 ${session.agent} 会话 ${session.sessionId} 的聊天`, trouble)
    return { said: trouble ? await this.#notInFront(what, trouble, chat) : said, isChat: true }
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
      logged(this.#orca.log, `没能切到工作区 ${workspaceId}：${error.message}`, { what: '没能切到一个工作区', error })
      return false
    })
  }

  #whyNot(error: Error & { code?: string }, { agent, sessionId }: InOrca): NotOpenedError {
    if (error instanceof NotOpenedError) return error
    wentWrong(this.#orca.log, `没有打开 ${agent} 会话 ${sessionId}`, error)
    if (error.code === 'consent_required' || error.code === 'capability_denied') return new NotOpenedError('Orca 没有允许这个插件打开会话。到 Orca 左边的“插件”里批准，再点一次')
    if (error.code === 'cut_off') return new NotOpenedError('Orca 没有及时回答，可能已经开了。先到 Orca 里看一眼，没有的话再点一次')
    if (/--shell .* cannot be applied/.test(error.message)) return new NotOpenedError('它在 Windows 上，而 Orca 里现在这个工作区的终端开在 WSL 里。切到一个终端开在 Windows 上的工作区，再点一次')
    return new NotOpenedError(`Orca 没有打开它，原因记在 Orca 左边“插件 → 团队会话”的日志里。过一会儿再点一次；还是不行，就${IN_HISTORY}`)
  }
}
