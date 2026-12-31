/**
 * Which sessions stand on the left of somebody's Orca: what colleagues share with this person, by colleague and project, as the
 * team server lists it. What the server does not give out is not here, so nothing has to be kept back. This person's own ones
 * are not listed, as they stand there already. What is said in a session is for contents.mjs, on the same object.
 */
const LIMIT = 200
const [SOON, AGAIN] = [250, 3_000]
/** While many are at work something changes all the time, and each time it is the whole list that is read: twice within so long at most. What somebody shares is two changes. */
const TWICE_IN = 3_000
const NO_PROJECT = '没有项目'

/** Orca takes 8 to 128 of these signs. */
const nameFor = (sharedId) => String(sharedId).replace(/[^\w-]/g, '_').padEnd(8, '_').slice(0, 128)

/**
 * @param {object} about
 * @param {{ call: (method: string, path: string) => Promise<any> }} about.link
 * @param {ReturnType<typeof import('./contents.mjs').createContents>} about.contents
 * @param {(what: { list?: boolean, sessionId?: string }) => void} about.changed
 * @param {Hidden} [about.hidden] what this person took off the left @param {(hidden: Hidden) => void} [about.keep] writes that down
 * @typedef {{ sessions?: Record<string, number>, colleagues?: Record<string, number> }} Hidden a session, or all of a colleague -> when
 */
