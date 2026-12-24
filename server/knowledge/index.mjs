/**
 * The block `knowledge`: what the team has learned, and what the agents of everybody look up. The circle that it makes: at night
 * agents go through the sessions on this server (`runs.mjs`) by the team's own standard (`standards.mjs`) and say what they would
 * keep; administrators publish that or not (`found.mjs`, and `proposals.mjs` for what somebody proposes); what holds (`entries.mjs`)
 * is looked up by any agent that has the skill 团队知识 (`skill.mjs`), which is published with it; what comes of it is noted
 * (`use.mjs`), and is before the agents the next night, who then write the skill anew.
 *
 * Whoever is in the team reads all of it, writes something down, says that an entry was of use or wrong, and proposes how
 * something should be. What the others are given from it, administrators decide. What a block is made of, `blocks.mjs` says.
 */
import path from 'node:path'
import { sourceOf } from '../../host/agents.mjs'
import { FIXED, HEADINGS } from '../../host/knowledge/standard.mjs'
import { every } from '../clock.mjs'
import { unasked } from '../unasked.mjs'
import { createConnection } from './agent/connection.mjs'
import { createBlackOut } from './black-out.mjs'
import { createByAgents } from './by-agents.mjs'
import { createByPeople, requireAdmin } from './by-people.mjs'
import { createEntries } from './entries.mjs'
import { createFound } from './found.mjs'
import { createProposals } from './proposals.mjs'
import { createRoots } from './roots.mjs'
import { createRuns } from './runs.mjs'
import { createSettings } from './settings.mjs'
import { createShown } from './shown.mjs'
import { createSkill } from './skill.mjs'
import { createSources } from './sources.mjs'
import { createStandards } from './standards.mjs'
import { SCHEMA } from './tables.mjs'
import { createTrials } from './trials.mjs'
import { createUse } from './use.mjs'

const HOUR = 3_600_000

/** @type {import('../blocks.mjs').Block} */
export const knowledge = { name: 'knowledge', create: createKnowledge }

