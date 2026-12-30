/**
 * Answers an Orca as a “remote Orca” does (`orca environment add`), and has nothing but the sessions that colleagues share with
 * one person: they stand on the left of that Orca, one below the other, and open as its own chats, with the files of each to be
 * looked at (files.mjs). There are no terminals here and no settings, and nobody's Orca is reached: what is asked for besides is refused, in quiet.mjs.
 *
 * This file only speaks the protocol. Who somebody is and what is theirs to see comes from outside (`personOf`), so that it can run
 * on everybody's own computer for one person, or on the team server for all of them. What it says is version 3 of Orca's runtime
 * protocol, written after Orca's source (https://github.com/stablyai/orca, MIT, at 302b45e6, see ORCA-LICENSE): the shapes are in
 * src/shared/remote-runtime/session-graph/ and src/shared/agent-session/agent-session-wire.ts, the methods in
 * src/main/runtime/rpc/methods/.
 */
import { createHash, randomUUID } from 'node:crypto'
import http from 'node:http'
import { wentWrong } from '../reports/why.mjs'
import { createForAgents, MAIL_CAPABILITIES } from './by-agents.mjs'
import { FILES_CAPABILITIES } from './files.mjs'
import { inParts, lastPart } from './rows.mjs'
import { NOT_HERE, quietAnswer, Refused, REFUSED } from './quiet.mjs'
import { accept, hostSide, isToken, pairingCode } from './wire.mjs'

export const MACHINE = '团队会话'
/** What this one says that it can do. An Orca leaves the rest alone. */
const CAPABILITIES = [
  'remote-runtime.shared-control.v1', 'pairing.e2ee-v2-token-capabilities.v1', 'pairing.e2ee-v2-aes256gcm.v1',
  'session-tabs.authoritative-inventory.v1', 'session-tabs.close-intent.v1', 'session-tabs.empty-worktree-answer.v1', 'session-tabs.placeholder-settles.v1',
  'agent-session.structured.v1', 'agent-session.structured.claude.v1', 'agent-session.structured.registered-agents.v1', 'agent-session.status-feed.v1', 'agent-session.turn-item.v1',
  'agent-session.permission-modes.v1', // or Orca asks for this machine's settings before it lets anybody write
  'pairing.ticket-exchange.v1', // the login of the pairing code is good for the first minutes alone
  'agent-activity.marks.v1', // so that nothing of a colleague's is news in one's own Orca: see `marks`
  'agent-session.conversation-stop.v1', // or it can only stop a turn that it knows the name of
  'network.portForward.v1', // the addresses in a conversation: see previews.mjs
  ...FILES_CAPABILITIES, ...MAIL_CAPABILITIES
]
const PING = 15_000
/** So many connections may be there at once that have not said yet who they are. */
const STRANGERS = 16
export const PATIENCE = {
  /** A line that is gone for a moment is no news: the link tries again by itself. */
  cut: 5_000,
  /** So long what is said in a session is kept here after nobody looks at it any more: whoever goes to another tab comes back. */
  kept: 5 * 60_000,
  /** What could not be read is read again after so long. */
  again: 3_000
}
/** Later than any turn: whatever begins is read already. */
const ALWAYS_READ = Date.UTC(2100, 0)
const OVER = 4001

/**
 * @typedef {object} Session see names.mjs for who and where, contents.mjs for what is said in it
 * @property {string} id @property {number} since when it began @property {string} agent Orca's word for whose it is @property {string} title @property {string} owner
 * @property {'working' | 'waiting' | 'idle' | 'closed'} state
 * @property {boolean} isLost nothing gets there now @property {string} lost why, in a sentence of its own; '' where something does
 * @property {boolean} mayWrite whether its owner lets this person write into it
 * @property {boolean} [isGone] not shared any more: nothing is in it but a line that says so
 * @property {boolean} [isPutAway] and nobody has it on their screen, so it is not listed. Whoever still asks for it gets that line: an Orca goes on showing what it had of one that it is refused
 *
 * @typedef {object} Person
 * @property {{ colleagues: () => { id: string, name: string, hiddenAt?: number, projects: { name: string, sessions: Session[] }[] }[], session: (id: string) => Session | null, bring: (sharedId: string) => Promise<Session | null>, hide: (id: string) => void, hideColleague: (id: string, at: number | null) => void }} names
 * @property {ReturnType<typeof import('./contents.mjs').createContents>} contents
 * @property {ReturnType<typeof import('./files.mjs').createFiles>} files
 * @property {ReturnType<typeof import('./queues.mjs').createQueues>} queues
 * @property {ReturnType<typeof import('./chat-now.mjs').createChatNow>} chatNow
 * @property {ReturnType<typeof import('./acts.mjs').createActs>} acts @property {ReturnType<typeof import('./previews.mjs').createPreviews>} previews
 * @property {(listener: (what: { list?: boolean, sessionId?: string, files?: boolean }) => void) => void} onChange
 *
 * @param {object} about
 * @param {number} about.port 0: any that is free
 * @param {string} [about.bind] on somebody's own computer nobody else gets to it
 * @param {string} [about.address] how an Orca gets here, where that is not `ws://<bind>:<port>`
 * @param {{ publicKey: Buffer, secretKey: Buffer }} about.keys kept: an Orca knows this machine by them
 * @param {(token: string) => Person | null} about.personOf whose login this is; null: not let in, or not any more
 * @param {(token: string, next: string) => boolean} [about.trades] an Orca that was added with a code asks for a login that nobody but it has seen,
 *   and has one ready; whether it gets that. Until it comes with it, both are good
 * @param {string | Promise<string>} about.version of an Orca. One that is older than the Orca that asks is said to need an update. Until it is known whoever comes is
 *   let in, and waits for all that they ask: an Orca comes as soon as it starts, and where nobody is it tries again only after ever longer waits
 * @param {() => void} [about.onDrawn] the window of an Orca asks who is here, to draw them. What only adds this machine to its list does not
 * @param {(line: string) => void} [about.log]
 */
