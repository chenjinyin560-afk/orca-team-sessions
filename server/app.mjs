/** What the team server offers. Every permission is checked here, never in the plugin. */
import { isCollected as isCollectedBy, repositoryName } from '../host/repository.mjs'
import { createAccess } from './access.mjs'
import { createBlocks } from './blocks.mjs'
import { createCleaning } from './cleaning.mjs'
import { createComputers } from './computers.mjs'
import { createContents } from './contents.mjs'
import { createDeeds } from './deeds.mjs'
import { createDeletions } from './deletions.mjs'
import { createFeatures } from './features.mjs'
import { CONNECT_SCRIPT, hostProgram } from './host-files.mjs'
import { createHolders } from './holders.mjs'
import { createHttpServer, oneOf, pageSize, Refusal } from './http.mjs'
import { createInbox } from './inbox.mjs'
import { createLimits } from './limits.mjs'
import { createListing } from './listing.mjs'
import { Live } from './live.mjs'
import { createLogins } from './logins.mjs'
import { createMembers } from './members.mjs'
import { createMessenger } from './messenger.mjs'
import { createNotices } from './notices.mjs'
import { createPresence } from './presence.mjs'
import { createQueues, queueRoutes } from './queues.mjs'
import { safetyRoutes } from './safety.mjs'
import { createShares, listFrom } from './shares.mjs'
import { createTakeovers } from './takeovers.mjs'
import { unasked } from './unasked.mjs'

const HOUR = 3_600_000
const MAX_KEEP_DAYS = 3_650
/** What a person may ask their own computer from Orca, besides sharing a session and taking one over. */
const OWNER_CALLS = ['sessions.list', 'session.state']

/**
 * @param {{ store: import('./store.mjs').Store, setupCode: string | null, log?: (line: string) => void, times?: object, maxBody?: number, limits?: object }} options
 *   `times`: how long to wait for what, in milliseconds, where that is not the usual; `maxBody`: how large a request
 *   and with it a session may be, likewise; `limits`: the same for what else `limits.mjs` says
 */
