/**
 * What waits for an administrator. Only they put anything into the team, or bring out a new version of it. Everybody else
 * suggests it with a word why; so do the agent that reads sessions at night, and whoever writes what the team provides
 * itself. An administrator sees what is different and publishes it, or gives it back and says why; and whoever suggested
 * it hears of that, also when their Orca was closed.
 */
import { packed } from '../../host/skills/package.mjs'
import { lineOf } from '../../host/mcp/card.mjs'
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { asWritten, sharedFrom, SKILL_ROOM, wordIn, wordsFrom } from './rules.mjs'

const DAY = 86_400_000
/** What an agent found and nobody has looked at for so long is no longer shown. */
const WAITS_FOR = 30 * DAY
const askKey = (id) => `skills suggestion ${id}`
const answerKey = ({ kind, name }) => `skills answer ${kind} ${name}`

/**
 * @typedef {{ id: string, kind: 'skill' | 'mcp', name: string, key: string | null, from: { sessions: string[], knowledge: string | null } | undefined, state: 'published' | 'returned',
 *   by: { id: string, name: string }, why: string, skillId?: string, version?: number }} Settled what became of one. `by`: which administrator; `why`: what they said when they gave it back
 */

/**
 * @param {{ skills: import('./store.mjs').SkillStore, store: import('../store.mjs').Store, inbox: ReturnType<typeof import('../inbox.mjs').createInbox>, changed: () => void,
 *   publish: (content: import('./store.mjs').Content, whose: Parameters<import('./store.mjs').SkillStore['publish']>[1], suggested?: { id: string, against: number }) => { id: string, version: number } }} server
 *   `changed`: tells everybody that the list is another one
 */
