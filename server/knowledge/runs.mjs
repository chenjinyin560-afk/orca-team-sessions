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
import { forgetFolder, inLog } from './agent/program.mjs'
import { agentsAtWork } from './agent/work.mjs'
import { layOut } from './folder.mjs'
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
/** The pages hear of a step this often at most. */
const TELLS_EVERY = 5_000
/** Somebody takes a session back while it is read: so soon that is seen here. */
const LOOKS_EVERY = 2_000
const [HALTED, OFF] = ['有人让它停下了', '“知识”这一块关掉了']

/**
 * @param {{ tables: import('./tables.mjs').Tables, store: import('../store.mjs').Store, root: string | null, log: (line: string) => void, isOn: () => boolean, changed: (about?: string) => void, connection: ReturnType<typeof import('./agent/connection.mjs').createConnection>,
 *   settings: ReturnType<typeof import('./settings.mjs').createSettings>, sources: ReturnType<typeof import('./sources.mjs').createSources>, entries: ReturnType<typeof import('./entries.mjs').createEntries>,
 *   standards: ReturnType<typeof import('./standards.mjs').createStandards>, proposeSkills: ReturnType<typeof import('./skills-found.mjs').createSkillsFound>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, skill: ReturnType<typeof import('./skill.mjs').createSkill> }} parts
 */
export function createRuns({ tables, store, root, log, isOn, changed, connection, settings, sources, entries, standards, proposeSkills, proposals, skill }) {
  /** @type {import('./run-views.mjs').Going | null} */
  let going = null
  const month = createMonth({ tables, connection, settings })
  const { one, queued, isFirst, isOpen, latest } = createRunViews({ tables, sources, month, now: () => going })
  const { put, end, finish } = createRunEnds({ tables, changed, one, sources, entries, standards, proposeSkills, proposals, skill })
  const begin = createRunBegins({ changed, settings, sources, entries, isFirst, put })
  const materials = createMaterials({ store, entries, sources, proposals, skill })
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
    if (isNightly && connection.isReady() && due >= since && due >= now() - DAY && !wasAsked() && !month.whyNot() && sources.due(1).sessions.length > 0) ask(null)
    next()
  }

  function ask(user) {
    const { name = '', kind = '' } = connection.shown() ?? {}
    const id = Number(tables.run('INSERT INTO knowledge_runs (state, asked_at, asked_by, json) VALUES (?, ?, ?, ?)', 'waiting', now(), user?.id ?? null, JSON.stringify({ kind: 'night', agent: { kind, name }, model: settings.get().model })).lastInsertRowid)
    changed('night')
    return id
  }

  /** Whether an administrator can have something begun now; else why not. */
  function requireReady() {
    if (!connection.isReady()) throw new Refusal(409, 'no_agent', '还没有给团队服务器接上 AI')
    if (connection.isBusy()) throw new Refusal(409, 'busy', '正在接 AI，等那一步完了再来')
    if (month.whyNot()) throw new Refusal(409, 'spent', month.whyNot())
  }

  function start(user) {
    requireReady()
    // One that has ended is only cleared away still: another one waits for that, and begins.
    if ([...queued(), ...(going ? [one(going.id)] : [])].some(({ endedAt }) => endedAt === null)) throw new Refusal(409, 'busy', '正在整理，等这一次完了再来')
    if (sources.due(1).sessions.length === 0) throw new Refusal(409, 'nothing_new', '上次整理以后，还没有新的内容可以读')
    const id = ask(user)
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
    going = { id: run.id, at: '准备材料', progress: null, spent: null, toldAt: 0, halt: new AbortController(), quoted: [] }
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
    const { id, sessions, model } = one(run.id)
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
        const { text: standard, kinds } = standards.textNow()
        const cutAt = (name) => (byName.get(name).isCut ? byName.get(name).to : null)
        const { quoted, ...laidOut } = materials(sessions)
        going.quoted = quoted
        await layOut(folder, { ...laidOut, standard }, { piecesOf: (name) => sources.piecesOf(byName.get(name)), cutAt }, { onStep: step, mustStop: () => signal.throwIfAborted() })
        ready = connection.open()
        const names = Object.fromEntries(sessions.map(({ name, title }) => [name, title]))
        agents = await agentsAtWork({ root, folder, ready, names, mostTime: MOST_TIME, signal, told: { onStep: step, log } })
        const onRead = (progress) => { going.progress = progress }
        came = await goThrough({
          agents, def: ready.def, folder, model, froms: Object.fromEntries(sessions.map(({ name, from }) => [name, from])), kinds, purse: month.purseOf(id, agents.spent), whyNot: () => whyNot(id), signal, onRead
        })
      } catch (error) {
        if (!signal.aborted) throw error
        came = { why: '', result: null, note: '', unread: [], upTo: new Map(), wasForNothing: false }
      } finally {
        stopWatching()
        if (signal.aborted) step('')
        await agents?.close()
        going.spent = agents?.spent() ?? null
      }
      // Asked once more now: until here somebody could end it.
      const why = signal.aborted ? signal.reason.message : came.why
      finish(id, { ...came, why, wasForNothing: came.wasForNothing && !signal.aborted, spent: going.spent, sessions: [...byName.values()], isHalted: why === HALTED, isVoid: why === WITHDRAWN || !sources.areOpen(going.quoted) })
    } finally {
      await ready?.done()
      await forgetFolder(folder).catch((error) => log(`整理用过的文件夹没有删干净：${inLog(error)}`))
    }
  }

  /** Whether a run that goes on may do so. */
  function whyNot(id) {
    if (!isOn()) return OFF
    return isOpen(one(id)) && sources.areOpen(going?.quoted ?? []) ? '' : WITHDRAWN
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

  return { start, halt, latest, setAside, isRunning: () => going !== null, stop }
}