export function createApp({ store, setupCode, log = () => {}, times, maxBody, limits: asked }) {
  const live = new Live(times)
  const limits = createLimits({ ...asked, ...(maxBody && { sessionBytes: maxBody }) })
  const cleaning = createCleaning({ store, log })
  /** Begun last, as they are given what is here; what changes before that is none of their business. */
  let blocks = null
  const { tell, tellOf, noteDeed, noteVisit } = createNotices({ store, live, log, changed: (sessionId) => blocks?.changed(sessionId) })
  const inbox = createInbox({ store, live, isOn: (block) => !features.optionsOf(block).off(), log })
  const access = createAccess(store)
  const { existing, allowed, requireStillIn } = access
  const features = createFeatures(store)
  const { requireTaken } = features
  const { list, projects, describe } = createListing({ store })
  const block = features.optionsOf('queue')
  const queues = createQueues({ store, live, tell, log, isOn: () => !block.off(), saidFor: times?.wentFirst, requireTaken })
  const { send } = createMessenger({ store, live, noteVisit, access, queues, requireTaken })
  const holders = createHolders({ store, live })
  const presence = createPresence({ store, live, holders, tell, tellOf, log, settle: times?.settle })
  const members = createMembers({ store, live, setupCode, tell, noteDeed, giveUp: presence.giveUp, hasPage: () => !features.optionsOf('joining').off() })
  const computers = createComputers({ store, live, holders, giveUp: presence.giveUp, signedOut: presence.signedOut })
  const { requireOwnHost } = computers
  const logins = createLogins({ store, live, signedOut: presence.signedOut, log })
  const deeds = createDeeds({ store, log })
  const { share, takeIn, settle, callOff, giveAccess, sharingSaidBy } = createShares({ store, live, holders, tell, tellOf, limit: times?.share, limits, requireTaken, shared: (...decided) => blocks.shared(...decided), wants: (...asked) => blocks.wants(...asked) })
  const { remove, removeAs, tidy } = createDeletions({ store, live, tell, tellOf, noteDeed, callOff, leaving: (...gone) => blocks?.leaving(...gone) })
  const { takeOver, handOut } = createTakeovers({ store, live, noteVisit })
  const { register, replace, change, report, awaitedFrom } = createContents({ store, holders, tell, tellOf, giveAccess, sharingSaidBy, heardFrom: presence.heardFrom, isCollected, limits, requireTaken })

  blocks = createBlocks({ features, store, live, access, send, fateOf: queues.fateOf, followQueue: queues.follow, tell, tellOf, noteDeed, inbox, setSharing, requireTaken, log })

  const joining = [
    ['POST', '/api/join', { open: true }, ({ body }) => members.join(body)],
    // The code stands in the body: an address is written down by whatever is on the way.
    ['POST', '/api/join/whose', { open: true }, ({ body }) => members.whose(body)],
    ['POST', '/api/host-login', { open: true }, ({ body }) => computers.signIn(body)],
    ['POST', '/api/logout', {}, ({ user }) => computers.signOut(user)],
    ['GET', '/api/me', {}, ({ user }) => ({ id: user.id, name: user.name, isAdmin: user.isAdmin })],
    ['GET', '/api/users', { kind: 'app' }, () => store.listUsers()],
    ['POST', '/api/invites', { kind: 'app' }, ({ user, body }) => members.invite(user, body)],
    ['POST', '/api/host-codes', { kind: 'app' }, ({ user }) => computers.invite(user)]
  ]

  const managing = [
    ['GET', '/api/rules', { kind: 'app' }, () => store.getRules()],
    ['PUT', '/api/rules', { kind: 'app', admin: true }, ({ user, body }) => {
      const before = inWords(store.getRules())
      store.setRules(rulesFrom(body))
      const rules = store.getRules()
      live.sendAll('host:', 'rules', rules)
      tidy()
      if (inWords(rules) !== before) {
        const deed = `改了自动集中：${inWords(rules)}`
        noteDeed(user, deed, [{ to: store.listUsers().map(({ id }) => id), text: deed }])
      }
      return rules
    }],
    ['GET', '/api/overview', { kind: 'app', admin: true }, () => store.overview().map((person) => (
      { ...person, connected: store.hostsOf(person.id).filter(({ id }) => live.isOpen(`host:${id}`)).length }
    ))],
    ['GET', '/api/log', { kind: 'app', admin: true }, () => store.readLog()],
    ['POST', '/api/users/:id/remove', { kind: 'app', admin: true }, ({ user, params, body }) => {
      members.remove(user, params.id, body.successorId)
      queues.personLeft(params.id)
      blocks.left(params.id, body.successorId)
    }],
    ['POST', '/api/users/:id/hand-over', { kind: 'app', admin: true }, ({ user, params, body }) => members.handOver(user, params.id, body.successorId)],
    ['POST', '/api/users/:id/promote', { kind: 'app', admin: true }, ({ user, params }) => members.promote(user, params.id)],
    ['POST', '/api/users/:id/relogin', { kind: 'app', admin: true }, ({ user, params }) => members.relogin(user, params.id)]
  ]

  const connections = [
    ['GET', '/api/events', { kind: 'app', stream: true }, ({ user, response }) => {
      live.open(`user:${user.id}`, response, () => queues.ownerWent(user.id))
      queues.ownerCame(user.id)
      inbox.came(user.id)
    }],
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
    ['GET', '/api/sessions/:id', { kind: 'app' }, ({ user, params }) => {
      const session = allowed(user, params.id, 'view')
      const mine = session.ownerId === user.id
      return { ...describe(user, session), ...(mine && { grants: store.grantsOf(session.id), decision: store.decisionOf(session.id), visits: store.visitsOf(session.id) }) }
    }],
    ['PATCH', '/api/sessions/:id', { kind: 'app' }, ({ user, params, body }) => {
      setSharing(user, allowed(user, params.id, 'owner'), body)
    }],
    ['DELETE', '/api/sessions/:id', { kind: 'app' }, ({ user, params, query }) => {
      const session = user.isAdmin ? existing(params.id) : allowed(user, params.id, 'owner')
      // Whoever was asked whether to delete what they alone can see did not say so of what colleagues see by now.
      if (query.ifPrivate && session.visibility !== 'private') throw new Refusal(409, 'shared_meanwhile', '它刚在别处共享给了同事。看一眼现在谁能看，再决定')
      removeAs(user, session)
      queues.recheck(session)
    }],
    ['POST', '/api/sessions/:id/messages', { kind: 'app' }, async ({ user, params, body }) => {
      const session = allowed(user, params.id, 'edit')
      const arrived = blocks.writing(user, session, body.text)
      const answer = await send(user, session, body)
      arrived()
      return answer
    }],
    ['POST', '/api/sessions/:id/takeover', {}, ({ user, params, body }) => {
      const session = allowed(user, params.id, 'view')
      requireOwnHost(user, body.hostId)
      return handOut(user, session, body)
    }]
  ]

  const contents = [
    ['GET', '/api/sessions/:id/items', { kind: 'app' }, ({ user, params, query }) => {
      const session = allowed(user, params.id, 'view')
      if (session.ownerId !== user.id && store.noteVisit(session, user.id, 'view')) tellOf(session, [session.ownerId])
      blocks.opened(user, session)
      return store.readItems(session.id, { before: Number(query.before) || undefined, limit: pageSize(query.limit, 200) })
    }],
    // For computers that bring all of a session anew: they must not bring what was left out before.
    ['POST', '/api/left-out', {}, ({ user, body }) => store.itemsWithoutSecrets(user.id, listFrom(body.ids).map(String), mayHearOf(user))],
    ['PUT', '/api/sessions/:id/items', {}, ({ user, params, body }) => replace(allowed(user, params.id, 'owner'), sender(user, body), body)],
    ['POST', '/api/sessions/:id/items', {}, ({ user, params, body }) => change(allowed(user, params.id, 'owner'), sender(user, body), body)],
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

  const server = createHttpServer({
    routes: [...features.routes, ...safetyRoutes({ store, features, logins, computers, deeds }), ...queueRoutes({ queues, access, block }), ...joining, ...managing, ...connections, ...sessions, ...contents, ...blocks.routes, ...downloads], whoHas: logins.whoHas, log, limits
  })
  // Not right away: those who had an Orca open when the server started again are back in a moment, and hear what is deleted.
  const tidying = setInterval(() => unasked(log, tidy), HOUR)

  return {
    server,
    async stop() {
      clearInterval(tidying)
      logins.stop()
      deeds.stop()
      const areAtRest = blocks.stop()
      inbox.stop()
      cleaning.stop()
      live.stop()
      presence.stop()
      const closed = new Promise((resolve) => server.close(resolve))
      server.closeAllConnections()
      await closed
      await areAtRest
      store.close()
    }
  }

  /** Its owner decided who may open it, and nobody else does, whoever has it in their care. One that is only theirs then is here only if the team stores it by itself. */
  function setSharing(user, session, access) {
    if (user.id !== session.ownerId) throw new Refusal(403, 'forbidden', '只有会话的主人能改给谁看')
    // Whoever says all of who may do what goes by what they saw: with something decided since, as in another window of theirs, that would be undone. A program from before does not say what it saw.
    if (access.decision !== undefined && access.decision !== store.decisionOf(session.id)) throw new Refusal(409, 'changed_meanwhile', '给谁看刚在别处改过，这次没有保存')
    store.inOneStep(() => {
      if (access.visibility === 'private' && !isCollected(session)) return remove(session)
      giveAccess(session, access, user)
      callOff(session, '上传时这个会话的共享设置又改了，以后来改的为准')
    })
    store.afterwards(() => queues.recheck(session))
  }

  function rulesFrom({ repositories, visibility, keepDays }) {
    if (!Array.isArray(repositories)) throw new Refusal(400, 'bad_input', 'repositories 不对')
    if (!Number.isInteger(keepDays) || keepDays < 0 || keepDays > MAX_KEEP_DAYS) throw new Refusal(400, 'bad_input', `天数要在 0 到 ${MAX_KEEP_DAYS} 之间，要一直留着就填 0`)
    return {
      repositories: [...new Set(repositories.map((one) => repositoryName(String(one))).filter(Boolean))],
      visibility: oneOf(visibility, ['private', 'team'], 'visibility'),
      keepDays
    }
  }

  function inWords({ repositories, visibility, keepDays }) {
    const access = visibility === 'team' ? '全团队能看' : '内容只有本人能看，管理员还看得到标题、分支和在不在运行'
    const collecting = repositories.length === 0 ? '不自动集中任何仓库' : `${repositories.join('、')} 里的会话会存到团队服务器，刚存上来时${access}`
    return `${collecting}。${keepDays > 0 ? `服务器上的会话，${keepDays} 天没用就删除，共享的也一样` : '服务器上的会话一直留着'}`
  }

  /** Sessions in the repositories that the rules name are on the server whether they are shared or not. */
  function isCollected(session) {
    return isCollectedBy(session, store.getRules().repositories)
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
