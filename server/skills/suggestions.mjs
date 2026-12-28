/**
 * What waits for an administrator. Only they put anything into the team, or bring out a new version of it. Everybody else
 * suggests it with a word why; so do the agent that reads sessions at night, and whoever writes what the team provides
 * itself. An administrator sees what is different and publishes it, or gives it back and says why; and whoever suggested
 * it reads that in their list, beside what they have on their computer.
 *
 * What the agent made of sessions stands as long as all of them do, as everything that it finds: once the whole team may
 * not open one any more, it was deleted, or its owner has taken it out, nobody sees it or publishes it, and it goes.
 */
import { packed } from '../../host/skills/package.mjs'
import { lineOf } from '../../host/mcp/card.mjs'
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { SKILL_ROOM, wordsFrom } from './rules.mjs'

const DAY = 86_400_000
/** What an agent found and nobody has looked at for so long is no longer shown. */
const WAITS_FOR = 30 * DAY

/**
 * @typedef {{ id: string, kind: 'skill' | 'mcp', name: string, key: string | null, from: { sessions: string[], knowledge: string | null } | undefined, state: 'published' | 'returned',
 *   by: { id: string, name: string }, why: string, skillId?: string, version?: number }} Settled what became of one. `by`: which administrator; `why`: what they said when they gave it back
 */

/**
 * @param {{ skills: import('./store.mjs').SkillStore, store: import('../store.mjs').Store, changed: () => void,
 *   publish: (content: import('./store.mjs').Content, whose: Parameters<import('./store.mjs').SkillStore['publish']>[1], suggested?: { id: string, against: number }) => { id: string, version: number },
 *   areOpen: ReturnType<typeof import('../knowledge/sources.mjs').createSources>['areOpen'] }} server
 *   `changed`: tells everybody that the list is another one; `areOpen`: whether what agents made of these sessions may be seen now
 */
