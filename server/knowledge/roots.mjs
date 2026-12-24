/**
 * 可以根治的: what need not happen any more once something is changed in the code, a script or a setting. The agent that goes
 * through the sessions says what and how; somebody has a session of theirs change it, or somebody else by a defect. Once it
 * is changed the agent looks whether it comes up again: not for a week, and it is put away, and somebody is asked whether its
 * entry can go as well; again, and it is back with whoever changed it.
 */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import * as skillsBlock from '../skills/index.mjs'

const DAY = 86_400_000
/** For how long it must not come up again. */
const WATCHED_FOR = 7 * DAY
/** An agent proposes one skill in a night at most: nobody reads more of them. */
const SKILLS_AT_ONCE = 1

/** By this a defect and a session are known that were made for it, everywhere. */
export const aboutOf = (id) => `pit ${id}`
const ABOUT = /^pit (\d+)$/
/** For what somebody wants to be rid of, and no agent has said yet how. */
const FIND_OUT = '先找出改哪里（代码、脚本或者设置），就不会再碰到它；能改设置就不加规矩'

/**
 * @param {{ tables: import('./tables.mjs').Tables, store: import('../store.mjs').Store, entries: ReturnType<typeof import('./entries.mjs').createEntries>, sources: ReturnType<typeof import('./sources.mjs').createSources>,
 *   proposals: ReturnType<typeof import('./proposals.mjs').createProposals>,
 *   changed: (about?: string) => void, notify: (userId: string, note: object) => void, log: (line: string) => void }} parts
 */