export function createSuggestions({ skills, store, inbox, changed, publish }) {
  /** @type {((settled: Settled) => void)[]} */
  const listeners = []
  const admins = () => store.listMembers().filter(({ isAdmin }) => isAdmin).map(({ id }) => id)
  return { suggest, put, takeBack, drop, waiting, ofPerson, describe, accept, giveBack, whenSettled: (listener) => void listeners.push(listener) }

  // ----- from whoever suggests -----

  /** By a person, who says why. Their own of the same name that still waits goes: there is one to be looked at. */
  function suggest(user, content, said) {
    const why = wordsFrom(said)
    if (!why) throw new Refusal(400, 'no_reason', '写一句为什么要放进团队，管理员看了才知道')
    const there = skills.sameAs(content.kind, content.fingerprint)
    if (there) throw new Refusal(409, 'already_there', `团队里已经有一样的：${there.name}`)
    const own = skills.suggestionsBy(user.id)
    for (const { id } of own.filter(({ kind, name }) => kind === content.kind && name === content.name)) gone(id)
    inbox.done(answerKey(content), user.id)
    if (own.filter(({ state }) => state === 'open').length >= SKILL_ROOM.waiting) throw new Refusal(413, 'too_many', `你有 ${SKILL_ROOM.waiting} 个还在等管理员看，等他们看完再提`)
    const id = put(content, { byId: user.id, why })
    return { suggestion: id }
  }

  /** @param {import('./store.mjs').Content} content @param {Parameters<import('./store.mjs').SkillStore['addSuggestion']>[1] & { title?: string }} whose @returns {string} */
  function put(content, { title = '', ...whose }) {
    const id = skills.addSuggestion(content, { ...whose, more: { ...whose.more, ...(title && { title }) } })
    const isUpdate = Boolean(skills.named(content.kind, content.name))
    inbox.put(admins(), {
      key: askKey(id), block: 'skills', kind: 'suggested', by: whose.byId, about: { suggestion: id }, quote: whose.why,
      text: whose.byId ? `提了${wordIn(content.kind)} ${content.name}${isUpdate ? ' 的新版' : ''}，等你看` : `“${title || content.name}”${isUpdate ? '有新的一版' : '是整理时提的技能'}，等你看`
    })
    changed()
    return id
  }

  function gone(id) {
    skills.settleSuggestion(id, 'gone', null)
    inbox.done(askKey(id))
  }

  /** Whoever suggested it does not want it any more, or has read why it came back. */
  function takeBack(user, id) {
    const one = skills.suggestion(id)
    if (one?.byId !== user.id) throw new Refusal(404, 'not_found', '没有找到这个提议')
    if (one.state === 'returned') inbox.done(answerKey(one), user.id)
    if (one.state === 'open' || one.state === 'returned') gone(id)
    changed()
  }

  /** What it is from is gone, or there is a newer one. Nobody decided anything. */
  function drop(id) {
    if (skills.suggestion(id)?.state !== 'open') return
    gone(id)
    changed()
  }

  // ----- as it is read -----

  function isStill({ byId, key, at }) {
    return byId !== null || key !== null || at > now() - WAITS_FOR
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
  function brief(user, { id, kind, name, title = name, key, byId, by, at, why, note, about, fingerprint, state, decider, said, card, scripts = [], runsAtOnce = false, asksNothingFor = '', source = '', examples = 0, from }) {
    const sessions = from?.sessions ?? []
    return {
      id, kind, name, title, isTeams: key !== null, by: byId && { id: byId, name: by }, at, why, note, about, fingerprint, state, decider, said, against: skills.named(kind, name)?.version ?? 0,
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
   * @param {{ fingerprint?: string, against?: number, files?: { path: string, text: string }[], note?: string, needed?: boolean }} seen `fingerprint` and `against`: what
   *   they saw, and beside which version; `files`: its words as they have changed them; `needed`: whether everybody is to have it from now on
   */
  async function accept(user, id, { fingerprint, against, files, note, needed }) {
    const one = open(id)
    const { kind, name, about, key, byId, title } = one
    if (fingerprint !== one.fingerprint || against !== (skills.named(kind, name)?.version ?? 0)) throw new Refusal(409, 'another_now', '你看的时候和现在不一样了，再看一眼')
    const written = files && asWritten(files)
    const { fingerprint: _, bytes, scripts, runsAtOnce, asksNothingFor, isWords, license, needs, source, card, files: listed } = one
    const more = kind === 'mcp' ? { card } : { scripts, runsAtOnce, asksNothingFor, isWords, license, needs, source, files: listed }
    const content = written ? await sharedFrom({ kind, name, files: packed(written), note: one.note, source })
      : { kind, name, about, note: one.note, fingerprint: one.fingerprint, bytes, more, files: skills.suggestedFilesOf(id) }
    // To look through it took a while, and others go on meanwhile: it is asked once more, in the same moment in which it is published.
    if (!admins().includes(user.id)) throw new Refusal(403, 'forbidden', '只有管理员能做这件事')
    const published = publish({ ...content, note: wordsFrom(note) || content.note || (against > 0 && byId ? one.why : ''), more: { ...content.more, ...(title && title !== name && { title }) } }, { byId, publisherId: user.id, key, ...(typeof needed === 'boolean' && { needed }) }, { id, against })
    settled(one, { state: 'published', by: { id: user.id, name: user.name }, why: '', skillId: published.id, version: published.version })
    if (byId) inbox.put(byId, { key: answerKey(one), block: 'skills', kind: 'published', by: user.id, text: `发布了你提的${wordIn(kind)} ${name}`, quote: skills.get(published.id).needed ? '人人都要有' : against > 0 ? `现在是第 ${published.version} 版，装着的人看得到` : '', about: { skill: published.id }, isNews: true })
    changed()
    return published
  }

  function giveBack(user, id, said) {
    const one = open(id)
    const why = wordsFrom(said)
    if (!why) throw new Refusal(400, 'no_reason', '写一句为什么退回，提的人才知道怎么改')
    skills.settleSuggestion(id, 'returned', user.id, why)
    settled(one, { state: 'returned', by: { id: user.id, name: user.name }, why })
    if (one.byId) inbox.put(one.byId, { key: answerKey(one), block: 'skills', kind: 'returned', by: user.id, text: `退回了你提的${wordIn(one.kind)} ${one.name}`, quote: why, about: { suggestion: id } })
    changed()
  }

  function settled({ id, kind, name, key, from }, how) {
    inbox.done(askKey(id))
    for (const listener of listeners) listener({ id, kind, name, key, from, ...how })
  }
}
