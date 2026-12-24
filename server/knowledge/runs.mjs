/**
 * Each time that agents go through the sessions, on the team server itself: when it is due, what they are given, and what is
 * done with what they bring. This prepares and checks the form, and decides nothing: what to make of the sessions is the
 * agents' to say, and whether to take it is an administrator's.
 *
 * `waiting`, `running`, and then `done`, `failed` or `halted`, one at a time. Of one that failed or was halted, what the agents
 * had written by then stays to be looked at; the knowledge is not touched, and the sessions are read again the next time. It
 * is over once none of its agents is there any more.
 *
 * Two things can change while one goes on, and are asked anew all the time: whether all that it reads is still open to the
 * whole team, else it ends and nothing of it is kept; and whether anything that costs may still be begun.
 */
import path from 'node:path'
import { every, now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { unasked } from '../unasked.mjs'
import { inLog } from './agent/connection.mjs'
import { forgetFolder } from './agent/program.mjs'
import { agentsAtWork } from './agent/work.mjs'
import { holdsWords, layOut } from './folder.mjs'
import { createMonth } from './month.mjs'
import { createMaterials } from './materials.mjs'
import { goThrough } from './night.mjs'
import { createRunBegins } from './run-begins.mjs'
import { createRunEnds } from './run-ends.mjs'
import { createRunViews, WITHDRAWN } from './run-views.mjs'
import { lastDue } from './settings.mjs'

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000]
/** Anthropic says of its own that such a run takes minutes to a few hours. */
const MOST_TIME = 3 * HOUR
/** How many sessions a trial of a text goes over, and how many wait for their turn. */
const [MOST_TRIED, MOST_WAITING] = [5, 3]
/** So much is kept of what the agents did in a run, line by line. */
const MOST_LINES = 5_000
/** The pages hear of a step this often at most. */
const TELLS_EVERY = 5_000
/** Somebody takes a session back while it is read: so soon that is seen here. */
const LOOKS_EVERY = 2_000
const [HALTED, OFF, BLACKED] = ['有人让它停下了', '“知识”这一块关掉了', '管理员涂掉了一段不该写的字，这次整理读过它，所以作废']
/** For these, nothing of a run is kept. */
const VOID = [WITHDRAWN, BLACKED]

/**
 * @param {{ tables: import('./tables.mjs').Tables, store: import('../store.mjs').Store, root: string | null, log: (line: string) => void, isOn: () => boolean, changed: (about?: string) => void, connection: ReturnType<typeof import('./agent/connection.mjs').createConnection>,
 *   settings: ReturnType<typeof import('./settings.mjs').createSettings>, trials: ReturnType<typeof import('./trials.mjs').createTrials>, sources: ReturnType<typeof import('./sources.mjs').createSources>, entries: ReturnType<typeof import('./entries.mjs').createEntries>,
 *   standards: ReturnType<typeof import('./standards.mjs').createStandards>, use: ReturnType<typeof import('./use.mjs').createUse>, roots: ReturnType<typeof import('./roots.mjs').createRoots>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, skill: ReturnType<typeof import('./skill.mjs').createSkill> }} parts
 */