export function createRoots({ tables, store, entries, sources, proposals, changed, notify, log }) {
  /** The defects that people made, of the part for Feishu's projects; null while that is not there. */
  let defects = null
  // Not named at the top: a server without that part has to start as well.
  import('../feishu/project/made.mjs').then(({ madeDefects }) => {
    defects = madeDefects({ store })
    defects.whenDefect(hearOfDefect)
  }).catch((error) => error.code === 'ERR_MODULE_NOT_FOUND' || log(`没有接上缺陷单：${error.message}`))
  // Until lately the title of the session stood in here that changes it: that can be a private one.
  tables.run(`UPDATE knowledge_roots SET json = json_remove(json, '$.where') WHERE json_type(json, '$.where') IS NOT NULL`)
  // And of one that was made from an entry, a copy of the entry's own words.
  tables.run(`UPDATE knowledge_roots SET json = json_set(json, '$.name', '', '$.how', '', '$.places', json('[]')) WHERE entry_id IS NOT NULL AND json_type(json, '$.runId') = 'null' AND json_extract(json, '$.name') != ''`)

  const asRoot = ({ json, ...row }) => ({ ...row, ...JSON.parse(json) })
  const COLUMNS = 'id, state, entry_id AS entryId, by_id AS byId, at, done_at AS doneAt, json'
  const all = () => tables.all(`SELECT ${COLUMNS} FROM knowledge_roots WHERE state != 'gone' ORDER BY id DESC`).map(asRoot)

  function one(id) {
    const row = tables.get(`SELECT ${COLUMNS} FROM knowledge_roots WHERE id = ?`, Number(id) || 0)
    if (!row || row.state === 'gone') throw new Refusal(404, 'not_found', '这一个已经收起来了')
    return asRoot(row)
  }

  function put({ id, state, entryId, byId, at: _, doneAt, ...about }) {
    tables.run('UPDATE knowledge_roots SET state = ?, entry_id = ?, by_id = ?, done_at = ?, json = ? WHERE id = ?', state, entryId, byId, doneAt, JSON.stringify(about), id)
  }

  /** One that was made from an entry has no words of its own: it is called by what the entry says now, so that nothing of it is left here once that is another thing. */
  function named(root) {
    if (root.name && root.how) return root
    const entry = root.entryId === null ? null : entries.one(root.entryId)
    return { ...root, name: root.name || entry?.when || `第 ${root.entryId} 条说的那件事`, how: root.how || FIND_OUT, places: root.places.length > 0 ? root.places : entry?.places ?? [] }
  }

  /** What the page shows. A defect for it is asked for by `about`. */
  function list() {
    return all().map(named).map(({ byId, ...root }) => ({ ...root, about: aboutOf(root.id), by: byId ? { id: byId, name: store.findUser(byId)?.name ?? '' } : null }))
  }

  const forAgent = () => all().map(named).map(({ id, name, how, state, doneAt }) => ({ id, name, how, state, doneAt }))

  /** @param {{ name: string, how: string, entry: number | null, places: object[] }[]} roots @param {{ root: number, seen: boolean, places: { sessionId: string, seq: number }[] }[]} looked at again */
  function found(runId, roots, looked) {
    for (const { root: id, seen, places } of looked) {
      const root = all().find((known) => known.id === id)
      if (!root || (root.state !== 'done' && root.state !== 'doing')) continue
      if (!seen) {
        if (root.state === 'done' && now() - root.doneAt >= WATCHED_FOR) putAway(runId, root)
        continue
      }
      // What was said before it was changed is no news.
      const again = places.filter(({ sessionId, seq }) => root.state === 'done' && Date.parse(sources.itemAt(sessionId, seq)?.at) > root.doneAt)
      if (again.length === 0) continue
      put({ ...root, state: 'open', doneAt: null, again: (root.again ?? 0) + again.length, places: again })
      if (root.byId) notify(root.byId, { key: `knowledge root ${id}`, kind: 'again', text: `“${named(root).name}”改过了，又踩了 ${again.length} 次`, about: { root: id }, sessionId: again[0].sessionId })
    }
    for (const { name, how, entry, places } of roots) {
      const known = all().find((root) => root.name === name || (entry !== null && root.entryId === entry))
      if (known?.state === 'open') put({ ...known, how, places })
      else if (!known) tables.run('INSERT INTO knowledge_roots (state, entry_id, at, json) VALUES (?, ?, ?, ?)', 'open', entry, now(), JSON.stringify({ runId, name, how, places, again: 0 }))
    }
  }

  /** None of it for a week: it is put away. What was handed to sessions about it is most likely not needed any more, which is for a person to say. */
  function putAway(runId, root) {
    put({ ...root, state: 'gone' })
    if (root.entryId === null || entries.one(root.entryId).state !== 'on') return
    proposals.add(runId, [{ what: 'out', entries: [root.entryId], why: `根治了：${named(root).name}。一周没有再出现，不用再提醒了`, places: [], isCured: true, revs: { [root.entryId]: entries.revs().get(root.entryId) } }])
  }

  /** Somebody wants to have an entry's trouble out of the world, of which no agent has said how. @returns {number} its id */
  function make(entryId) {
    const entry = entries.one(entryId)
    const known = all().find((root) => root.entryId === entry.id)
    if (known) return known.id
    return Number(tables.run('INSERT INTO knowledge_roots (state, entry_id, at, json) VALUES (?, ?, ?, ?)', 'open', entry.id, now(), JSON.stringify({ runId: null, name: '', how: '', places: [], again: 0 })).lastInsertRowid)
  }

  /** What one has taken on is theirs until they, or an administrator, put it down again: nobody else begins with it or says what became of it. */
  function requireFree({ byId, state }, user) {
    if (byId === null || byId === user.id) return
    const name = store.findUser(byId)?.name ?? '别人'
    throw new Refusal(409, 'taken', state === 'done' ? `${name} 已经改好了，正在看还会不会再出现` : `${name} 在改，要他自己说改好了。他不改了，请他或者管理员先放下`)
  }

  /** It went into a session of this person's. Which one is theirs to know: it can be a private one. */
  function began(user, id) {
    const root = one(id)
    requireFree(root, user)
    put({ ...root, state: 'doing', byId: user.id, doneAt: null, doneBy: null })
    changed()
  }

  /** The change is in: by the word of whoever made it, of their agent, or because the defect is closed. From then on it is watched; saying it again does not begin that anew. */
  function done(user, id) {
    const root = one(id)
    requireFree(root, user)
    if (root.state === 'done') return
    put({ ...root, state: 'done', byId: user.id, doneAt: now(), doneBy: user.id })
    changed()
  }

  /** Nobody is at it after all. */
  function stop(user, id) {
    const root = one(id)
    if (root.byId !== user.id && !user.isAdmin) throw new Refusal(403, 'forbidden', '只有在改的人和管理员能放下')
    put({ ...root, state: 'open', byId: null, doneAt: null, doneBy: null })
    changed()
  }

  function hearOfDefect({ about, stage, by, number }) {
    const id = Number(ABOUT.exec(about)?.[1])
    const root = id && all().find((known) => known.id === id)
    if (!root) return
    // Whoever closes a defect has looked at the change: that counts, whoever is at it.
    if (stage === 'closed' && root.state !== 'done') put({ ...root, state: 'done', byId: root.byId ?? by.id, doneAt: now(), doneBy: by.id })
    else if (stage !== 'closed' && root.state === 'done') put({ ...root, state: 'doing', doneAt: null, doneBy: null }) // sent back: it is being changed still
    else return
    log(`根治 ${id} 的缺陷单 ${number} ${stage === 'closed' ? '关掉了' : '退回了'}`)
    changed()
  }

  // ----- skills -----

  /** What several people have done in the same steps again and again. It waits with the skills until somebody shares it in their own name. */
  function proposeSkills(runId, skills) {
    for (const { name, about, steps, why, places } of skills.slice(0, SKILLS_AT_ONCE)) {
      try {
        propose({ name, about, steps, why, from: { sessions: [...new Set(places.map(({ sessionId }) => sessionId))] } })
      } catch (error) {
        log(`第 ${runId} 次整理提的技能没有提成：${error.message}`)
      }
    }
  }

  /** @returns {string} its id among those that are proposed */
  function proposeSkill(user, entryId, { name, steps }) {
    const entry = entries.one(entryId)
    const id = propose({
      name, about: entry.when, steps, why: `${user.name} 从团队知识 #${entryId} 做的`,
      from: { knowledge: String(entryId), sessions: entry.places.flatMap(({ sessionId }) => (sessionId ? [sessionId] : [])) }
    })
    if (id === null) throw new Refusal(409, 'dropped', '同样的技能提过一次，管理员退回了。改几个字再提')
    return id
  }

  function propose({ name, about, steps, why, from }) {
    const proposed = skillsBlock.proposedIn(store)
    if (!proposed) throw new Refusal(409, 'no_skills', '团队服务器上关掉了“技能”这一块，请管理员打开以后再做')
    const line = about.replace(/\s+/g, ' ').trim()
    try {
      return proposed.propose({ name, files: [{ path: 'SKILL.md', text: `---\nname: ${name}\ndescription: ${JSON.stringify(line)}\n---\n\n# ${line}\n\n${String(steps).trim()}\n` }], from, why })
    } catch (error) {
      throw new Refusal(422, 'no_skill', error.message)
    }
  }

  return { list, forAgent, found, make, began, done, stop, proposeSkills, proposeSkill }
}
