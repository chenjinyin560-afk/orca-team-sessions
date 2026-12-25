/**
 * The block `knowledge`: what the team has learned, and what the agents of everybody look up. The circle that it makes: at night
 * agents go through the sessions on this server (`runs.mjs`) by the team's own standard (`standards.mjs`) and say what they would
 * keep; administrators publish that or not (`found.mjs`); what holds (`entries.mjs`) is looked up by any agent that has the skill
 * 团队知识 (`skill.mjs`), which is published with it. Who looks something up is noted nowhere: where somebody did and found
 * nothing, the agents see in the sessions that were shared, and write the skill anew by that.
 *
 * There is no other way in. Whoever is in the team reads all of it, gives an entry to a session of theirs, and writes at the
 * standard; everything else administrators decide. What a block is made of, `blocks.mjs` says.
 */
import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { sourceOf } from '../../host/agents.mjs'
import { HEADINGS } from '../../host/knowledge/standard.mjs'
import { every } from '../clock.mjs'
import { unasked } from '../unasked.mjs'
import { createConnection } from './agent/connection.mjs'
import { createByAgents } from './by-agents.mjs'
import { createByPeople } from './by-people.mjs'
import { createEntries } from './entries.mjs'
import { OLDER } from './for-older.mjs'
import { createFound } from './found.mjs'
import { createGone } from './gone.mjs'
import { createProposals } from './proposals.mjs'
import { createRuns } from './runs.mjs'
import { createSettings } from './settings.mjs'
import { createShown } from './shown.mjs'
import { createSkill } from './skill.mjs'
import { createSkillsFound } from './skills-found.mjs'
import { createSources } from './sources.mjs'
import { createStandards } from './standards.mjs'
import { SCHEMA } from './tables.mjs'

const HOUR = 3_600_000

/** @type {import('../blocks.mjs').Block} */
export const knowledge = { name: 'knowledge', create: createKnowledge }