export function createNames({ link, contents, changed, hidden = {}, keep = () => {} }) {
  /** What stands there now, by the name that Orca has for it. @type {Map<string, import('./machine.mjs').Session>} */
  const sessions = new Map()
  /** Shared, and taken off by this person: they come back once somebody goes on with them. */
  let away = { ...hidden.sessions }
  /** Colleagues whom this person has Orca hide: their sessions go on here, and Orca has them shown again (“已隐藏的项目”). */
  let colleaguesAway = { ...hidden.colleagues }
  const keeps = () => keep({ sessions: away, colleagues: colleaguesAway })
  /** This person's own Orca has lost the team server: of nobody is it known what they are at. */
  let isCut = false
  let reading = null
  let isStale = false
  let isOver = false
  /** @type {{ at: number, timer: NodeJS.Timeout } | null} when it is read the next time */
  let next = null
  /** When it was read the last two times. */
  let readAt = [-Infinity, -Infinity]

  /** Why nothing gets to a session now, in one sentence; '' where it does. */
  function lostOf({ owner, isOff }) {
    if (isCut) return '你的 Orca 没连上团队服务器，现在送不到。'
    return isOff ? `${owner} 的电脑没连上，现在送不到。` : ''
  }
  const withLost = (about) => { const lost = lostOf(about); return { ...about, lost, isLost: lost !== '' } }

  const aboutOf = (one) => withLost({
    id: nameFor(one.id), sharedId: one.id, agent: one.agent?.kind ?? 'claude', title: one.title, shownAs: one.note || undefined, owner: one.owner, ownerId: one.ownerId, project: one.project || NO_PROJECT, at: one.updatedAt ?? 0, since: one.createdAt ?? 0,
    mayWrite: one.canEdit, state: { starting: 'working' }[one.state] ?? one.state, isOff: Boolean(one.lastState || one.disconnected), model: one.model || undefined, doing: one.doing
  })

  /** @param {(session: import('./machine.mjs').Session) => 'gone' | 'beyond' | 'unknown'} missing what it means that one is not in the list */
  function take(listed, missing) {
    const there = new Set()
    let isOther = false
    for (const one of listed) {
      if (one.mine || !one.canOpen) continue
      const about = aboutOf(one)
      if (away[about.id] >= about.at) continue
      there.add(about.id)
      const known = sessions.get(about.id)
      if (!known) {
        const session = { ...about, stateAt: about.at }
        contents.glance(session, one)
        sessions.set(session.id, session)
        isOther = true
        continue
      }
      isOther ||= ['title', 'shownAs', 'project', 'owner', 'model', 'isGone'].some((name) => known[name] !== about[name])
      const isAtSomethingElse = ['state', 'lost', 'at', 'mayWrite'].some((name) => known[name] !== about[name]) || JSON.stringify(known.doing) !== JSON.stringify(about.doing)
      if (known.state !== about.state) known.stateAt = Date.now()
      Object.assign(known, about, { isGone: undefined, isPutAway: undefined })
      contents.glance(known, one)
      if (!isAtSomethingElse) continue
      contents.restated(known)
      changed({ sessionId: known.id })
    }
    for (const session of [...sessions.values()]) {
      if (there.has(session.id) || session.isGone) continue
      const why = away[session.id] === undefined ? missing(session) : 'beyond'
      if (why === 'unknown') continue
      isOther = true
      if (why === 'gone') goes(session)
      else {
        sessions.delete(session.id)
        contents.close(session)
      }
    }
    if (isOther) changed({ list: true })
  }
  /** Not shared any more. Whoever has it on their screen reads that there; then the machine takes it off, with `hide`. */
  function goes(session) {
    session.isGone = true
    contents.withdrawn(session)
    changed({ sessionId: session.id })
  }

  /** The line to the team server is gone, or there again. */
  function cut(now) {
    if (isCut === now) return
    isCut = now
    for (const session of sessions.values()) {
      if (session.isGone) continue
      Object.assign(session, withLost(session))
      contents.restated(session)
      changed({ sessionId: session.id })
    }
  }

  /**
   * With more sessions than one list has, those that nobody went on with for longest are left out: they have no row, and that says
   * nothing of whether they are shared. Of one that somebody has open it is asked by itself, so that nobody reads that it is taken back.
   */
  async function withThoseBeyond(listed) {
    if (listed.length < LIMIT) return take(listed, () => 'gone')
    const [there, asked, more] = [new Set(listed.map(({ id }) => nameFor(id))), new Map(), []]
    for (const session of sessions.values()) {
      if (there.has(session.id) || session.isGone || !contents.isOpen(session)) continue
      await link.call('GET', `/api/sessions/${encodeURIComponent(session.sharedId)}`).then((one) => more.push(one), ({ code }) => asked.set(session.id, ['not_found', 'forbidden'].includes(code) ? 'gone' : 'unknown'))
    }
    take([...listed, ...more], ({ id }) => asked.get(id) ?? 'beyond')
    if ([...asked.values()].includes('unknown')) readSoon(AGAIN)
  }

  async function readList() {
    do {
      isStale = false
      await withThoseBeyond(await link.call('GET', `/api/sessions?shared=1&limit=${LIMIT}`))
    } while (isStale)
  }
  /** One reading after the other, and one more for whatever came meanwhile. */
  function read() {
    isStale = true
    readAt = [readAt[1], performance.now()]
    reading ??= readList().finally(() => { reading = null })
    return reading
  }
  /** As many as share at the same moment are read once. What could not be read is read again: no other change may come that would have it read. */
  function readSoon(wait = Math.max(SOON, readAt[0] + TWICE_IN - performance.now())) {
    const at = performance.now() + wait
    if (isOver || next?.at <= at) return // what comes meanwhile does not put it off
    clearTimeout(next?.timer)
    next = { at, timer: setTimeout(() => {
      next = null
      void read().catch(() => { if (!isOver && !isCut) readSoon(AGAIN) })
    }, wait) }
  }

  return {
    read, readSoon, cut,
    session: (id) => sessions.get(id) ?? null,
    all: () => [...sessions.values()],
    called: (sharedId) => sessions.get(nameFor(sharedId)) ?? null,
    /** A colleague, their projects, the sessions in each: those that somebody went on with last come first. */
    colleagues() {
      const byOwner = Map.groupBy([...sessions.values()].filter(({ isPutAway }) => !isPutAway).sort((one, other) => other.at - one.at || one.id.localeCompare(other.id)), ({ ownerId }) => ownerId)
      return [...byOwner].map(([ownerId, theirs]) => ({
        id: `team-${nameFor(ownerId)}`, name: theirs[0].owner, hiddenAt: colleaguesAway[`team-${nameFor(ownerId)}`],
        projects: [...Map.groupBy(theirs, ({ project }) => project)].map(([name, its]) => ({ name, sessions: its })).sort((one, other) => one.name.localeCompare(other.name))
      })).sort((one, other) => one.name.localeCompare(other.name, 'zh'))
    },
    /** Off the left. One that is shared as before comes back once somebody goes on with it; of one that is not, the line that says so stays, for whoever still asks. */
    hide(id) {
      const session = sessions.get(id)
      if (!session || session.isPutAway) return
      if (session.isGone) session.isPutAway = true
      else {
        sessions.delete(id)
        contents.close(session)
        away = { ...Object.fromEntries(Object.entries(away).slice(-LIMIT)), [id]: session.at }
        keeps()
      }
      changed({ list: true })
    },
    /**
     * On the left again, by what the server calls it: one that this person took off, or that comes after all that one list has.
     * @returns {Promise<import('./machine.mjs').Session | null>} null: no colleague shares it with them
     */
    async bring(sharedId) {
      const id = nameFor(sharedId)
      const there = () => (sessions.get(id)?.isGone ? null : sessions.get(id) ?? null)
      if (away[id] !== undefined) {
        const { [id]: _, ...others } = away
        away = others
        keeps()
      }
      if (!there()) take([await link.call('GET', `/api/sessions/${encodeURIComponent(sharedId)}`)], () => 'unknown')
      return there()
    },
    /** @param {number | null} at since when a colleague is hidden; null: shown again */
    hideColleague(id, at) {
      const { [id]: _, ...others } = colleaguesAway
      colleaguesAway = at === null ? others : { ...others, [id]: at }
      keeps()
      changed({ list: true })
    },
    stop() {
      isOver = true
      clearTimeout(next?.timer)
    }
  }
}
