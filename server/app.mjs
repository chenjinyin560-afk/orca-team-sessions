/** What the team server offers. Every permission is checked here, never in the plugin. */
import { createAccess } from './access.mjs'
import { createBlocks } from './blocks.mjs'
import { createComputers } from './computers.mjs'
import { createContents } from './contents.mjs'
import { createDeeds } from './deeds.mjs'
import { createDeletions } from './deletions.mjs'
import { createLeaving } from './leaving.mjs'
import { createFeatures } from './features.mjs'
import { createForgetting } from './forgetting.mjs'
import { CONNECT_SCRIPT, hostProgram } from './host-files.mjs'
import { createHolders } from './holders.mjs'
import { createHttpServer, oneOf, pageSize, Refusal, text } from './http.mjs'
import { createInbox } from './inbox.mjs'
import { createInvitations } from './invitations.mjs'
import { createLimits } from './limits.mjs'
import { createListing } from './listing.mjs'
import { createShelves } from './shelves/kept.mjs'
import { Live } from './live.mjs'
import { createLogins } from './logins.mjs'
import { createMembers } from './members.mjs'
import { createMessenger } from './messenger.mjs'
import { createOnce } from './once.mjs'
import { createNotices } from './notices.mjs'
import { createPresence } from './presence.mjs'
import { createQueues, queueRoutes } from './queues.mjs'
import { NOTHING_BY_ITSELF, refuseRules } from './rules.mjs'
import { safetyRoutes } from './safety.mjs'
import { createShares, listFrom } from './shares.mjs'
import { createStoredBefore } from './stored-before.mjs'
import { createTakeovers } from './takeovers.mjs'

/** What a person may ask their own computer from Orca, besides sharing a session and taking one over. */
const OWNER_CALLS = ['sessions.list', 'session.state']

/**
 * @param {{ store: import('./store.mjs').Store, setupCode: string | null, log?: (line: string) => void, times?: object, maxBody?: number, limits?: object }} options
 *   `times`: how long to wait for what, in milliseconds, where that is not the usual; `maxBody`: how large a request
 *   and with it a session may be, likewise; `limits`: the same for what else `limits.mjs` says
 */