export async function openMachine({ port, bind = '127.0.0.1', address, keys, personOf, trades = () => false, version, onDrawn = () => {}, log = () => {} }) {
  const runtimeId = randomUUID()
  /** Somebody -> what they see, however many windows of theirs are connected. */
  const views = new Map()
  let ofOrca = null
  const isKnown = Promise.resolve(version).then((known) => { ofOrca = known })
  isKnown.catch(() => {}) // for whoever opened this
  const viewOf = (person) => views.get(person) ?? views.set(person, viewFor(person, { runtimeId, version: () => ofOrca, log, trades, onDrawn })).get(person)
  const [sockets, strangers] = [new Set(), new Set()]

  const server = http.createServer((_, response) => response.writeHead(404).end())
  server.on('upgrade', (request, tcp, head) => {
    if (request.headers.origin || strangers.size >= STRANGERS) return tcp.destroy() // a page in a browser is no Orca
    const socket = accept(request, tcp, head)
    sockets.add(socket)
    strangers.add(socket)
    const beat = setInterval(socket.ping, PING)
    tcp.on('close', () => {
      clearInterval(beat)
      sockets.delete(socket)
      strangers.delete(socket)
    })
    hostSide(socket, {
      keys, isKnown: (token) => personOf(token) !== null,
      onOpen(caller) {
        strangers.delete(socket)
        caller.view = viewOf(personOf(caller.token))
        caller.view.comes(caller)
      },
      onRequest: (caller, said) => void (ofOrca === null ? isKnown.then(() => caller.view.asked(caller, said), () => {}) : caller.view.asked(caller, said)),
      onClose: (caller) => caller.view.goes(caller)
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, bind, resolve)
  })
  return {
    port: server.address().port,
    address: address ?? `ws://${bind}:${server.address().port}`,
    codeFor: (token) => pairingCode({ endpoint: address ?? `ws://${bind}:${server.address().port}`, deviceToken: token, publicKeyB64: keys.publicKey.toString('base64') }),
    /** Whether an Orca is connected. */
    isUsed: () => sockets.size > strangers.size,
    /** Has this person's Orca go to one of these sessions. @param {Person} person @param {string} sessionId @returns {boolean} whether a window of it is there to be told */
    brings: (person, sessionId) => views.get(person)?.brings(sessionId) ?? false,
    /** Whether that Orca has the chat of it open. @param {Person} person @param {string} sessionId @returns {boolean} */
    isOpen: (person, sessionId) => views.get(person)?.isOnScreen(sessionId) ?? false,
    /** This login is over: whoever is here with it is put out, and does not get in again. */
    forgets(token) {
      for (const view of views.values()) view.ends(token)
    },
    close() {
      for (const view of views.values()) view.ends()
      for (const socket of sockets) socket.destroy()
      return new Promise((resolve) => server.close(resolve))
    }
  }
}

/** Everything that is asked and told for one person. @param {Person} person */
function viewFor({ names, contents, files, queues, chatNow, acts, previews, onChange }, { runtimeId, version, log, trades, onDrawn }) {
  const epoch = randomUUID()
  /** Raised with every change of the list: an Orca drops what is older than what it has. */
  let edition = 1
  const callers = new Set()
  /** What stays open: { caller, id, method, params, epoch?, told? } */
  const streams = new Set()
  /** Project -> the session that is in front there. */
  const inFront = new Map()
  /** Session -> the timer that lets go of what is said in it. */
  const leaving = new Map()

  const result = (caller, id, value) => caller.send(JSON.stringify({ id, ok: true, result: value, _meta: { runtimeId } }))
  const refusal = (caller, id, { code, message }) => caller.send(JSON.stringify({ id, ok: false, error: { code: code ?? 'runtime_error', message }, _meta: { runtimeId } }))

  // ----- on the left: a colleague, their projects, the sessions in them -----

  /** Until an Orca that has just started is connected, it has nothing of a project but this, and calls both it and its colleague by the last piece (workspace-terminal-placeholders.ts in its source). */
  const pathOf = (...words) => `/team/${words.join('的 ').replace(/[\\/]/g, '∕')}`
  const projects = () => names.colleagues().flatMap((colleague) => colleague.projects.map((project, n) => {
    const path = pathOf(colleague.name, project.name)
    return { ...project, n, path, colleague, key: `${colleague.id}::${path}` }
  }))
  const projectOf = (selector) => {
    const key = String(selector ?? '').replace(/^id:/, '')
    return projects().find((one) => one.key === key) ?? null
  }
  const needProject = (selector) => projectOf(selector) ?? fail('selector_not_found', NOT_HERE)
  /** `gitRemoteIdentity` null: it was looked for, and there is none. Without that Orca searches GitHub and GitLab here with every word typed into its own search, and says below it that these cannot be searched. */
  const repoOf = ({ id, name, hiddenAt }) => ({ id, path: pathOf(name), displayName: name, badgeColor: '#6b7280', addedAt: 1, kind: 'git', gitRemoteIdentity: null, connectionId: null, externalWorktreeVisibility: 'show', ...(typeof hiddenAt === 'number' && { hiddenAt }) })
  /** `lastActivityAt` 0: whoever has their projects in the order of what was used last has their own ones first. */
  const worktreeOf = ({ key, colleague, name, path, n }) => ({
    id: key, instanceId: key, repoId: colleague.id, displayName: name, displayNameMode: 'fixed', comment: '', linkedIssue: null, linkedPR: null, linkedLinearIssue: null,
    isArchived: false, isUnread: false, isPinned: false, sortOrder: n, lastActivityAt: 0, path, head: '', branch: '', isBare: false, isMainWorktree: false
  })
  const tabId = (id) => `team-${id}`
  /**
   * The chats of a project: the one that somebody went on with last is in front, and the tabs keep their places, the oldest
   * first, as in Orca. One that is not shared any more has no row on the left, and stays while it is on the screen.
   */
  function tabsOf(project) {
    const front = project.sessions.find(({ id }) => id === inFront.get(project.key)) ?? project.sessions[0]
    const tabs = project.sessions.toSorted((one, other) => one.since - other.since || one.id.localeCompare(other.id)).map(({ id, title, shownAs = title, agent }) => ({ type: 'agent-session', id: tabId(id), title: shownAs, sessionId: id, agent, isActive: id === front?.id }))
    const group = `team-${createHash('sha256').update(project.key).digest('hex').slice(0, 16)}`
    const active = front ? tabId(front.id) : null
    return {
      worktree: project.key, worktreeInstanceId: project.key, publicationEpoch: epoch, snapshotVersion: edition,
      activeGroupId: front ? group : null, activeTabId: active, activeTabType: front ? 'agent-session' : null,
      tabGroups: front ? [{ id: group, activeTabId: active, tabOrder: tabs.map(({ id }) => id) }] : [], tabGroupLayout: front ? { type: 'leaf', groupId: group } : null, tabs
    }
  }
  const inventory = () => ({ snapshots: projects().map(tabsOf), authoritative: true })
  /** An Orca names a chat by its tab, or by the session in it. */
  const sessionIn = (project, tab) => project.sessions.find(({ id }) => [tabId(id), `agent-session:${id}`, id].includes(tab) || String(tab).endsWith(`-${id}`))

  // ----- what a session is at -----

  /**
   * An Orca says “needs you” of what waits for an approval, and rings its bell for a turn that ended. Neither is so for a
   * colleague's session: only its owner can answer, and what they get done is no news. So one is at work or it is at rest,
   * as one that nobody has asked anything yet; that it waits, or cannot be reached, stands in front of its name.
   */
  function statusOf(session, project) {
    const isAtWork = session.state === 'working' && !session.isLost
    const { tool } = session
    return {
      sessionId: session.id, workspaceId: project.key, agent: session.agent, status: isAtWork ? 'working' : null, latestPrompt: session.latestPrompt ?? session.title, lastAssistantMessage: lineOf(session),
      ...(isAtWork && { hostExecutionOwned: true, hostExecutionPhase: 'ready', ...(tool && { toolName: tool.name, toolInput: tool.input }) }), ...(session.model && { model: session.model }),
      conversationName: nameOf(session), conversationNameSource: 'user', forkedFrom: null, keepRunningOnClose: true, launchDirectory: [project.path, files.folderOf(session)].filter(Boolean).join('/'), updatedAt: session.at, statusStartedAt: session.stateAt ?? session.at
    }
  }
  function lineOf({ owner, lost, state, asks, said, title }) {
    if (lost) return lost
    if (state === 'waiting') return `在等 ${owner}${asks?.input ? `：${asks.input}` : ' 确认'}`
    return said ?? title
  }
  const statuses = () => projects().flatMap((project) => project.sessions.filter(({ isGone }) => !isGone).map((session) => statusOf(session, project)))
  /** Of a row that is gone Orca keeps the name, and has it on the tab for as long as that is open: so one that is taken back is given another. */
  const allStatuses = () => ({
    type: 'snapshot', sessions: statuses(),
    conversationNames: projects().flatMap(({ sessions }) => sessions.filter(({ isGone }) => isGone).map(({ id, title }) => ({ sessionId: id, conversationName: title, conversationNameSource: 'user', forkedFrom: null })))
  })

  /** Orca lets a remote machine keep what of its agents has been read. Here all of it always is. */
  const marks = () => ({ epoch, revision: edition, reset: true, marks: { acknowledgedAgentsByPaneKey: Object.fromEntries(statuses().map(({ sessionId }) => [paneOf(sessionId), ALWAYS_READ])) } })

  // ----- a chat -----

  const need = (id) => names.session(id) ?? fail('session_not_found', '这个会话已经不共享给你了。')
  const cursor = (session, sequence) => ({ epoch: session.epoch, sequence })
  /** How far a session has come. It never goes back while its `epoch` is the same: an Orca drops all that comes with less than it has, also that a line under the conversation is gone. */
  const headOf = ({ items, head = items.at(-1)?.sequence ?? 0 }) => head
  /** Nothing in it is for this person to answer: what its owner is asked stands in words under the conversation. */
  const nowOf = (session) => ({ working: session.state === 'working' && !session.isLost, actionablePromptIds: [], latestTurn: session.turn ?? null })
  /** What waits for its turn, in Orca's words. */
  const queueIn = (session) => {
    const { cards, pause } = queues.of(session)
    return { queuedMessages: cards, queuePause: pause, nextQueuedMessageId: null }
  }
  const restOf = (session) => ({ backgroundTasks: null, ...queueIn(session) })

  function pageOf(session, { direction = 'tail', cursor: from, limit = 200 } = {}) {
    const { items } = session
    const fits = direction === 'before' ? items.filter(({ sequence }) => sequence < from.sequence) : direction === 'after' ? items.filter(({ sequence }) => sequence > from.sequence) : items
    const shown = direction === 'after' ? (inParts(fits, limit)[0] ?? []) : lastPart(fits, limit)
    const [oldest, newest] = [shown[0], shown.at(-1)].map((one) => (one ? cursor(session, one.sequence) : null))
    return {
      sessionId: session.id, epoch: session.epoch, fence: 1, direction, items: shown, removedItemIds: [], submissions: session.submissions ?? [],
      window: { oldest, newest, nextCursor: (direction === 'after' ? newest : oldest) ?? from ?? cursor(session, 0) }, liveCursor: cursor(session, headOf(session)),
      hasOlder: direction !== 'after' && (shown.length < fits.length || Boolean(session.hasOlder)), hasNewer: direction === 'after' && shown.length < fits.length,
      ...restOf(session), hostNow: Date.now(), ...nowOf(session)
    }
  }
  async function history({ sessionId, ...how }) {
    const session = need(sessionId)
    await opened(session)
    if (how.direction === 'before' && session.hasOlder && !session.items.some(({ sequence }) => sequence < how.cursor.sequence)) await contents.older(session)
    left(sessionId) // unless it is followed as well
    return how.cursor && how.cursor.epoch !== session.epoch ? { ok: false, reset: 'epoch_changed', page: pageOf(session), fence: 1 } : { ok: true, page: pageOf(session, how) }
  }

  function opened(session) {
    clearTimeout(leaving.get(session.id))
    leaving.delete(session.id)
    files.opened(session)
    return session.isGone ? undefined : contents.open(session)
  }
  /** Nobody looks at it: after a while what is said in it is let go of, and one that is not shared any more is no longer listed. Not at once: an Orca also stops and begins anew with the chat on the screen. */
  function left(sessionId) {
    if (isOnScreen(sessionId)) return
    const session = names.session(sessionId)
    if (session) queues.leaves(session)
    if (session) chatNow.leaves(session)
    if (!session || session.isPutAway) return
    clearTimeout(leaving.get(sessionId))
    const timer = setTimeout(() => {
      leaving.delete(sessionId)
      if (isOnScreen(sessionId)) return // it was opened while this Orca was still reading it for the first time
      if (session.isGone) names.hide(sessionId)
      else contents.close(session)
    }, PATIENCE.kept)
    timer.unref()
    leaving.set(sessionId, timer)
  }
  const isOnScreen = (sessionId) => [...streams].some(({ method, params }) => method === 'agentSession.subscribe' && params.sessionId === sessionId)
  /** Not shared any more: one that nobody has on their screen, or had until a moment ago, is gone from everywhere, with its title. */
  const putAway = (sessionId) => { if (names.session(sessionId)?.isGone && !isOnScreen(sessionId) && !leaving.has(sessionId)) names.hide(sessionId) }

  async function send({ envelope, body }) {
    const session = need(envelope.sessionId)
    try {
      const said = files.wordsOf(body.blocks)
      if (!said) throw contents.refuse(session, '里面有一张图片还没有传过去，把它去掉，重新贴一次。')
      const { submission } = await contents.say(session, said.words, envelope.clientOperationId, envelope.payloadFingerprint, said.text, acts)
      return { ok: true, replayed: false, fence: 1, cursor: cursor(session, headOf(session)), value: { clientMessageId: envelope.clientOperationId, submission } }
    } catch (error) {
      return refusedIn(error.message)
    }
  }
  /** Orca never shows the words of this: contents.mjs has put them under the conversation. */
  const refusedIn = (message) => ({ ok: false, refusal: { code: 'agent_session_conflict', message } })
  /** One of acts.mjs: what is not done is said under the conversation by it. */
  const acted = (act) => async ({ envelope, sessionId = envelope?.sessionId, ...asked }) => {
    const session = need(sessionId)
    const { value, why } = await act(session, asked)
    return value ? { ok: true, replayed: false, fence: 1, cursor: cursor(session, headOf(session)), value } : refusedIn(why)
  }
  /** Only its owner answers for it, whatever an Orca asks for. */
  const ownersAlone = (what) => ({ envelope, sessionId = envelope?.sessionId }) => {
    const session = need(sessionId)
    const why = `${what}，只有 ${session.owner} 本人能在自己的 Orca 里做。`
    contents.remark(session, why)
    return refusedIn(why)
  }

  // ----- what is asked -----

  const answers = {
    ...createForAgents({ contents, projects, need, opened, left, lineOf, paneOf, machine: MACHINE }),
    'status.get': ({ probe } = {}) => (probe ? { runtimeId, graphStatus: 'ready' } : {
      runtimeId, rendererGraphEpoch: 1, graphStatus: 'ready', authoritativeWindowId: null, desktopWindowStatus: 'blocked', liveTabCount: 0, liveLeafCount: 0,
      runtimeProtocolVersion: 3, minCompatibleRuntimeClientVersion: 2, protocolVersion: 3, minCompatibleMobileVersion: 2, capabilities: CAPABILITIES,
      // Wherever this runs: its paths are written with /, and an Orca goes by this in how it reads them.
      appVersion: version(), hostPlatform: 'linux', machineName: MACHINE, headlessServer: true, deviceScope: 'runtime', floatingWorkspaceEnabled: false
    }),
    'pairing.exchangeTicket': ({ deviceToken }, caller) => (isToken(deviceToken) && trades(caller.token, deviceToken) ? { deviceId: 'team' } : fail('ticket_already_exchanged', '这一串已经换过了。')),
    'repo.list'() {
      onDrawn()
      return { repos: names.colleagues().map(repoOf) }
    },
    /** Orca hides a colleague, or shows them again, for this person alone. Nothing else of them is theirs to change. */
    'repo.update'({ repo, updates = {} }) {
      const isThere = names.colleagues().some(({ id }) => id === repo)
      if (!isThere || Object.keys(updates).join() !== 'hiddenAt') return quietAnswer('repo.update')
      names.hideColleague(repo, updates.hiddenAt)
      return { repo: repoOf(names.colleagues().find(({ id }) => id === repo)) }
    },
    'worktree.detectedList': ({ repo }) => ({ repoId: repo, repoKind: 'git', authoritative: true, source: 'git', worktrees: projects().filter(({ colleague }) => colleague.id === repo).map((one) => ({ ...worktreeOf(one), ownership: 'orca-managed', selectedCheckout: false, visible: true })) }),
    'worktree.list': ({ repo } = {}) => {
      const worktrees = projects().filter(({ colleague }) => !repo || colleague.id === repo).map(worktreeOf)
      return { worktrees, totalCount: worktrees.length, truncated: false }
    },
    'session.tabs.listAll': inventory,
    'session.tabs.list': ({ worktree }) => tabsOf(needProject(worktree)),
    'session.tabs.activate': ({ worktree, tabId: tab }, caller) => {
      const project = needProject(worktree)
      const session = sessionIn(project, tab) ?? fail('tab_not_found', '这个会话不在这里了。')
      previews.looksAt(session.id)
      if (inFront.get(project.key) !== session.id) {
        inFront.set(project.key, session.id)
        edition++
        for (const { caller: other, id, method, params } of streams) if (method === 'session.tabs.subscribe' && other !== caller && projectOf(params.worktree)?.key === project.key) result(other, id, { type: 'updated', ...tabsOf(project) })
      }
      return tabsOf(project)
    },
    /** Off the left, for this person alone. */
    'session.tabs.close': ({ worktree, tabId: tab }) => {
      const session = sessionIn(needProject(worktree), tab)
      if (session) names.hide(session.id)
      return { closed: true }
    },
    'agentActivity.marks': marks,
    'agentSession.history': history,
    'agentSession.hold': () => ({ held: true }),
    'agentSession.release': () => ({ released: true }),
    'agentSession.options': async ({ sessionId }) => {
      const session = need(sessionId)
      return { ...await acts.options(session), acceptsImages: session.mayWrite !== false }
    },
    'agentSession.modelCatalog': ({ sessionId } = {}) => (sessionId === undefined ? { origin: 'probe', models: [OWNERS_CHOICE], fetchedAt: Date.now() } : acts.catalog(need(sessionId))),
    'agentSession.commands': ({ sessionId }) => acts.commands(need(sessionId)),
    'agentSession.liveTextShown': () => ({}),
    'agentSession.send': send,
    'agentSession.close': ({ envelope, sessionId = envelope?.sessionId }) => {
      names.hide(sessionId)
      return { ok: true, replayed: false, fence: 1, cursor: { epoch, sequence: 0 }, value: {} }
    },
    'agentSession.cancel': acted(acts.stop),
    'agentSession.queuedMessageDelete': acted((session, { messageId }) => queues.act(session, messageId, 'delete')),
    'agentSession.queuedMessageSend': acted((session, { messageId }) => queues.act(session, messageId, 'now')),
    'agentSession.queuedMessagesResume': ownersAlone('停下以后让排着的继续'),
    'agentSession.respondToApproval': ownersAlone('答它问的'),
    'agentSession.respondToQuestion': ownersAlone('答它问的'),
    'agentSession.setOption': acted(acts.set),
    'agentSession.setTargetSelection': ownersAlone('换 AI'),
    ...files.answersFor({ needProject, need, frontOf: ({ key, sessions }) => sessions.find(({ id }) => id === inFront.get(key)) ?? sessions[0], projectWith: (session) => projects().find(({ sessions }) => sessions.includes(session)) })
  }

  /** What stays open: the first that is said; the rest comes with `changed`. @type {Record<string, (stream: object) => object | null | Promise<object | null>>} */
  const beginnings = {
    'runtime.clientEvents.subscribe': ({ id }) => ({ type: 'ready', subscriptionId: `team-events-${id}`, snapshot: { sshStates: [], botQueueFollowUps: false, nativeChatQueueFollowUps: false, nativeChatCiResultLines: false } }),
    'session.tabs.subscribeAll': () => ({ type: 'snapshots', ...inventory() }),
    'session.tabs.subscribe': ({ params }) => ({ type: 'snapshot', ...tabsOf(needProject(params.worktree)) }),
    'agentSession.subscribeStatus': allStatuses,
    'files.watch': ({ id, params }) => ({ type: 'ready', subscriptionId: `team-events-${id}`, worktree: needProject(params.worktree).key }),
    'agentSession.subscribeTurnCompletions': () => null,
    'network.portForward': ({ caller }) => previews.begins(caller, isOnScreen),
    'accounts.subscribe': () => ({ type: 'ready', snapshot: { claude: NO_ACCOUNTS, codex: NO_ACCOUNTS, rateLimits: null } }),
    'agentSession.subscribe': async (stream) => {
      const session = need(stream.params.sessionId)
      previews.looksAt(session.id)
      await opened(session)
      stream.epoch = session.epoch
      Object.assign(stream, toldOf(session))
      if (!session.isGone) queues.looksAt(session)
      if (!session.isGone) chatNow.looksAt(session)
      return { type: 'snapshot', sessionId: session.id, page: pageOf(session), fence: 1, ...restOf(session), commands: null, activity: null }
    }
  }
  /** `told`: what this Orca was given, in which state, and `queue`: what waits; `from`: where that begins; `isGone`: that it is not shared any more. */
  const toldOf = ({ items, isGone = false, queue }) => ({ queue, told: new Map(items.map(({ itemId, revision }) => [itemId, revision])), from: items[0]?.sequence ?? 0, isGone })

  async function asked(caller, { id, method, params }) {
    try {
      if (/\.(unsubscribe(All)?|unwatch)$/.test(method)) return result(caller, id, { unsubscribed: ends(caller, method, params) })
      if (Object.hasOwn(beginnings, method)) return await begins({ caller, id, method, params: params ?? {} })
      result(caller, id, Object.hasOwn(answers, method) ? await answers[method](params ?? {}, caller) : quietAnswer(method, params))
    } catch (error) {
      if (!(error instanceof Refused)) wentWrong(log, method, error)
      refusal(caller, id, error)
    }
  }
  async function begins(stream) {
    const first = await beginnings[stream.method](stream)
    if (!callers.has(stream.caller)) return // gone meanwhile
    streams.add(stream)
    if (first) result(stream.caller, stream.id, first)
  }
  /** An Orca names what it means by the request that began it. One from before it did names the session alone, and means all that it has open of that. */
  function ends(caller, method, params) {
    let isOne = false
    for (const stream of streams) {
      const isMeant = method === 'agentSession.unsubscribe' && params?.subscriptionId === undefined ? stream.method === 'agentSession.subscribe' && stream.params.sessionId === params?.sessionId : [stream.id, `team-events-${stream.id}`].includes(params?.subscriptionId)
      if (stream.caller !== caller || !isMeant) continue
      isOne = true
      streams.delete(stream)
      if (stream.method === 'network.portForward') previews.ends(caller)
      result(caller, stream.id, { type: 'end' })
      if (stream.method === 'agentSession.subscribe') left(stream.params.sessionId)
    }
    return isOne
  }

  // ----- what is told -----

  function changed({ list = false, sessionId = null, files: areOthers = false }) {
    if (sessionId) putAway(sessionId)
    if (sessionId) looksAnew(sessionId, areOthers)
    if (list) edition++
    // What is in a chat comes before what is said of it elsewhere: of one that is taken back nothing may stay on the screen, whatever Orca does with its row and its tab.
    for (const stream of [...streams].filter(({ method }) => method === 'agentSession.subscribe')) {
      const tells = (value) => result(stream.caller, stream.id, value)
      if (stream.isGone && !names.session(stream.params.sessionId)?.isGone) void comesBack(stream, tells)
      else if (stream.params.sessionId === sessionId) goesOn(stream, tells)
    }
    for (const { caller, id, method, params } of [...streams]) {
      const tells = (value) => result(caller, id, value)
      if (method === 'agentSession.subscribeStatus') tellsStatus(tells, { list, sessionId })
      if (!list) continue
      if (method === 'session.tabs.subscribeAll') tells({ type: 'snapshots', ...inventory() })
      const project = method === 'session.tabs.subscribe' && projectOf(params.worktree)
      if (project) tells({ type: 'updated', ...tabsOf(project) })
      if (method === 'runtime.clientEvents.subscribe') {
        tells({ type: 'reposChanged' })
        for (const colleague of names.colleagues()) tells({ type: 'worktreesChanged', repoId: colleague.id })
        tells({ type: 'activityMarksChanged' })
      }
    }
  }
  /** Whoever has the files of a project open reads them again: its agent has done something, or another folder came to it. Nobody watches the files themselves. */
  function looksAnew(sessionId, areOthers) {
    const session = names.session(sessionId)
    if (session && isOnScreen(sessionId)) files.isStillThere(session)
    if (!session || (!files.hasRested(session) && !areOthers)) return
    const project = projects().find(({ sessions }) => sessions.includes(session))
    if (!project) return
    if (areOthers) for (const { id } of project.sessions) for (const { caller, id: stream, method } of streams) if (id !== sessionId && method === 'agentSession.subscribeStatus') tellsStatus((value) => result(caller, stream, value), { sessionId: id })
    for (const { caller, id, method, params } of streams) if (method === 'files.watch' && projectOf(params.worktree)?.key === project.key) result(caller, id, { type: 'changed', events: [{ kind: 'overflow', absolutePath: project.path, isDirectory: true }] })
  }
  /**
   * Orca goes to a session: its tab to the front of its project, then to that project. An Orca keeps the tab in front that it had there,
   * whatever `activeTabId` says, but for a list with `navigationIntent`, and of the same edition it takes only one of these
   * (apply-preparation-base.ts and tracking-decisions.ts in its source). `providesInitialSurface`: or it opens a terminal in a project
   * whose tabs it does not have yet (worktree-activation.ts). Every window hears it; where one of them has the project, that one shows it.
   */
  function brings(sessionId) {
    const project = projects().find(({ sessions }) => sessions.some(({ id }) => id === sessionId))
    const [windows, lists] = ['runtime.clientEvents.subscribe', 'session.tabs.subscribeAll'].map((name) => [...streams].filter(({ method }) => method === name))
    if (!project || windows.length === 0 || lists.length === 0) return false
    inFront.set(project.key, sessionId)
    edition++
    const itsOwn = [...streams].filter(({ method, params }) => method === 'session.tabs.subscribe' && projectOf(params.worktree)?.key === project.key)
    for (const { caller, id } of [...lists, ...itsOwn]) result(caller, id, { type: 'updated', ...tabsOf(project), navigationIntent: 'follow' })
    for (const { caller, id } of windows) result(caller, id, { type: 'activateWorktree', repoId: project.colleague.id, worktreeId: project.key, navigation: 'clients', providesInitialSurface: true })
    return true
  }
  /** Shared again while somebody still has it on their screen: what is said in it is read anew, and once more after a while if that fails. */
  async function comesBack(stream, tells) {
    const session = names.session(stream.params.sessionId)
    if (!session) return
    stream.isGone = false
    try {
      await opened(session)
      if (streams.has(stream)) goesOn(stream, tells)
    } catch (error) {
      stream.isGone = true
      log(`${session.id}：${error.message}`, { what: '左边的一个会话没能读到', error })
      setTimeout(() => { if (streams.has(stream) && stream.isGone && !session.isGone) void comesBack(stream, tells) }, PATIENCE.again).unref()
    }
  }
  function tellsStatus(tells, { list, sessionId }) {
    if (list) return tells(allStatuses())
    const one = statuses().find((status) => status.sessionId === sessionId)
    tells(one ? { type: 'status', session: one } : { type: 'removed', sessionIds: [sessionId] })
  }
  /** What is new in a chat that is open. With another `epoch` it is told from the beginning, and the Orca forgets what it had. */
  function goesOn(stream, tells) {
    const session = names.session(stream.params.sessionId)
    if (!session) return
    const { told: before, from, queue } = stream
    Object.assign(stream, toldOf(session))
    if (stream.epoch !== session.epoch) {
      stream.epoch = session.epoch
      return tells({ type: 'reset', sessionId: session.id, reset: 'epoch_changed', page: pageOf(session), fence: 1, ...restOf(session), commands: null, activity: null })
    }
    // An older page is given to whoever asked for it (`history`), and is no news. A line of this program's own takes the place of the one before it, also of the only one there is.
    const items = session.items.filter(({ itemId, revision, sequence }) => (before.has(itemId) ? before.get(itemId) !== revision : before.size === 0 || sequence >= from))
    const removedItemIds = [...before.keys()].filter((itemId) => !stream.told.has(itemId))
    const parts = inParts(items)
    if (parts.length === 0) parts.push([])
    parts.forEach((part, nth) => tells({
      type: 'batch', sessionId: session.id, fence: 1, ...nowOf(session), ...(nth === 0 && queue !== stream.queue && queueIn(session)),
      batch: { cursor: cursor(session, headOf(session)), items: part, removedItemIds: nth === 0 ? removedItemIds : [], submissions: session.submissions ?? [] }
    }))
  }
  onChange(changed)
  for (const { projects: theirs } of names.colleagues()) for (const { sessions } of theirs) for (const { id } of sessions) putAway(id)

  return {
    asked, brings, isOnScreen,
    comes: (caller) => void callers.add(caller),
    goes(caller) {
      callers.delete(caller)
      previews.ends(caller)
      for (const stream of streams) {
        if (stream.caller !== caller) continue
        streams.delete(stream)
        if (stream.method === 'agentSession.subscribe') left(stream.params.sessionId)
      }
    },
    /** @param {string} [token] only whoever came with this login */
    ends(token) {
      for (const caller of callers) if (!token || caller.token === token) caller.close(OVER, 'Unauthorized')
      if (!token) for (const timer of leaving.values()) clearTimeout(timer)
    }
  }
}

/** What an Orca takes for a name: one line without signs that nobody sees, and no more than 200. Any other it drops, and shows the last words instead. */
const NOT_IN_A_NAME = /(?:[\s\p{Cc}\p{Zl}\p{Zp}]|(?![\u200C\u200D])\p{Cf})+/gu
const nameable = (text) => text.toWellFormed().replace(NOT_IN_A_NAME, ' ').trim().slice(0, 200).replace(/[\s\u200C\u200D\uD800-\uDBFF]+$/, '')
/** The row on the left is narrow: what matters most of a session comes before its title. `shownAs`: what this person calls it themselves; only what is on their screen says that, and never what an agent of theirs is told, as that may be shared with others. */
function nameOf({ title, shownAs = title, owner, isLost, state }) {
  if (isLost) return nameable(`没连上 · ${shownAs}`)
  return nameable(state === 'waiting' ? `在等${owner} · ${shownAs}` : shownAs)
}

/** Of no session in particular nobody can say which models there are. Without a list from here Orca offers all that it knows of, as if they could be had. */
const OWNERS_CHOICE = { id: 'owner', label: '先点开一个会话，再换它的模型', isDefault: false, efforts: [] }
const NO_ACCOUNTS = { accounts: [], activeAccountId: null, activeAccountIdsByRuntime: { host: null, wsl: {} } }
const fail = (code, message) => { throw new Refused(code ?? REFUSED, message) }

/** What Orca calls the place of a chat: src/shared/agent-session/view/chat-pane-address.ts in its source. */
export function paneOf(sessionId) {
  const hex = createHash('sha256').update(sessionId).digest('hex').slice(0, 32)
  return `structured-agent-session-${sessionId}:${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`
}
