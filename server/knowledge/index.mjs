/**
 * The block `knowledge`: what the team has learned, and what the agents of everybody look up. The circle that it makes: at night
 * agents go through the sessions on this server (`runs.mjs`) by the team's own standard (`standards.mjs`) and say what they would
 * keep; administrators publish that or not (`found.mjs`); what holds (`entries.mjs`) is looked up by any agent that has the skill
 * 团队知识 (`skill.mjs`), which is published with it; what was looked up is noted (`use.mjs`), and is before the agents the next
 * night, who then write the skill anew.
 *
 * There is no other way in. Whoever is in the team reads all of it, gives an entry to a session of theirs, and proposes how the
 * standard should read; everything else administrators decide. What a block is made of, `blocks.mjs` says.
 */
import path from 'node:path'
import { sourceOf } from '../../host/agents.mjs'
import { FIXED, HEADINGS } from '../../host/knowledge/standard.mjs'
import { every } from '../clock.mjs'
import { unasked } from '../unasked.mjs'
import { createConnection } from './agent/connection.mjs'
import { createByAgents } from './by-agents.mjs'
import { createByPeople } from './by-people.mjs'
import { createEntries } from './entries.mjs'
import { OLDER } from './for-older.mjs'
import { createFound } from './found.mjs'
import { createProposals } from './proposals.mjs'
import { createRuns } from './runs.mjs'
import { createSettings } from './settings.mjs'
import { createShown } from './shown.mjs'
import { createSkill } from './skill.mjs'
import { createSkillsFound } from './skills-found.mjs'
import { createSources } from './sources.mjs'
import { createStandards } from './standards.mjs'
import { SCHEMA } from './tables.mjs'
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
  const proposals = createProposals({ tables, entries, sources, standards })
  const skill = createSkill({ tables, store, entries, use, sources, proposals, isOn, log })
  entries.goesWith(skill.follow)
  const found = createFound({ entries, proposals, skill })
  const root = folderFor(tables)
  const connection = createConnection({ tables, root, log, changed, isRunning: () => runs.isRunning(), setAside: (def, isPlan, userId) => runs.setAside(def, isPlan, userId) })
  const runs = createRuns({ tables, store, root, log, isOn, changed, connection, settings, sources, entries, standards, use, proposeSkills: createSkillsFound({ store, log }), proposals, skill })
  const stop = every(HOUR, () => unasked(log, () => {
    skill.tidy()
    if (proposals.tidy()) changed()
  }))

  const shown = createShown({ tables, store, entries, proposals, found, standards, skill, settings, connection, runs, sources, use })
  const people = createByPeople({ entries, standards, skill })
  const agents = createByAgents({ tables, visible: (id) => (typeof id === 'string' && sources.visible([id]).length > 0 ? id : null), entries, skill, use })

  const [app, admin] = [{ kind: 'app' }, { kind: 'app', admin: true }]
  const idIn = ({ id }) => Number(id)
  /** Everybody hears that something is another now. `about`: what, where the entries stay the same. @template T @param {T} result @param {string} [about] @returns {T} */
  const told = (result, about) => {
    changed(about)
    return result
  }

  return {
    routes: [
      ['GET', '/api/knowledge', app, ({ user }) => shown.page(user)],
      ['GET', '/api/knowledge/entries/:id', app, ({ user, params }) => shown.detail(user, idIn(params))],
      ['PUT', '/api/knowledge/entries/:id', admin, ({ user, params, body }) => told(people.edit(user, idIn(params), body))],
      ['POST', '/api/knowledge/entries/:id/withdraw', admin, ({ user, params }) => told(people.withdraw(user, idIn(params)))],
      ['POST', '/api/knowledge/undo', admin, ({ user, body }) => told(entries.undo(user, body.undo))],
      ['GET', '/api/knowledge/versions', app, ({ query }) => entries.versions(Number(query.before) || 0)],
      ['POST', '/api/knowledge/versions/:id', admin, ({ user, params }) => told(people.goBack(user, idIn(params)))],

      ['POST', '/api/knowledge/proposals/preview', admin, ({ body }) => found.preview(body.ids)],
      ['POST', '/api/knowledge/proposals/publish', admin, ({ user, body }) => told(found.publish(user, body))],
      ['POST', '/api/knowledge/proposals/leave', admin, ({ user, body }) => told(found.leaveAll(user, body))],
      ['PUT', '/api/knowledge/proposals/:id', admin, ({ user, params, body }) => told(found.putRight(user, idIn(params), body), 'own')],
      ['POST', '/api/knowledge/proposals/:id/leave', admin, ({ user, params, body }) => told(proposals.leave(user, idIn(params), body.why), 'own')],

      ['GET', '/api/knowledge/standard', app, () => ({ ...OLDER.standard, ...standards.now(), headings: HEADINGS, fixed: FIXED, history: standards.history(), ideas: standards.ideas() })],
      ['GET', '/api/knowledge/standard/history', app, ({ query }) => ({ history: standards.history(Number(query.before) || 0) })],
      ['PUT', '/api/knowledge/standard', app, ({ user, body }) => told(user.isAdmin ? standards.save(user, body, body.basedOn) : (standards.suggest(user, body, body.basedOn, body.why), { isProposed: true }), 'standard')],
      ['POST', '/api/knowledge/standard/back', admin, ({ user, body }) => told(standards.goBack(user, Number(body.id) || 0), 'standard')],
      ['POST', '/api/knowledge/standard/ideas/:id', admin, ({ user, params, body }) => told(standards.settle(user, idIn(params), body.isTaken === true, body.why), 'standard')],

      ['PATCH', '/api/knowledge/night', admin, ({ body }) => told(settings.change(body, (connection.kind()?.models ?? []).map(({ id }) => id)), 'night')],
      ['POST', '/api/knowledge/night/start', admin, ({ user }) => ({ id: runs.start(user) })],
      ['POST', '/api/knowledge/night/halt', admin, () => runs.halt()],
      ['POST', '/api/knowledge/runs/:id/take', admin, ({ params }) => runs.takeWritten(params.id)],
      ['GET', '/api/knowledge/reading', app, ({ user }) => ({ sessions: sources.own(user.id).map(({ sourceId, ...session }) => ({ ...session, agent: sourceOf(sourceId).agent })) })],
      ['PUT', '/api/knowledge/reading/:id', app, ({ user, params, body }) => {
        const { id, ownerId } = access.allowed(user, params.id, 'owner')
        sources.setReading(id, body.isRead === true)
        readingChanged(ownerId)
      }],
      ['GET', '/api/knowledge/sessions/:id', app, ({ user, params }) => {
        const { id, ownerId } = access.allowed(user, params.id, 'view')
        return { ...shown.usedIn(id), ...(ownerId === user.id && { isRead: sources.isRead(id) }) }
      }],

      ['GET', '/api/knowledge/agent', admin, () => connection.forAdmins()],
      ['POST', '/api/knowledge/agent/install', admin, ({ user, body }) => connection.install(user, body.kind)],
      ['POST', '/api/knowledge/agent/connect', admin, ({ user, body }) => connection.connect(user, body)],
      ['POST', '/api/knowledge/agent/try', admin, ({ user }) => connection.retry(user)],
      ['POST', '/api/knowledge/agent/cancel', admin, ({ user }) => connection.cancel(user)],
      ['POST', '/api/knowledge/agent/disconnect', admin, ({ user }) => connection.disconnect(user)],

      // What an agent of theirs asks for, through the Orca of its person.
      ['POST', '/api/knowledge/fetch', app, ({ user, body }) => agents.fetch(user, body)],
      ['POST', '/api/knowledge/show/:id', app, ({ user, params, body }) => agents.showOne(user, idIn(params), body.session)],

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
