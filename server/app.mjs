/** What the team server offers. Every permission is checked here, never in the plugin. */
import { isUnder, repositoryName } from '../host/repository.mjs'
import { createAccess } from './access.mjs'
import { createCleaning } from './cleaning.mjs'
import { createComputers } from './computers.mjs'
import { createContents } from './contents.mjs'
import { createDeeds } from './deeds.mjs'
import { createDeletions } from './deletions.mjs'
import { createFeatures } from './features.mjs'
import { CONNECT_SCRIPT, hostProgram } from './host-files.mjs'
import { createHolders } from './holders.mjs'
import { createHttpServer, oneOf, pageSize, Refusal } from './http.mjs'
import { createLimits } from './limits.mjs'
import { createListing } from './listing.mjs'
import { Live } from './live.mjs'
import { createLogins } from './logins.mjs'
import { createMembers } from './members.mjs'
import { createMessenger } from './messenger.mjs'
import { createNotices } from './notices.mjs'
import { createPresence } from './presence.mjs'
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
  const { tell, tellOf, noteDeed, noteVisit } = createNotices({ store, live })
  const access = createAccess(store)
  const { existing, allowed } = access
  const { list, describe } = createListing(store)
  const { send } = createMessenger({ store, live, noteVisit, access })
  const holders = createHolders({ store, live })
  const presence = createPresence({ store, live, holders, tell, tellOf, log, settle: times?.settle })
  const members = createMembers({ store, live, setupCode, tell, noteDeed, giveUp: presence.giveUp })
  const computers = createComputers({ store, live, holders, giveUp: presence.giveUp, signedOut: presence.signedOut })
  const { requireOwnHost } = computers
  const logins = createLogins({ store, live, signedOut: presence.signedOut, log })
  const features = createFeatures(store)
  const deeds = createDeeds({ store, log })
  const { share, takeIn, settle, callOff, giveAccess, sharingSaidBy } = createShares({ store, live, holders, tell, tellOf, limit: times?.share, limits })
  const { remove, removeAs, tidy } = createDeletions({ store, live, tell, tellOf, noteDeed, callOff })
  const { takeOver, handOut } = createTakeovers({ store, live, noteVisit })
  const { register, replace, change, report } = createContents({ store, holders, tell, tellOf, giveAccess, sharingSaidBy, heardFrom: presence.heardFrom, isCollected, limits })

  const joining = [
    ['POST', '/api/join', { open: true }, ({ body }) => members.join(body)],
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
    ['POST', '/api/users/:id/remove', { kind: 'app', admin: true }, ({ user, params, body }) => members.remove(user, params.id, body.successorId)],
    ['POST', '/api/users/:id/hand-over', { kind: 'app', admin: true }, ({ user, params, body }) => members.handOver(user, params.id, body.successorId)],
    ['POST', '/api/users/:id/promote', { kind: 'app', admin: true }, ({ user, params }) => members.promote(user, params.id)],
    ['POST', '/api/users/:id/relogin', { kind: 'app', admin: true }, ({ user, params }) => members.relogin(user, params.id)]
  ]

  const connections = [
    ['GET', '/api/events', { kind: 'app', stream: true }, ({ user, response }) => live.open(`user:${user.id}`, response)],
    ['POST', '/api/calls/:id', {}, ({ user, params, body }) => {
      requireAsked(user, params.id)
      live.answer(params.id, body)
    }],
    ['POST', '/api/calls/:id/claim', {}, ({ user, params }) => {
      requireAsked(user, params.id)
      live.claim(params.id)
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
      return { value: await live.call(`host:${params.id}`, oneOf(body.method, OWNER_CALLS, 'method'), body.params ?? {}) }
    }],
    ['POST', '/api/hosts/:id/settle-share', {}, ({ user, params, body }) => {
      requireOwnHost(user, params.id)
      return settle(user, params.id, body)
    }]
  ]

  const sessions = [
    ['GET', '/api/sessions', { kind: 'app' }, ({ user, query }) => list(user, query)],
    ['GET', '/api/projects', { kind: 'app' }, ({ user }) => store.projectsFor(user.id)],
    ['POST', '/api/sessions', {}, ({ user, body }) => {
      requireOwnHost(user, body.hostId)
      return register(user, body)
    }],
    ['GET', '/api/sessions/:id', { kind: 'app' }, ({ user, params }) => {
      const session = allowed(user, params.id, 'view')
      const mine = session.ownerId === user.id
      return { ...describe(user, session), ...(mine && { grants: store.grantsOf(session.id), visits: store.visitsOf(session.id) }) }
    }],
    ['PATCH', '/api/sessions/:id', { kind: 'app' }, ({ user, params, body }) => {
      const session = allowed(user, params.id, 'owner')
      if (body.visibility === 'private' && !isCollected(session)) return remove(session)
      giveAccess(session, body, user)
      callOff(session, '上传时这个会话的共享设置又改了，以后来改的为准')
    }],
    ['DELETE', '/api/sessions/:id', { kind: 'app' }, ({ user, params }) => {
      const session = user.isAdmin ? existing(params.id) : allowed(user, params.id, 'owner')
      removeAs(user, session)
    }],
    ['POST', '/api/sessions/:id/messages', { kind: 'app' }, ({ user, params, body }) => send(user, allowed(user, params.id, 'edit'), body)],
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
      return store.readItems(session.id, { before: Number(query.before) || undefined, limit: pageSize(query.limit, 200) })
    }],
    // For computers that bring all of a session anew: they must not bring what was left out before. They hear only about items
    // that they have: nobody else knows their ids, and a computer's login does not read sessions.
    ['POST', '/api/left-out', {}, ({ user, body }) => store.itemsWithoutSecrets(user.id, listFrom(body.ids).map(String))],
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
    routes: [...features.routes, ...safetyRoutes({ store, features, logins, computers, deeds }), ...joining, ...managing, ...connections, ...sessions, ...contents, ...downloads], whoHas: logins.whoHas, log, limits
  })
  // Not right away: those who had an Orca open when the server started again are back in a moment, and hear what is deleted.
  const tidying = setInterval(() => unasked(log, tidy), HOUR)

  return {
    server,
    async stop() {
      clearInterval(tidying)
      logins.stop()
      deeds.stop()
      cleaning.stop()
      live.stop()
      presence.stop()
      const closed = new Promise((resolve) => server.close(resolve))
      server.closeAllConnections()
      await closed
      store.close()
    }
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

  /** Sessions in these repositories are on the server whether they are shared or not. */
  function isCollected({ remote }) {
    return isUnder(remote, store.getRules().repositories)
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

  function sender(user, body) {
    if (body.hostId) requireOwnHost(user, body.hostId)
    return holders.computerOf(user, body)
  }
}