/** @param {import('../blocks.mjs').Needs} needs */
function createKnowledge({ store, live, access, tell, log, isOn }) {
  const tables = store.tables(SCHEMA)
  const everybody = () => store.listUsers().map(({ id }) => id)
  /** Everybody's page reads it anew; and the computers their copy, unless it is only about something else than the entries. @param {string} [about] */
  const changed = (about = '') => {
    tell(everybody(), 'knowledge.changed', { about })
    if (about === '') live.sendAll('host:', 'knowledge.changed', {})
  }
  /** Which of their sessions are read at night is nobody else's business. */
  const readingChanged = (ownerId) => tell([ownerId], 'knowledge.changed', { about: 'reading' })

  const gone = createGone({ tables })
  const entries = createEntries({ tables, placesKept: gone.placesKept })
  const sources = createSources({ tables })
  const standards = createStandards({ store })
  const settings = createSettings({ tables })
  const proposals = createProposals({ tables, entries, sources, standards })
  const skill = createSkill({ tables, store, entries, sources, proposals, isOn, log })
  entries.goesWith(skill.follow)
  const found = createFound({ entries, proposals, skill })
  const root = folderFor(tables)
  const connection = createConnection({ tables, root, log, changed, isRunning: () => runs.isRunning(), setAside: (def, isPlan, userId) => runs.setAside(def, isPlan, userId) })
  const runs = createRuns({ tables, store, root, log, isOn, changed, connection, settings, sources, entries, standards, proposeSkills: createSkillsFound({ store, log }), proposals, skill })
  /** Nobody but its owner may open this session any more; without one, whichever that is so of. @param {string} [id] */
  function forget(id) {
    if (!gone.forget(id)) return
    skill.tidy()
    changed('own')
  }
  // Also what was so before this server began, or while this block was turned off.
  unasked(log, forget)
  const stop = every(HOUR, () => unasked(log, () => {
    forget()
    skill.tidy()
    if (proposals.tidy()) changed()
  }))

  const shown = createShown({ tables, store, entries, proposals, found, skill, settings, connection, runs })
  const people = createByPeople({ entries, standards, skill })
  const agents = createByAgents({ entries })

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
      ['POST', '/api/knowledge/entries/:id/back', admin, ({ user, params, body }) => told(people.back(user, idIn(params), body))],
      ['POST', '/api/knowledge/undo', admin, ({ user, body }) => told(entries.undo(user, body.undo))],
      ['GET', '/api/knowledge/versions', app, ({ query }) => entries.versions(Number(query.before) || 0)],
      ['POST', '/api/knowledge/versions/:id', admin, ({ user, params }) => told(people.goBack(user, idIn(params)))],

      ['POST', '/api/knowledge/proposals/preview', admin, ({ body }) => found.preview(body.ids)],
      ['POST', '/api/knowledge/proposals/publish', admin, ({ user, body }) => told(found.publish(user, body))],
      ['POST', '/api/knowledge/proposals/leave', admin, ({ user, body }) => told(found.leaveAll(user, body))],
      ['PUT', '/api/knowledge/proposals/:id', admin, ({ user, params, body }) => told(found.putRight(user, idIn(params), body), 'own')],
      ['POST', '/api/knowledge/proposals/:id/leave', admin, ({ user, params }) => told(proposals.leave(user, idIn(params)), 'own')],

      ['GET', '/api/knowledge/standard', app, () => ({ ...OLDER.standard, ...standards.now(), headings: HEADINGS })],
      ['GET', '/api/knowledge/standard/history', app, ({ query }) => standards.history(query)],
      ['PUT', '/api/knowledge/standard', app, ({ user, body }) => told(standards.save(user, body), 'standard')],
      ['POST', '/api/knowledge/standard/back', app, ({ user, body }) => told(standards.goBack(user, body), 'standard')],

      ['PATCH', '/api/knowledge/night', admin, ({ body }) => told(settings.change(body, (connection.kind()?.models ?? []).map(({ id }) => id)), 'night')],
      ['POST', '/api/knowledge/night/start', admin, ({ user }) => ({ id: runs.start(user) })],
      ['POST', '/api/knowledge/night/halt', admin, () => runs.halt()],
      ['GET', '/api/knowledge/reading', app, ({ user }) => ({ sessions: sources.own(user.id).map(({ sourceId, ...session }) => ({ ...session, agent: sourceOf(sourceId).agent })) })],
      ['PUT', '/api/knowledge/reading/:id', app, ({ user, params, body }) => {
        const { id, ownerId } = access.allowed(user, params.id, 'owner')
        sources.setReading(id, body.isRead === true)
        readingChanged(ownerId)
      }],
      ['GET', '/api/knowledge/sessions/:id', app, ({ user, params }) => ({ ...OLDER.session, isRead: sources.isRead(access.allowed(user, params.id, 'owner').id) })],

      ['GET', '/api/knowledge/agent', admin, () => connection.forAdmins()],
      ['POST', '/api/knowledge/agent/install', admin, ({ user, body }) => connection.install(user, body.kind)],
      ['POST', '/api/knowledge/agent/connect', admin, ({ user, body }) => connection.connect(user, body)],
      ['POST', '/api/knowledge/agent/try', admin, ({ user }) => connection.retry(user)],
      ['POST', '/api/knowledge/agent/cancel', admin, ({ user }) => connection.cancel(user)],
      ['POST', '/api/knowledge/agent/disconnect', admin, ({ user }) => connection.disconnect(user)],

      // What an agent of theirs asks for, through the Orca of its person.
      ['POST', '/api/knowledge/fetch', app, ({ body }) => agents.fetch(body)],
      ['POST', '/api/knowledge/show/:id', app, ({ params }) => agents.showOne(idIn(params))],

      // For the program on each computer, also those that Orca reaches over SSH or WSL.
      ['GET', '/api/knowledge/handed', {}, agents.handed]
    ],
    /** What its owner says of it as they share it counts from the same moment on: no night comes in between. */
    shared(session, _before, said) {
      if (typeof said?.isRead === 'boolean') sources.setReading(session.id, said.isRead)
      forget(session.id)
      readingChanged(session.ownerId)
    },
    deleted: ({ id }) => forget(id),
    async stop() {
      stop()
      skill.stop()
      await Promise.all([connection.stop(), runs.stop()])
    }
  }
}

/** Beside the database, wherever that is; null for one that is only in memory. By where it really is: what holds an agent to its folder does not go by links. */
function folderFor(tables) {
  const { file } = tables.get('PRAGMA database_list') ?? {}
  if (!file) return null
  const folder = path.join(realpathSync.native(path.dirname(file)), 'agents')
  return existsSync(folder) ? realpathSync.native(folder) : folder
}