export function createApp({ store, setupCode, log: write = () => {}, times, maxBody, limits: asked }) {
  /** Begun last, as they are given what is here. */
  let blocks = null
  const live = new Live(times)
  const limits = createLimits({ ...asked, ...(maxBody && { sessionBytes: maxBody }) })
  const forgetting = createForgetting({ store, log })
  const { tell, tellOf, noteDeed, noteVisit } = createNotices({ store, live, put: (...given) => inbox.put(...given) })
  const inbox = createInbox({ store, live, isOn: (block) => !features.optionsOf(block).off(), log })
  const access = createAccess(store)
  const { allowed, requireStillIn } = access
  const features = createFeatures(store)
  const { requireTaken } = features
  const block = features.optionsOf('queue')
  const shelves = createShelves({ store, isOn: () => !features.isOff('shelves') })
  const { list, projects, describe, sharedAnew } = createListing({ store, keepsWords: () => !block.off(), shelves })
  const queues = createQueues({ store, live, tell, log, isOn: () => !block.off(), saidFor: times?.wentFirst, requireTaken })
  const once = createOnce()
  const { send, hasArrived } = createMessenger({ store, live, tell, noteVisit, access, queues, once, requireTaken })
  const holders = createHolders({ store, live })
  const presence = createPresence({ store, live, holders, tell, tellOf, log, settle: times?.settle })
  const invitations = createInvitations(store)
  const members = createMembers({ store, invitations, live, setupCode, tell, noteDeed, giveUp: presence.giveUp, leaves: (...who) => leaving.leaves(...who), requireRead: (...read) => leaving.requireRead(...read), hasPage: () => !features.optionsOf('joining').off() })
  const computers = createComputers({ store, live, holders, giveUp: presence.giveUp, signedOut: presence.signedOut })
  const { requireOwnHost } = computers
  const logins = createLogins({ store, live, signedOut: presence.signedOut, log })
  const deeds = createDeeds({ store, log })
  const { share, takeIn, settle, callOff, giveAccess, sharingSaidBy, isBeingShared } = createShares({ store, live, holders, tell, tellOf, limit: times?.share, limits, requireTaken, shared: (...decided) => blocks.shared(...decided) })
  const { remove, removeAs } = createDeletions({ store, live, tell, tellOf, noteDeed, callOff, deleted: (session) => blocks.deleted(session), leavesBehind: (session) => { queues.leavesBehind(session); blocks.leaves(session) } })
  const leaving = createLeaving({ store, queues, remove, left: (...who) => blocks.left(...who), goesToo: (userId) => blocks.goesWith(userId) })
  const { takeOver, handOut, leftBehindIn, hasOldCuts } = createTakeovers({ store, live, noteVisit })
  const storedBefore = createStoredBefore({ store, live, remove, recheck: queues.recheck, log })
  const { register, replace, change, earlier, held, report, awaitedFrom } = createContents({ store, holders, tell, tellOf, giveAccess, sharingSaidBy, isBeingShared, heardFrom: presence.heardFrom, limits, requireTaken, placeChanged: queues.placeChanged })

  blocks = createBlocks({ features, store, live, access, send, hasArrived, once, fateOf: queues.fateOf, followQueue: queues.follow, stoppedByColleague: queues.stoppedByColleague, tell, noteDeed, inbox, shelves, log })

  const joining = [
    ['POST', '/api/join', { open: true }, ({ body }) => store.inOneStep(() => members.join(body))], // or the code is used, and nobody is in
    // The code stands in the body: an address is written down by whatever is on the way.
    ['POST', '/api/join/whose', { open: true }, ({ body }) => members.whose(body)],
    ['POST', '/api/host-login', { open: true }, ({ body }) => computers.signIn(body)],
    ['POST', '/api/logout', {}, ({ user }) => computers.signOut(user)],
    ['GET', '/api/me', { onPage: true }, ({ user }) => ({ id: user.id, name: user.name, isAdmin: user.isAdmin })],
    ['GET', '/api/users', { kind: 'app' }, () => store.listUsers()],
    ['POST', '/api/invites', { kind: 'app', onPage: true }, ({ user, body }) => members.invite(user, body)],
    ['GET', '/api/invites', { kind: 'app', admin: true, onPage: true }, () => invitations.list()],
    ['DELETE', '/api/invites/:id', { kind: 'app', admin: true }, ({ user, params }) => members.callOff(user, params.id)],
    ['POST', '/api/host-codes', { kind: 'app' }, ({ user }) => computers.invite(user)]
  ]

  const managing = [
    ['GET', '/api/rules', { kind: 'app' }, () => NOTHING_BY_ITSELF],
    ['PUT', '/api/rules', { kind: 'app', admin: true }, refuseRules],
    // How many sessions somebody has, how many run and when one was used last is not for administrators either. A panel from before shows these, so they say nothing.
    // `keeper`: for the panel of 0.1.0, which offers 让他回来 only where a server says something there; '' is nobody, and nothing that it warns of.
    ['GET', '/api/overview', { kind: 'app', admin: true, onPage: true }, () => store.overview().map((person) => (
      { ...person, sessions: 0, working: 0, lastActive: null, ...(person.leftAt && { keeper: '' }), online: live.isOpen(`user:${person.id}`), connected: store.hostsOf(person.id).filter(({ id }) => live.isOpen(`host:${id}`)).length }
    ))],
    ['GET', '/api/log', { kind: 'app', admin: true }, ({ user }) => store.readLog(user.id)],
    ['POST', '/api/users/:id/remove', { kind: 'app', admin: true, onPage: true }, ({ user, params, body }) => members.remove(user, params.id, body)],
    // For whoever is about to remove somebody: how much goes with them, and nothing else of it. They say it again when they do.
    ['GET', '/api/users/:id/leaving', { kind: 'app', admin: true, onPage: true }, async ({ params }) => ({ ...leaving.goesWith(params.id), ...(await blocks.stillActs(params.id) && { stillActs: true }) })],
    // The panel of 0.1.0 still has 重新交接. Nobody gets the sessions of someone who left any more.
    ['POST', '/api/users/:id/hand-over', { kind: 'app', admin: true }, () => null],
    ['POST', '/api/users/:id/promote', { kind: 'app', admin: true, onPage: true }, ({ user, params }) => members.promote(user, params.id)],
    ['POST', '/api/users/:id/demote', { kind: 'app', admin: true, onPage: true }, ({ user, params }) => members.demote(user, params.id)],
    ['POST', '/api/users/:id/relogin', { kind: 'app', admin: true, onPage: true }, ({ user, params }) => members.relogin(user, params.id)]
  ]

  const connections = [
    ['GET', '/api/events', { kind: 'app', stream: true }, ({ user, response }) => {
      const channel = `user:${user.id}`
      const wasOpen = live.isOpen(channel)
      // Also somebody with no computer connected is there while their Orca is open (`online` in safety.mjs), and no computer of theirs has the others told.
      const tellOthers = () => tell(store.listUsers().map(({ id }) => id).filter((id) => id !== user.id), 'sessions')
      live.open(channel, response, () => {
        queues.ownerWent(user.id)
        if (!live.isOpen(channel)) tellOthers()
      })
      if (!wasOpen) tellOthers()
      queues.ownerCame(user.id)
      inbox.came(user.id)
    }],
    // The Orca of somebody who was removed hears that by its next request, and asks what of others is to be taken out of its queues.
    ['GET', '/api/queues/left', { kind: 'app', evenRemoved: true }, ({ user }) => queues.leftWith(user.id)],
    ['POST', '/api/calls/:id', {}, ({ user, params, body }) => {
      requireAsked(user, params.id)
      live.answer(params.id, body)
    }],
    ['POST', '/api/calls/:id/claim', {}, ({ user, params, body }) => {
      requireAsked(user, params.id)
      live.claim(params.id, body)
    }],
    ['POST', '/api/calls/:id/share', {}, ({ user, params, body }) => {
      requireAsked(user, params.id)
      return takeIn(user, params.id, body)
    }],
    ['GET', '/api/hosts', { kind: 'app' }, ({ user }) => computers.list(user)],
    ['POST', '/api/hosts', {}, ({ user, body }) => computers.register(user, body)],
    ['DELETE', '/api/hosts/:id', { kind: 'app' }, ({ user, params }) => computers.remove(user, params.id)],
    ['GET', '/api/hosts/:id/events', { stream: true }, ({ user, params, query, response }) => {
      requireOwnHost(user, params.id)
      presence.connect(user, params.id, response, { claims: Boolean(query.claims), version: query.version })
    }],
    ['POST', '/api/hosts/:id/call', { kind: 'app' }, async ({ user, params, body }) => {
      requireOwnHost(user, params.id)
      if (body.method === 'takeover') return { value: await takeOver(user, params.id, allowed(user, body.params?.sharedId, 'view'), body.params) }
      if (body.method === 'share') return { value: await share(user, params.id, body.params ?? {}) }
      const method = oneOf(body.method, [...OWNER_CALLS, ...blocks.ownerCalls], 'method')
      blocks.requireOn(method)
      const isClaimed = blocks.isClaimed(method)
      const how = isClaimed ? { mayStart: () => requireStillIn(user), words: { notStarted: '没有做', unsure: '不确定做了没有' } } : {}
      const value = await live.call(`host:${params.id}`, method, { ...body.params, ...(isClaimed && { mustClaim: true }) }, how)
      requireStillIn(user)
      return { value }
    }],
    ['POST', '/api/hosts/:id/settle-share', {}, ({ user, params, body }) => {
      requireOwnHost(user, params.id)
      return settle(user, params.id, body)
    }]
  ]

  const sessions = [
    ['GET', '/api/sessions', { kind: 'app' }, ({ user, query }) => list(user, query)],
    ['GET', '/api/projects', { kind: 'app' }, ({ user }) => projects(user)],
    ['POST', '/api/sessions', {}, ({ user, body }) => {
      requireOwnHost(user, body.hostId)
      return register(user, body)
    }],
    ['GET', '/api/sessions/:id', { kind: 'app' }, ({ user, params, query }) => {
      const isGone = query.thread && store.roleOf(user.id, { id: params.id }) === null
      const session = (isGone && sharedAnew(user, query.thread)) || allowed(user, params.id, 'view')
      const mine = session.ownerId === user.id
      return { ...describe(user, session), ...(mine && { grants: store.grantsOf(session.id), decision: store.decisionOf(session.id), visits: [] }) } // a plugin from before looks who came by
    }],
    ['PATCH', '/api/sessions/:id', { kind: 'app' }, ({ user, params, body }) => {
      setSharing(user, allowed(user, params.id, 'owner'), body)
    }],
    ['DELETE', '/api/sessions/:id', { kind: 'app' }, ({ user, params, query }) => {
      const session = allowed(user, params.id, user.isAdmin ? 'view' : 'owner')
      // Whoever was asked whether to delete what they alone can see did not say so of what colleagues see by now.
      if (query.ifPrivate && store.isShared(session)) throw new Refusal(409, 'shared_meanwhile', '它刚在别处共享给了同事。看一眼现在谁能看，再决定')
      removeAs(user, session)
      queues.recheck(session)
    }],
    ['POST', '/api/sessions/:id/messages', { kind: 'app' }, ({ user, params, body }) => send(user, allowed(user, params.id, 'edit'), body)],
    // For whoever did not hear so, and finds something new in the session. A server from before has no answer to that.
    ['POST', '/api/sessions/:id/messages/arrived', { kind: 'app' }, ({ user, params, body }) => hasArrived(user, allowed(user, params.id, 'view'), body)],
    // Whoever did not hear what became of one asks before they bring it again. `to`: the session, or the computer and the session there. A server from before has no answer to that.
    ['POST', '/api/messages/known', { kind: 'app' }, ({ user, body }) => ({ isKnown: once.isKnown(`${user.id} ${text(body.messageId, 'messageId')} ${text(body.to, 'to')}`, Number(body.since)) })],
    ['POST', '/api/sessions/:id/takeover', {}, ({ user, params, body }) => {
      const session = allowed(user, params.id, 'view')
      requireOwnHost(user, body.hostId)
      return handOut(user, session, body)
    }]
  ]

  const contents = [
    ['GET', '/api/sessions/:id/items', { kind: 'app' }, ({ user, params, query }) => {
      const session = allowed(user, params.id, 'view')
      if (session.ownerId !== user.id) store.noteVisit(session, user.id, 'view')
      blocks.opened(user, session)
      const items = store.readItems(session.id, { before: Number(query.before) || undefined, limit: pageSize(query.limit, 200) })
      // A program from before takes only the items.
      return query.withEarlier ? { items, earlier: session.earlier ?? null } : items
    }],
    ['GET', '/api/sessions/:id/left-behind', { kind: 'app' }, ({ user, params }) => leftBehindIn(allowed(user, params.id, 'view'))],
    ['GET', '/api/sessions/:id/old-cuts', {}, ({ user, params }) => ({ isCut: hasOldCuts(allowed(user, params.id, 'owner')) })],
    // A program from before asks this ahead of bringing all of a session anew: what was left out here, it leaves out as well.
    ['POST', '/api/left-out', {}, ({ user, body }) => store.itemsWithoutSecrets(user.id, listFrom(body.ids).map(String), mayHearOf(user))],
    ['PUT', '/api/sessions/:id/items', {}, ({ user, params, body }) => replace(allowed(user, params.id, 'owner'), sender(user, body), body)],
    ['POST', '/api/sessions/:id/items', {}, ({ user, params, body }) => change(allowed(user, params.id, 'owner'), sender(user, body), body)],
    ['GET', '/api/sessions/:id/held', {}, ({ user, params, query }) => held(allowed(user, params.id, 'owner'), sender(user, query))],
    ['POST', '/api/sessions/:id/earlier', {}, ({ user, params, body }) => earlier(allowed(user, params.id, 'owner'), sender(user, body), body)],
    ['PUT', '/api/sessions/:id/state', {}, ({ user, params, body }) => {
      const session = allowed(user, params.id, 'owner')
      requireOwnHost(user, body.hostId)
      report(session, body)
    }]
  ]

  /** The program for computers that Orca reaches over SSH or WSL. */
  const downloads = [
    ['GET', '/connect.mjs', { open: true, raw: 'text/javascript; charset=utf-8' }, () => CONNECT_SCRIPT],
    ['GET', '/host-files.json', { open: true }, () => hostProgram().files],
    ['GET', '/api/health', { open: true }, () => ({ ok: true })]
  ]

  const routes = [...features.routes, ...safetyRoutes({ store, live, features, logins, computers, deeds }), ...queueRoutes({ queues, access, block }), ...joining, ...managing, ...connections, ...sessions, ...contents, ...blocks.routes, ...storedBefore.routes, ...downloads]
  const server = createHttpServer({ routes: [...routes, ...blocks.onPage(routes)], whoHas: logins.whoHas, log, limits })
  server.on('listening', () => storedBefore.listens(/** @type {import('node:net').AddressInfo} */ (server.address())))

  return {
    server,
    /** An error that nobody caught is about to end the server. Node writes it down itself. */
    ended: (error) => logged(error?.stack ?? String(error), 'server.uncaught'),
    async stop() {
      logins.stop()
      deeds.stop()
      const isCopied = storedBefore.stop()
      const areAtRest = blocks.stop()
      inbox.stop()
      forgetting.stop()
      live.stop()
      queues.stop()
      presence.stop()
      const closed = new Promise((resolve) => server.close(resolve))
      server.closeAllConnections()
      await closed
      await areAtRest
      await isCopied
      store.close()
    }
  }

  function log(line) {
    write(line)
    logged(line)
  }

  /** Whoever writes into the log goes on, whatever becomes of this. */
  function logged(...line) {
    try {
      blocks?.logged(...line)
    } catch {
      // The line is in the log.
    }
  }

  /** Its owner decided who may open it, and nobody else does. One that is only theirs then is not here any more. */
  function setSharing(user, session, access) {
    if (user.id !== session.ownerId) throw new Refusal(403, 'forbidden', '只有会话的主人能改给谁看')
    // Whoever says all of who may do what goes by what they saw: with something decided since, as in another window of theirs, that would be undone. A program from before does not say what it saw.
    if (access.decision !== undefined && access.decision !== store.decisionOf(session.id)) throw new Refusal(409, 'changed_meanwhile', '给谁看刚在别处改过，这次没有保存')
    store.inOneStep(() => {
      if (access.visibility === 'private') return remove(session)
      giveAccess(session, access, user)
      callOff(session, '上传时这个会话的共享设置又改了，以后来改的为准')
    })
    store.afterwards(() => queues.recheck(session))
  }

  /** Nothing to refuse once nobody waits for it any more. */
  function requireAsked(user, callId) {
    const channel = live.asked(callId)?.channel
    if (channel && !mayAnswer(user, channel)) throw new Refusal(403, 'forbidden', '这不是问你的')
  }

  function mayAnswer(user, channel) {
    const [kind, id] = channel.split(':')
    if (kind === 'user') return id === user.id && user.kind === 'app'
    return store.ownerOfHost(id) === user.id && (user.kind === 'app' || user.hostId === id)
  }

  /**
   * Of which of a person's sessions a login is told what was left out of them. An Orca of theirs, of all. The login of a
   * computer may be in other hands, and what an item is called can be guessed: it is told of those that it counts for,
   * of those that go over to it now, and of one that its owner asks it to share.
   */
  function mayHearOf(user) {
    if (user.kind === 'app') return null
    const hostId = holders.computerOf(user, {}) ?? ''
    return { hostId, sessionIds: awaitedFrom(hostId), sourceIds: live.asking(`host:${hostId}`, 'share').map(({ sessionId }) => String(sessionId)) }
  }

  function sender(user, body) {
    if (body.hostId) requireOwnHost(user, body.hostId)
    return holders.computerOf(user, body)
  }
}