export function createRuns({ tables, store, root, log, isOn, changed, connection, settings, trials: said, sources, entries, standards, use, roots, proposals, skill }) {
  /** @type {import('./run-views.mjs').Going | null} */
  let going = null
  const month = createMonth({ tables, connection, settings })
  const { one, queued, isFirst, isOpen, logOf, latest, trials } = createRunViews({ tables, sources, month, now: () => going })
  const { put, end, finish, takeWritten } = createRunEnds({ tables, changed, one, sources, entries, standards, roots, proposals, skill })
  const begin = createRunBegins({ tables, changed, settings, sources, entries, isFirst, put })
  const materials = createMaterials({ store, entries, sources, use, roots, proposals, skill, trials: said })
  let isClosed = false
  /** What goes on, until all of it is cleared away. */
  let goesOn = Promise.resolve()
  // What an earlier run of the server was in the middle of has ended with it, and what it had laid out goes.
  tables.run(`UPDATE knowledge_runs SET state = 'failed', ended_at = ?, json = json_set(json, '$.why', '团队服务器重启了，没有整理完') WHERE state = 'running'`, now())
  if (root) void forgetFolder(path.join(root, 'work')).catch((error) => log(`上次整理留下的文件夹没有删干净：${inLog(error)}`))
  const stopLooking = every(MINUTE, () => unasked(log, look))

  /** With the server. It is done once no agent is there any more, and what they had written is noted down. */
  function stop() {
    isClosed = true
    stopLooking()
    endNow('团队服务器停了')
    return goesOn
  }

  const endNow = (why) => going?.halt.abort(new Error(why))

  // ----- when -----

  /** Once a minute: whether it is time, and whether something waits for its turn. */
  function look() {
    if (!isOn()) return endNow(OFF)
    const { isOn: isNightly, at, since } = settings.get()
    const due = lastDue(at, now())
    const wasAsked = () => tables.get(`SELECT 1 FROM knowledge_runs WHERE asked_at >= ? AND json_extract(json, '$.kind') = 'night' AND asked_by IS NULL`, due)
    // Nothing new was said, or nothing may be spent any more: that is no reason to wake an agent.
    if (isNightly && connection.isReady() && due >= since && due >= now() - DAY && !wasAsked() && !month.whyNot() && sources.due(1).sessions.length > 0) ask(null, { kind: 'night' })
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
    if (month.whyNot()) throw new Refusal(409, 'spent', month.whyNot())
    if (queued().length >= MOST_WAITING) throw new Refusal(409, 'busy', '已经有几个排着了，等它们完了再来')
  }

  function start(user) {
    requireReady()
    // One that has ended is only cleared away still: another one waits for that, and begins.
    if ([...queued(), ...(going ? [one(going.id)] : [])].some(({ kind, endedAt }) => kind === 'night' && endedAt === null)) throw new Refusal(409, 'busy', '正在整理，等这一次完了再来')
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

  /** Why nothing may be begun now that costs. */
  const whyNotNow = () => (!isOn() ? OFF : !connection.isReady() ? '团队服务器上的 AI 现在用不了' : month.whyNot())

  /** The one that waits longest has its turn once nothing goes on. What was asked for before somebody turned this off, or the month was used up, is not begun afterwards. */
  function next() {
    const [run] = going || isClosed || connection.isBusy() ? [] : queued()
    if (!run) return
    const whyNot = whyNotNow()
    if (whyNot) {
      for (const { id } of queued()) end(id, 'failed', { why: whyNot })
      return
    }
    going = { id: run.id, at: '准备材料', read: 0, all: 0, spent: null, toldAt: 0, halt: new AbortController() }
    goesOn = go(run).catch((error) => {
      log(`整理团队知识：${inLog(error)}`)
      if (one(run.id).state === 'waiting' || one(run.id).state === 'running') end(run.id, 'failed', { why: forEverybody(error), spent: going?.spent })
    }).catch((error) => log(`整理团队知识，没有记下怎么结束的：${inLog(error)}`)).finally(() => {
      going = null
      if (!isClosed) unasked(log, next)
    })
  }

  // ----- a run -----

  const folderOf = (id) => path.join(root, 'work', `run-${id}`)

  /** What the system says of a file has the place of it in it: that is for the log. */
  const forEverybody = (error) => (error.syscall || error.cmd !== undefined || (error.constructor !== Error && !(error instanceof Refusal)) ? '服务器上出了别的错，原因在服务器的日志里' : error.message)

  async function go(run) {
    begin(run)
    const { id, sessions, texts, model } = one(run.id)
    const { halt } = going
    const { signal } = halt
    const folder = folderOf(id)
    const byName = new Map(sessions.map((session) => [session.name, session]))
    const stopWatching = every(LOOKS_EVERY, () => unasked(log, () => {
      const why = whyNot(id)
      if (why) endNow(why)
    }))
    let [ready, agents, came] = [null, null, null]
    try {
      try {
        await connection.prove(signal)
        signal.throwIfAborted()
        const standardTexts = texts ?? [{ name: '标准', ...standards.textNow() }]
        const cutAt = (name) => (byName.get(name).isCut ? byName.get(name).to : null)
        await layOut(folder, { ...materials(sessions), standards: standardTexts }, { piecesOf: (name) => sources.piecesOf(byName.get(name)), cutAt }, { onStep: step, mustStop: () => signal.throwIfAborted() })
        ready = connection.open()
        const names = Object.fromEntries(sessions.map(({ name, title }) => [name, title]))
        agents = await agentsAtWork({ root, folder, ready, names, mostTime: MOST_TIME, signal, told: { onStep: step, onLine: (line) => noteLine(id, line), log } })
        const onRead = (read, all) => Object.assign(going, { read, all })
        came = await goThrough({
          agents, def: ready.def, folder, model, names, froms: Object.fromEntries(sessions.map(({ name, from }) => [name, from])), standards: standardTexts, purse: month.purseOf(id, agents.spent), whyNot: () => whyNot(id), signal, onRead
        })
      } catch (error) {
        if (!signal.aborted) throw error
        came = { why: '', results: [], note: '', unread: [], upTo: new Map(), wasForNothing: false }
      } finally {
        stopWatching()
        if (signal.aborted) step('')
        await agents?.close()
        going.spent = agents?.spent() ?? null
      }
      // Asked once more now: until here somebody could end it, or black out what it was given.
      const why = signal.aborted ? signal.reason.message : came.why
      finish(id, { ...came, why, wasForNothing: came.wasForNothing && !signal.aborted, spent: going.spent, sessions: [...byName.values()], isHalted: why === HALTED, isVoid: VOID.includes(why) })
    } finally {
      await ready?.done()
      await forgetFolder(folder).catch((error) => log(`整理用过的文件夹没有删干净：${inLog(error)}`))
    }
  }

  /** Words were blacked out: a run that had them before it would write them down again. What it is given of the sessions is not looked at, as they stay what they are. @param {(text: string) => string} clean */
  function forgetWords(clean) {
    if (going && holdsWords(folderOf(going.id), clean)) endNow(BLACKED)
  }

  /** Whether a run that goes on may do so. */
  function whyNot(id) {
    if (!isOn()) return OFF
    return isOpen(one(id)) ? '' : WITHDRAWN
  }

  /** Once it is to end, nothing more is told of what its agents do: that can be what somebody has just taken back. */
  function step(words, spent = null) {
    if (!going) return
    going.at = going.halt.signal.aborted ? '正在停下，等 AI 都结束' : words
    going.spent = spent ?? going.spent
    if (now() - going.toldAt < TELLS_EVERY) return
    going.toldAt = now()
    // A server that ends in the middle still knows then what of the month is gone.
    if (going.spent) tables.run(`UPDATE knowledge_runs SET json = json_set(json, '$.spent', json(?)) WHERE id = ? AND state = 'running'`, JSON.stringify(going.spent), going.id)
    changed('step')
  }

  function noteLine(id, line) {
    if (going?.halt.signal.aborted) return
    if (tables.get('SELECT count(*) AS count FROM knowledge_log WHERE run_id = ?', id).count < MOST_LINES) tables.run('INSERT INTO knowledge_log (run_id, text) VALUES (?, ?)', id, line)
  }

  /** For trying an agent, which costs as well. Throws where there is not enough for that, or this block is turned off. */
  function setAside(def, isPlan, userId) {
    if (!isOn()) throw new Refusal(409, 'off', OFF)
    return month.setAside(def, isPlan, userId)
  }

  /** An administrator presses 停下. One that waits does not begin; one that goes on is ended at once, and what it has written stays. */
  function halt() {
    for (const run of queued()) if (run.id !== going?.id) end(run.id, 'halted', { why: '' })
    if (!going) return
    endNow(HALTED)
    going.toldAt = 0
    step('')
  }

  return { start, startTrial, halt, takeWritten, logOf, latest, trials, setAside, forgetWords, isRunning: () => going !== null, stop }
}