/** @param {import('../blocks.mjs').Needs} needs */
function createKnowledge({ store, live, access, tell, inbox, log, isOn }) {
  const tables = store.tables(SCHEMA)
  const everybody = () => store.listUsers().map(({ id }) => id)
  /** Everybody's page reads it anew; and the computers their copy, unless it is only about something else than the entries. @param {string} [about] */
  const changed = (about = '') => {
    tell(everybody(), 'knowledge.changed', { about })
    if (about === '') live.sendAll('host:', 'knowledge.changed', {})
  }
  /** Which of their sessions are read at night is nobody else's business. */
  const readingChanged = (ownerId) => tell([ownerId], 'knowledge.changed', { about: 'reading' })
  /** It is said once; what there is to do about it stands on the page. */
  const notify = (userId, note) => inbox.put(userId, { block: 'knowledge', isNews: true, ...note })

  /** Somebody has decided about it: whoever has not heard of it yet does not hear of it any more. */
  const noLonger = (key) => inbox.done(key)

  const entries = createEntries(tables)
  const sources = createSources({ tables })
  const standards = createStandards({ store, notify, noLonger })
  const use = createUse({ tables })
  const settings = createSettings({ tables })
  const proposals = createProposals({ tables, store, entries, sources, standards, notify, noLonger })
  const roots = createRoots({ tables, store, entries, sources, proposals, changed, notify, log })
  const trials = createTrials({ tables, store, entries, use })
  const skill = createSkill({ tables, store, entries, use, sources, proposals, isOn, log })
  entries.goesWith(skill.follow)
  const found = createFound({ entries, proposals, skill })
  const root = folderFor(tables)
  const connection = createConnection({ tables, root, log, changed, isRunning: () => runs.isRunning(), setAside: (def, isPlan, userId) => runs.setAside(def, isPlan, userId) })
  const runs = createRuns({ tables, store, root, log, isOn, changed, connection, settings, trials, sources, entries, standards, use, roots, proposals, skill })
  const stop = every(HOUR, () => unasked(log, () => {
    skill.tidy()
    if (proposals.tidy()) changed()
  }))

  const visible = (sessionId) => (typeof sessionId === 'string' && sources.visible([sessionId]).length > 0 ? sessionId : null)
  const shown = createShown({ tables, store, entries, proposals, found, roots, standards, skill, settings, connection, runs, sources, use, trials })
  const blackOut = createBlackOut({ tables, entries, skill, runs, inbox })
  const people = createByPeople({ store, log, changed, visible, entries, proposals, standards, skill, use, trials, blackOut })
  const agents = createByAgents({ tables, changed, visible, entries, proposals, standards, skill, use, trials })
  const { done, told } = people

  const app = { kind: 'app' }
  const idIn = ({ id }) => Number(id)
  /** For administrators alone. @param {(asked: any) => any} work */
  const adminsOnly = (work) => (asked) => {
    requireAdmin(asked.user)
    return work(asked)
  }

  return {
    routes: [
      ['GET', '/api/knowledge', app, ({ user }) => shown.page(user)],
      ['POST', '/api/knowledge/entries', app, ({ user, body }) => people.write(user, body)],
      ['GET', '/api/knowledge/entries/:id', app, ({ user, params }) => shown.detail(user, idIn(params))],
      ['PUT', '/api/knowledge/entries/:id', app, ({ user, params, body }) => people.edit(user, idIn(params), body)],
      ['POST', '/api/knowledge/entries/:id/wrong', app, ({ user, params, body }) => people.sayWrong(user, idIn(params), body)],
      ['POST', '/api/knowledge/entries/:id/useful', app, ({ user, params, body }) => people.sayUseful(user, idIn(params), body.sessionId)],
      ['POST', '/api/knowledge/entries/:id/withdraw', app, ({ user, params, body }) => people.withdraw(user, idIn(params), body.why)],
      ['POST', '/api/knowledge/entries/:id/holds', app, ({ user, params }) => people.holds(user, idIn(params))],
      ['POST', '/api/knowledge/entries/:id/black', app, ({ user, params, body }) => people.blackOut(user, idIn(params), Number(body.rev) || 0)],
      ['POST', '/api/knowledge/entries/:id/try', app, ({ user, params }) => told(trials.began(user, idIn(params)), 'own')],
      ['POST', '/api/knowledge/entries/:id/checked', app, ({ user, params, body }) => agents.checked(user, idIn(params), body)],
      ['POST', '/api/knowledge/entries/:id/skill', app, ({ user, params, body }) => ({ id: roots.proposeSkill(user, idIn(params), body) })],
      ['POST', '/api/knowledge/entries/:id/root', app, ({ params }) => told({ id: roots.make(idIn(params)) })],
      ['POST', '/api/knowledge/undo', app, adminsOnly(({ user, body }) => done(entries.undo(user, body.undo)))],
      ['GET', '/api/knowledge/versions', app, () => ({ versions: entries.versions() })],
      ['POST', '/api/knowledge/versions/:id', app, adminsOnly(({ user, params }) => people.goBack(user, idIn(params)))],

      ['POST', '/api/knowledge/proposals/preview', app, adminsOnly(({ user, body }) => found.preview(user, body.ids))],
      ['POST', '/api/knowledge/proposals/publish', app, adminsOnly(({ user, body }) => done(found.publish(user, body)))],
      ['POST', '/api/knowledge/proposals/leave', app, adminsOnly(({ user, body }) => told(found.leaveAll(user, body)))],
      ['PUT', '/api/knowledge/proposals/:id', app, adminsOnly(({ user, params, body }) => told(found.putRight(user, idIn(params), body), 'own'))],
      ['POST', '/api/knowledge/proposals/:id/wrong', app, ({ user, params, body }) => told(found.sayWrong(user, idIn(params), body.why), 'own')],
      ['POST', '/api/knowledge/proposals/:id/take', app, ({ user, params, body }) => people.take(user, idIn(params), body)],
      ['POST', '/api/knowledge/proposals/:id/leave', app, ({ user, params, body }) => people.leave(user, idIn(params), body.why)],

      ['POST', '/api/knowledge/roots/:id/began', app, ({ user, params }) => roots.began(user, idIn(params))],
      ['POST', '/api/knowledge/roots/:id/done', app, ({ user, params }) => roots.done(user, idIn(params))],
      ['POST', '/api/knowledge/roots/:id/stop', app, ({ user, params }) => roots.stop(user, idIn(params))],

      ['GET', '/api/knowledge/standard', app, ({ user }) => ({ ...standards.now(), headings: HEADINGS, fixed: FIXED, history: standards.history(), ideas: standards.ideas(), trials: runs.trials(), sessions: user.isAdmin ? shown.tryable(user) : [] })],
      ['PUT', '/api/knowledge/standard', app, ({ user, body }) => told(user.isAdmin ? standards.save(user, body, body.basedOn) : (standards.suggest(user, body, body.basedOn, body.why), { isProposed: true }), 'standard')],
      ['POST', '/api/knowledge/standard/back', app, adminsOnly(({ user, body }) => told(standards.goBack(user, Number(body.id) || 0), 'standard'))],
      ['POST', '/api/knowledge/standard/try', app, adminsOnly(({ user, body }) => ({ id: runs.startTrial(user, body) }))],
      ['POST', '/api/knowledge/standard/ideas/:id', app, adminsOnly(({ user, params, body }) => told(standards.settle(user, idIn(params), body.isTaken === true, body.why), 'standard'))],

      ['PATCH', '/api/knowledge/night', app, adminsOnly(({ body }) => told(settings.change(body, (connection.kind()?.models ?? []).map(({ id }) => id)), 'night'))],
      ['POST', '/api/knowledge/night/start', app, adminsOnly(({ user }) => ({ id: runs.start(user) }))],
      ['POST', '/api/knowledge/night/halt', app, adminsOnly(() => runs.halt())],
      ['GET', '/api/knowledge/runs/:id/log', app, ({ params, query }) => runs.logOf(params.id, query.after)],
      ['POST', '/api/knowledge/runs/:id/take', app, adminsOnly(({ params }) => runs.takeWritten(params.id))],
      ['GET', '/api/knowledge/reading', app, ({ user }) => ({ sessions: sources.own(user.id).map(({ sourceId, ...session }) => ({ ...session, agent: sourceOf(sourceId).agent })) })],
      ['PUT', '/api/knowledge/reading/:id', app, ({ user, params, body }) => {
        const { id, ownerId } = access.allowed(user, params.id, 'owner')
        sources.setReading(id, body.isRead === true)
        readingChanged(ownerId)
      }],
      ['GET', '/api/knowledge/sessions/:id', app, ({ user, params }) => {
        const { id, ownerId } = access.allowed(user, params.id, 'view')
        return { ...shown.usedIn(user, id), ...(ownerId === user.id && { isRead: sources.isRead(id) }) }
      }],

      ['GET', '/api/knowledge/agent', app, adminsOnly(() => connection.forAdmins())],
      ['POST', '/api/knowledge/agent/install', app, adminsOnly(({ user, body }) => connection.install(user, body.kind))],
      ['POST', '/api/knowledge/agent/connect', app, adminsOnly(({ user, body }) => connection.connect(user, body))],
      ['POST', '/api/knowledge/agent/try', app, adminsOnly(({ user }) => connection.retry(user))],
      ['POST', '/api/knowledge/agent/disconnect', app, adminsOnly(({ user }) => connection.disconnect(user))],

      // What an agent of theirs asks for, through the Orca of its person.
      ['POST', '/api/knowledge/fetch', app, ({ user, body }) => agents.fetch(user, body)],
      ['POST', '/api/knowledge/show/:id', app, ({ user, params, body }) => agents.showOne(user, idIn(params), body.session)],
      ['POST', '/api/knowledge/used/:id', app, ({ user, params, body }) => agents.used(user, idIn(params), body)],
      ['POST', '/api/knowledge/notes', app, ({ user, body }) => agents.note(user, body)],

      // For the program on each computer, also those that Orca reaches over SSH or WSL.
      ['GET', '/api/knowledge/handed', {}, agents.handed]
    ],
    /** What its owner says of it as they share it counts from the same moment on: no night comes in between. */
    shared(session, _before, said) {
      if (typeof said?.isRead === 'boolean') sources.setReading(session.id, said.isRead)
      readingChanged(session.ownerId)
    },
    async stop() {
      stop()
      skill.stop()
      await Promise.all([connection.stop(), runs.stop()])
    }
  }
}

/** Beside the database, wherever that is; null for one that is only in memory. */
function folderFor(tables) {
  const { file } = tables.get('PRAGMA database_list') ?? {}
  return file ? path.join(path.dirname(file), 'agents') : null
}