export function createSuggestions({ skills, store, changed, publish, areOpen }) {
  /** @type {((settled: Settled) => void)[]} */
  const listeners = []
  return { suggest, put, takeBack, drop, forget, waiting, ofPerson, describe, accept, giveBack, whenSettled: (listener) => void listeners.push(listener) }

  // ----- from whoever suggests -----

  /** By a person, who may say why. Their own of the same name that still waits goes: there is one to be looked at. */
  function suggest(user, content, said) {
    const why = wordsFrom(said)
    const there = skills.sameAs(content.kind, content.fingerprint)
    if (there) throw new Refusal(409, 'already_there', `团队里已经有一样的：${there.name}`)
    const own = skills.suggestionsBy(user.id)
    for (const { id } of own.filter(({ kind, name }) => kind === content.kind && name === content.name)) gone(id)
    if (own.filter(({ state }) => state === 'open').length >= SKILL_ROOM.waiting) throw new Refusal(413, 'too_many', `你有 ${SKILL_ROOM.waiting} 个还在等管理员看，等他们看完再提`)
    const id = put(content, { byId: user.id, why })
    return { suggestion: id }
  }

  /** @param {import('./store.mjs').Content} content @param {Parameters<import('./store.mjs').SkillStore['addSuggestion']>[1]} whose @returns {string} */
  function put(content, whose) {
    const id = skills.addSuggestion(content, whose)
    changed()
    return id
  }

  function gone(id) {
    skills.settleSuggestion(id, 'gone', null)
  }

  /** Whoever suggested it does not want it any more, or has read why it came back. */
  function takeBack(user, id) {
    const one = skills.suggestion(id)
    if (one?.byId !== user.id) throw new Refusal(404, 'not_found', '没有找到这个提议')
    if (one.state === 'open' || one.state === 'returned') gone(id)
    changed()
  }

  /** What it is from is gone, or there is a newer one. Nobody decided anything. */
  function drop(id) {
    if (skills.suggestion(id)?.state !== 'open') return
    gone(id)
    changed()
  }

  function isStanding({ from }) {
    return areOpen((from?.sessions ?? []).map((id) => ({ id })))
  }

  /** Somebody has stopped sharing a session, or deleted it: what was made of it goes, and nothing of it stays written down here. What was published is the team's. */
  function forget() {
    const fallen = skills.madeOfSessions().filter((one) => !isStanding(one))
    if (fallen.length === 0) return
    skills.removeSuggestions(fallen.map(({ id }) => id))
    changed()
  }

  // ----- as it is read -----

  function isStill(one) {
    return isStanding(one) && (one.byId !== null || one.key !== null || one.at > now() - WAITS_FOR)
  }

  /** @returns all that an administrator has to look at */
  function waiting(user) {
    return user.isAdmin ? skills.openSuggestions().filter(isStill).map((one) => brief(user, one)) : []
  }

  /** What this person suggested: what waits still, and what came back. */
  function ofPerson(user) {
    return skills.suggestionsBy(user.id).map((one) => brief(user, one))
  }

  /** Without its files. Of the sessions that one was found in, only those that this person may open. */
  function brief(user, { id, kind, name, title = name, byId, by, at, why, note, about, fingerprint, state, decider, said, card, scripts = [], runsAtOnce = false, asksNothingFor = '', source = '', examples = 0, from }) {
    const sessions = from?.sessions ?? []
    return {
      id, kind, name, title, by: byId && { id: byId, name: by }, at, why, note, about, fingerprint, state, decider, said, against: skills.named(kind, name)?.version ?? 0,
      ...(kind === 'mcp' ? { card, line: lineOf(card) } : { scripts, runsAtOnce, asksNothingFor, source, examples }), knowledge: from?.knowledge ?? null, others: sessions.length,
      from: sessions.flatMap((sessionId) => {
        const session = store.getSession(sessionId)
        return session && store.roleOf(user.id, session) ? [{ id: sessionId, title: session.title, owner: session.owner, sourceId: session.sourceId }] : []
      })
    }
  }

  function open(id) {
    const one = skills.suggestion(id)
    if (one?.state !== 'open') throw new Refusal(404, 'not_found', '已经处理过了：别的管理员发布了，或者退回了')
    if (!isStanding(one)) throw new Refusal(404, 'not_found', '它出自的会话已经删掉，或者不再共享，这个技能也不能看、不能发布了')
    return one
  }

  /** With all that is in it, and what the team has of that name now, to be laid beside it. */
  function describe(user, id) {
    const one = open(id)
    if (!user.isAdmin && one.byId !== user.id) throw new Refusal(404, 'not_found', '没有找到这个提议')
    const before = skills.named(one.kind, one.name)
    return {
      ...brief(user, one), files: packed(skills.suggestedFilesOf(id)),
      before: before ? { version: before.version, owner: before.owner, ...(before.card ? { line: lineOf(before.card), card: before.card } : { files: packed(skills.filesOf(before.id, before.version)) }) } : null
    }
  }

  // ----- from an administrator -----

  /**
   * Just as it came. @param {{ fingerprint?: string, against?: number }} seen what they saw, and beside which version
   */
  function accept(user, id, { fingerprint, against }) {
    const one = open(id)
    const { kind, name, about, key, byId, title } = one
    if (fingerprint !== one.fingerprint || against !== (skills.named(kind, name)?.version ?? 0)) throw new Refusal(409, 'another_now', '你看的时候和现在不一样了，再看一眼')
    const { fingerprint: _, bytes, scripts, runsAtOnce, asksNothingFor, isWords, license, needs, source, card, files: listed } = one
    const more = kind === 'mcp' ? { card } : { scripts, runsAtOnce, asksNothingFor, isWords, license, needs, source, files: listed }
    const content = { kind, name, about, note: one.note || (against > 0 && byId ? one.why : ''), fingerprint: one.fingerprint, bytes, more: { ...more, ...(title && title !== name && { title }) }, files: skills.suggestedFilesOf(id) }
    const published = publish(content, { byId, publisherId: user.id, key }, { id, against })
    settled(one, { state: 'published', by: { id: user.id, name: user.name }, why: '', skillId: published.id, version: published.version })
    changed()
    return published
  }

  /** `said`: why, where they have written it. */
  function giveBack(user, id, said) {
    const one = open(id)
    const why = wordsFrom(said)
    skills.settleSuggestion(id, 'returned', user.id, why)
    settled(one, { state: 'returned', by: { id: user.id, name: user.name }, why })
    changed()
  }

  function settled({ id, kind, name, key, from }, how) {
    for (const listener of listeners) listener({ id, kind, name, key, from, ...how })
  }
}
