/**
 * Each time that agents go through the sessions, on the team server itself: when it is due, what they are given, and what is
 * done with what they bring. This prepares and checks the form, and decides nothing: what to make of the sessions is the
 * agents' to say, and whether to take it is an administrator's.
 *
 * `waiting`, `running`, and then `done`, `failed` or `halted`, one at a time. Of one that failed or was halted, what the agents
 * had written by then stays to be looked at; the knowledge is not touched, and the sessions are read again the next time.
 */
import path from 'node:path'
import { every, now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { unasked } from '../unasked.mjs'
import { forgetFolder } from './agent/program.mjs'
import { agentsAtWork } from './agent/work.mjs'
import { layOut } from './folder.mjs'
import { createMonth } from './month.mjs'
import { goThrough } from './night.mjs'
import { ALL_GONE, createRunEnds } from './run-ends.mjs'
import { createRunViews } from './run-views.mjs'
import { FIRST_SESSIONS, lastDue } from './settings.mjs'

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000]
/** Anthropic says of its own that such a run takes minutes to a few hours. */
const MOST_TIME = 3 * HOUR
/** Of what people did not take, how far back the agent is told. */
const LAST_TIMES = 30 * DAY
/** How many sessions a trial of a text goes over, and how many wait for their turn. */
const [MOST_TRIED, MOST_WAITING] = [5, 3]
/** What the agents did, line by line, is kept of so many runs; and so much of each. */
const [LOGS_KEPT, MOST_LINES] = [10, 5_000]
/** The pages hear of a step this often at most. */
const TELLS_EVERY = 5_000
const HALTED = '有人让它停下了'

/**
 * @param {{ tables: import('./tables.mjs').Tables, store: import('../store.mjs').Store, root: string | null, log: (line: string) => void, isOn: () => boolean, changed: (about?: string) => void, connection: ReturnType<typeof import('./agent/connection.mjs').createConnection>,
 *   settings: ReturnType<typeof import('./settings.mjs').createSettings>, trials: ReturnType<typeof import('./trials.mjs').createTrials>, sources: ReturnType<typeof import('./sources.mjs').createSources>, entries: ReturnType<typeof import('./entries.mjs').createEntries>,
 *   standards: ReturnType<typeof import('./standards.mjs').createStandards>, use: ReturnType<typeof import('./use.mjs').createUse>, roots: ReturnType<typeof import('./roots.mjs').createRoots>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, skill: ReturnType<typeof import('./skill.mjs').createSkill> }} parts
 */
