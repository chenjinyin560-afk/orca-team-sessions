/**
 * What people do with the entries. An administrator's word holds; anybody else's is a proposal. The panel does not show them the
 * button, and here is what counts.
 */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { fieldsFrom } from './entries.mjs'

/** What somebody changes of an entry, by the names that they know it by. */
const FIELDS = { when: '什么时候', do: '照这个做', good: '怎样算成了', repository: '给谁用', kind: '是哪一种' }

export function requireAdmin(user) {
  if (!user.isAdmin) throw new Refusal(403, 'forbidden', '只有管理员能定。你可以提给管理员')
}

/**
 * @param {{ store: import('../store.mjs').Store, log: (line: string) => void, changed: (about?: string) => void, visible: (sessionId: unknown) => string | null, entries: ReturnType<typeof import('./entries.mjs').createEntries>,
 *   proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, standards: ReturnType<typeof import('./standards.mjs').createStandards>, skill: ReturnType<typeof import('./skill.mjs').createSkill>, use: ReturnType<typeof import('./use.mjs').createUse>, trials: ReturnType<typeof import('./trials.mjs').createTrials>, blackOut: ReturnType<typeof import('./black-out.mjs').createBlackOut> }} parts
 *   `visible`: a session as far as the whole team may see it
 */
export function createByPeople({ log, changed, visible, entries, proposals, standards, skill, use, trials, blackOut: takeOutOfAll }) {
  /** The entries are other ones now: everybody hears of it. @template T @param {T} result @returns {T} */
  function done(result) {
    changed()
    return result
  }
  /** For what the entries stay the same with. */
  const told = (result, about) => {
    changed(about)
    return result
  }

  function put(user, entry, words, change) {
    entries.change(user, { words }, () => entries.put({ ...entry, ...change }))
    return done({ undo: entries.undoable(user, entries.takingBack([entry])) })
  }
  const fieldsOf = (given) => fieldsFrom(given, { byAgent: false, kinds: standards.kinds() })
  /** It waits for an administrator. */
  function propose(user, change) {
    proposals.propose(user, change)
    return told({ undo: null, isProposed: true }, 'own')
  }

  function write(user, body) {
    const fields = fieldsOf(body)
    if (!user.isAdmin) return propose(user, { what: 'new', entries: [], ...fields })
    const id = entries.change(user, { words: '自己记了一条' }, () => entries.add({ state: 'on', origin: 'hand', ...fields, sure: null, why: '', places: [], by: user.id, at: now(), wrong: null, cured: null }))
    return done({ entry: id, undo: entries.undoable(user, () => entries.put({ ...entries.one(id), state: 'no' })) })
  }

  /**
   * What this person has written, put into the entry as it is now: what they left as it was stays as somebody else has made it
   * since. Only where both have changed the same, one of them has to give way, and that is for this person to choose.
   * @param {object} entry @param {unknown} rev which writing of it they had before them @param {any} body
   */
  function joined(entry, rev, body) {
    if (rev === undefined) return { ...entry, ...body }
    const then = entries.asOf(entry.id, rev)
    if (!then || then.state !== entry.state) {
      entries.requireAsSeen([entry.id], { [entry.id]: rev })
      return { ...entry, ...body }
    }
    const mine = Object.keys(FIELDS).filter((name) => typeof body[name] === 'string' && body[name].trim() !== then[name])
    const both = mine.filter((name) => entry[name] !== then[name] && entry[name] !== body[name].trim())
    if (both.length > 0) throw new Refusal(409, 'changed', `你写的这会儿，别人也改了${both.map((name) => `“${FIELDS[name]}”`).join('、')}。看看他写的，挑一个`)
    return { ...entry, ...Object.fromEntries(mine.map((name) => [name, body[name]])) }
  }

  /** @param {any} body the fields, and `rev`: which writing of it this person had before them */
  function edit(user, id, { rev, why = '', ...body }) {
    const entry = entries.one(id)
    const { when, do: act, good, repository, kind, signs } = fieldsOf({ ...joined(entry, rev, body), signs: [] })
    const fields = { when, do: act, good, repository, kind, signs: [...new Set([...entry.signs.filter((sign) => when === entry.when || when.includes(sign)), ...signs])], said: entry.said }
    if (!user.isAdmin) return propose(user, { what: 'change', entries: [entry.id], ...fields, why: String(why).slice(0, 300) })
    trials.forget(entry.id)
    return put(user, entry, `改了 #${entry.id}`, { state: 'on', ...fields, by: user.id, at: now(), wrong: null, cured: null })
  }

  /** Anybody says it, and the administrators see it; an administrator's word takes it out at once, as better none than one that leads astray. */
  function sayWrong(user, id, { why, sessionId = null }) {
    const entry = entries.one(id)
    const words = String(why ?? '').trim().slice(0, 300)
    if (words) use.forgetEmpty(entry.id, user.id) // they said it a moment ago, and now also what
    const before = use.doubtOf(entry.id, entry.at)
    use.vote({ entryId: entry.id, userId: user.id, sessionId: visible(sessionId), how: 'wrong', why: words })
    if (entry.state === 'weak' && user.isAdmin && words) return put(user, entry, `说了 #${entry.id} 哪里不对`, { wrong: { by: user.id, why: words, at: now() } })
    if (entry.state !== 'on' || !user.isAdmin) return told({ undo: null }, '')
    return put(user, entry, `说 #${entry.id} 不对，先停用`, { state: 'weak', wrong: { by: user.id, why: words || before?.why || '', at: now() } })
  }

  function sayUseful(user, id, sessionId) {
    use.vote({ entryId: entries.one(id).id, userId: user.id, sessionId: visible(sessionId), how: 'useful' })
    return told({ undo: null }, 'use')
  }

  /** An administrator has looked, and it is right. */
  function holds(user, id) {
    requireAdmin(user)
    const entry = entries.one(id)
    trials.forget(entry.id)
    return put(user, entry, `看过了，#${entry.id} 还对`, { state: 'on', wrong: null, heldAt: now() })
  }

  function withdraw(user, id, why) {
    const entry = entries.one(id)
    if (!user.isAdmin) return propose(user, { what: 'out', entries: [entry.id], why: String(why ?? '').slice(0, 300) })
    return put(user, entry, `撤下了 #${entry.id}`, { state: 'no' })
  }

  /** All is again as it was in that version: the entries, and how the skill reads that leads to them. */
  function goBack(user, version) {
    requireAdmin(user)
    let words = () => {}
    const back = entries.takingBack(entries.goBack(user, version, () => { words = skill.goBack(version) }))
    return done({ undo: entries.undoable(user, () => {
      back()
      words()
    }) })
  }

  function blackOut(user, id, rev) {
    requireAdmin(user)
    takeOutOfAll(user, id, rev)
    log(`知识 #${id} 的一次旧修改被 ${user.name} 涂掉了`)
    return told({ undo: null })
  }

  /** One's own is passed on by oneself; what waits for everybody is an administrator's to take. */
  function take(user, id, { fields, seen }) {
    if (proposals.list(user).some((one) => one.id === id && one.state === 'own')) return done({ isProposed: !user.isAdmin, ...proposals.passOn(user, id, fields) })
    requireAdmin(user)
    return done(proposals.take(user, id, fields, seen))
  }

  function leave(user, id, why) {
    if (!proposals.list(user).some((one) => one.id === id && one.state === 'own')) requireAdmin(user)
    return told(proposals.leave(user, id, why))
  }

  return { done, told, write, edit, sayWrong, sayUseful, holds, withdraw, goBack, blackOut, take, leave }
}