export function createRuns({ tables, store, root, log, isOn, changed, connection, settings, trials: said, sources, entries, standards, use, roots, proposals, skill }) {
  /** @type {import('./run-views.mjs').Going | null} */
  let going = null
  const month = createMonth({ tables, connection, settings })
  const { one, queued, isFirst, logOf, latest, trials } = createRunViews({ tables, sources, month, now: () => going })
  const { put, end, finish, takeWritten } = createRunEnds({ tables, changed, one, sources, entries, standards, roots, proposals, skill })
  let isClosed = false
  // What an earlier run of the server was in the middle of has ended with it, and what it had laid out goes.
  tables.run(`UPDATE knowledge_runs SET state = 'failed', ended_at = ?, json = json_set(json, '$.why', '团队服务器重启了，没有整理完') WHERE state = 'running'`, now())
  if (root) void forgetFolder(path.join(root, 'work')).catch((error) => log(`上次整理留下的文件夹没有删干净：${error.message}`))
  const stopLooking = every(MINUTE, () => unasked(log, look))

  function stop() {
    isClosed = true
    stopLooking()
    going?.stop('团队服务器停了')
  }

  // ----- when -----

  /** Once a minute: whether it is time, and whether something waits for its turn. */
  function look() {
    if (!isOn()) return going?.stop('“知识”这一块关掉了')
    const { isOn: isNightly, at, since } = settings.get()
    const due = lastDue(at, now())
    const wasAsked = () => tables.get(`SELECT 1 FROM knowledge_runs WHERE asked_at >= ? AND json_extract(json, '$.kind') = 'night' AND asked_by IS NULL`, due)
    // Nothing new was said, or nothing may be spent any more: that is no reason to wake an agent.
    if (isNightly && connection.isReady() && due >= since && due >= now() - DAY && !wasAsked() && !month.isSpent() && sources.due(1).sessions.length > 0) ask(null, { kind: 'night' })
    next()
  }

  function ask(user, about) {
    const { name = '', kind = '' } = connection.shown() ?? {}
    const id = Number(tables.run('INSERT INTO knowledge_runs (state, asked_at, asked_by, json) VALUES (?, ?, ?, ?)', 'waiting', now(), user?.id ?? null, JSON.stringify({ ...about, agent: { kind, name }, model: settings.get().model })).lastInsertRowid)
    changed('night')
    return id
  }

  /** Whether an administrator can have something begun now; else why not. */
  function requireReady() {
    if (!connection.isReady()) throw new Refusal(409, 'no_agent', '还没有给团队服务器接上 AI')
    if (connection.isBusy()) throw new Refusal(409, 'busy', '正在接 AI，等那一步完了再来')
    if (month.isSpent()) throw new Refusal(409, 'spent', `这个月已经${month.spentWords()}，到了上限。下个月 1 号再开始，或者把上限调高`)
    if (queued().length >= MOST_WAITING) throw new Refusal(409, 'busy', '已经有几个排着了，等它们完了再来')
  }

  function start(user) {
    requireReady()
    if (queued().some(({ kind }) => kind === 'night') || (going && one(going.id).kind === 'night')) throw new Refusal(409, 'busy', '正在整理，等这一次完了再来')
    if (sources.due(1).sessions.length === 0) throw new Refusal(409, 'nothing_new', '上次整理以后，还没有新的内容可以读')
    const id = ask(user, { kind: 'night' })
    next()
    return id
  }

  /**
   * What would come of a few sessions by the standard as it is, and by the one that somebody is writing. Nothing of it is kept but to be looked at.
   * @param {{ sessionIds: string[], standard: object }} asked
   */
  function startTrial(user, { sessionIds, standard }) {
    requireReady()
    const ids = [...new Set((Array.isArray(sessionIds) ? sessionIds : []).map(String))].filter(sources.mayRead)
    if (ids.length === 0 || ids.length > MOST_TRIED) throw new Refusal(400, 'bad_input', `挑 1 到 ${MOST_TRIED} 个共享给全团队的会话`)
    const id = ask(user, { kind: 'trial', picked: ids, texts: [{ name: '现在的标准', ...standards.textNow() }, { name: '改过的标准', ...standards.textOf(standards.from(standard)) }] })
    next()
    return id
  }

  /** The one that waits longest has its turn once nothing goes on. */
  function next() {
    const [run] = going || isClosed || connection.isBusy() ? [] : queued()
    if (!run) return
    going = { id: run.id, at: '准备材料', read: 0, all: 0, spent: null, toldAt: 0, stop: () => {}, isHalted: false }
    void go(run).catch((error) => {
      log(`整理团队知识：${error.message}`)
      if (one(run.id).state === 'waiting' || one(run.id).state === 'running') end(run.id, 'failed', { why: forEverybody(error), spent: going?.spent })
    }).finally(() => {
      going = null
      if (!isClosed) unasked(log, next)
    })
  }

  // ----- a run -----

  /** What the system says of a file has the place of it in it: that is for the log. */
  const forEverybody = (error) => (error.syscall || (error.constructor !== Error && !(error instanceof Refusal)) ? '服务器上出了别的错，原因在服务器的日志里' : error.message)

  async function go(run) {
    begin(run)
    const { id, sessions, texts, model } = one(run.id)
    const folder = path.join(root, 'work', `run-${id}`)
    let ready = null
    let agents = null
    try {
      await connection.prove()
      const standardTexts = texts ?? [{ name: '标准', ...standards.textNow() }]
      const byName = new Map(sessions.map((session) => [session.name, session]))
      await layOut(folder, { ...materials(sessions), standards: standardTexts }, (name) => sources.piecesOf(byName.get(name)), step)
      ready = connection.open()
      const names = Object.fromEntries(sessions.map(({ name, title }) => [name, title]))
      agents = await agentsAtWork({ root, folder, ready, names, mostTime: MOST_TIME, told: { onStep: step, onLine: (line) => noteLine(id, line), log } })
      if (going.isHalted) agents.stop(HALTED)
      going.stop = agents.stop
      const onRead = (read, all) => Object.assign(going, { read, all })
      const came = await goThrough({ agents, def: ready.def, folder, model, names, standards: standardTexts, most: month.mostOfOne(), onRead })
      finish(id, { ...came, spent: agents.spent(), sessions: [...byName.values()], isHalted: going.isHalted })
    } finally {
      agents?.close()
      await ready?.done()
      await forgetFolder(folder).catch((error) => log(`整理用过的文件夹没有删干净：${error.message}`))
    }
  }

  /** Which sessions it is about is settled now, and not when it was asked for. */
  function begin(run) {
    const most = settings.get().sessions
    const { sessions: found, left } = run.kind === 'trial' ? { sessions: run.picked.filter(sources.mayRead).map(sources.whole), left: 0 } : sources.due(isFirst() ? Math.min(FIRST_SESSIONS, most) : most)
    if (found.length === 0) throw new Error(ALL_GONE)
    const copies = sources.copiesAmong(found.map((session) => session.id))
    const names = new Map(found.map((session, nth) => [session.id, `s${String(nth + 1).padStart(2, '0')}`]))
    const sessions = found.map((session) => ({ ...session, name: names.get(session.id), copyOf: names.get(copies.get(session.id)) ?? null }))
    put({ ...run, state: 'running', beganAt: now(), endedAt: null, sessions, left, revs: Object.fromEntries(entries.revs()) })
    tables.run(`DELETE FROM knowledge_log WHERE run_id NOT IN (SELECT id FROM knowledge_runs WHERE json_extract(json, '$.kind') != 'wall' ORDER BY id DESC LIMIT ?)`, LOGS_KEPT)
    changed('night')
  }

  /** All that is laid out for the agents, but what was said in the sessions. */
  function materials(sessions) {
    const nameOf = (userId) => store.findUser(userId)?.name ?? ''
    const titleOf = ({ sessionId }) => (sessionId && sources.mayRead(sessionId) ? store.getSession(sessionId)?.title : null)
    const since = now() - LAST_TIMES
    return {
      entries: entries.all().filter(({ state }) => state === 'on' || state === 'weak').map(({ id, kind, when, do: act, good, repository, sure, by, at, places, state, wrong }) => ({
        id, kind, when, do: act, good, repository, sure, takenBy: nameOf(by), takenAt: at, state, wrong: wrong?.why ?? '', use: use.ofEntry(id), trial: said.of(id),
        places: places.flatMap((place) => (titleOf(place) ? [{ title: titleOf(place), quote: place.quote }] : []))
      })),
      roots: roots.forAgent(), last: proposals.notTaken(since), skill: skill.forAgent(since),
      sessions: sessions.filter(({ id }) => sources.mayRead(id)).map(({ id: _, ownerId: __, ...session }) => session)
    }
  }

  function step(words, spent = null) {
    if (!going) return
    going.at = words
    going.spent = spent ?? going.spent
    if (now() - going.toldAt < TELLS_EVERY) return
    going.toldAt = now()
    changed('step')
  }

  function noteLine(id, line) {
    if (tables.get('SELECT count(*) AS count FROM knowledge_log WHERE run_id = ?', id).count < MOST_LINES) tables.run('INSERT INTO knowledge_log (run_id, text) VALUES (?, ?)', id, line)
  }

  /** An administrator presses 停下. One that waits does not begin; one that goes on is ended at once, and what it has written stays. */
  function halt() {
    for (const run of queued()) if (run.id !== going?.id) end(run.id, 'halted', { why: '' })
    if (!going) return
    going.isHalted = true
    going.stop(HALTED)
    step('正在停下')
  }

  return { start, startTrial, halt, takeWritten, logOf, latest, trials, noteSpent: month.noteSpent, isRunning: () => going !== null, stop }
}
