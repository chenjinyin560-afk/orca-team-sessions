/**
 * Looks at what an agent brought, before anybody gets to see it: whether every field is there, whether each place exists and
 * says word for word what is quoted from it, and whether nothing in it is something that no agent of the team should be told
 * to do. Whether it is true, or worth keeping, is not looked at: that is for people.
 *
 * Whatever does not hold is left out by itself, with the reason, and does not take the rest along.
 */
import { MOST_CHANGES, MOST_EACH, PLACE, problemsOfChange, problemsOfSkill, wellFormed } from './result-form.mjs'
import { onOneLine, shown, wordsOf } from './session-text.mjs'
import { shortened } from '../../host/knowledge/text.mjs'
import { fieldsFrom } from './entries.mjs'
import { whyNotSafe } from './safe.mjs'

/** So few letters stand anywhere. */
const LEAST_QUOTE = 4

/**
 * @param {any} result
 * @param {{ run: object, entries: ReturnType<typeof import('./entries.mjs').createEntries>, sources: ReturnType<typeof import('./sources.mjs').createSources>, kinds: string[] }} known
 */
export function checked(result, { run, entries, sources, kinds }) {
  const named = new Map(run.sessions.map((session) => [session.name, session]))
  const present = new Map(entries.all().map((entry) => [entry.id, entry]))
  const repositories = new Set(['', ...run.sessions.map(({ repository }) => repository), ...[...present.values()].map(({ repository }) => repository)])

  /** @returns {{ sessionId: string, seq: number, quote: string, ownerId: string } | null} null where nothing of the kind was said there, or where it may not be looked at any more */
  function placeOf({ at, quote }) {
    const [, name, seq] = PLACE.exec(at)
    const session = named.get(name)
    const item = session && sources.mayRead(session.id) ? sources.itemAt(session.id, Number(seq)) : null
    const words = onOneLine(quote)
    return item && words.length >= LEAST_QUOTE && wordsOf(item).includes(words) ? { sessionId: session.id, seq: Number(seq), quote: shortened(words, 160), ownerId: session.ownerId } : null
  }

  const isGone = ({ at }) => {
    const session = named.get(PLACE.exec(at)?.[1])
    return session !== undefined && !sources.mayRead(session.id)
  }

  /** What names no repository that anybody knows is for the one of the session that it is from, and not for all. */
  const repositoryOf = ({ sessionId }) => run.sessions.find(({ id }) => id === sessionId).repository
  const placesOf = (places) => (places ?? []).map(placeOf).filter(Boolean)

  /** @returns {{ change: object } | { why: string }} */
  function changeOf(one, nth) {
    const [problem] = problemsOfChange(one, nth, kinds)
    if (problem) return { why: problem }
    const ids = one.what === 'new' ? [] : one.what === 'merge' ? [...new Set(one.entries)] : [one.entry]
    if (!ids.every((id) => present.has(id)) || (one.what === 'merge' && ids.length < 2)) return { why: '说的是现在没有的条目' }
    const places = placesOf(one.places)
    if (places.length === 0 && (one.places ?? []).some(isGone)) return { why: '它出自的会话中途删掉了，或者不再共享' }
    if (places.length === 0 && one.what !== 'out') return { why: '原话在会话里对不上' }
    if (whyNotSafe([one.why], { byAgent: true })) return { why: whyNotSafe([one.why], { byAgent: true }) }
    // The entries as the agent had them before it: whoever takes this sees when somebody has changed one since.
    const revs = Object.fromEntries(ids.map((id) => [id, run.revs?.[id]]))
    if (one.what === 'out') return { change: { what: 'out', entries: ids, revs, why: one.why, places } }
    try {
      const fields = fieldsFrom(one, { byAgent: true, kinds })
      return { change: { what: one.what, entries: ids, revs, ...fields, repository: repositories.has(fields.repository) ? fields.repository : nearest(fields.repository, repositories) ?? repositoryOf(places[0]), sure: one.sure, why: one.why, places } }
    } catch (error) {
      return { why: error.message }
    }
  }

  const [changes, dropped, perPerson, touched] = [[], [], new Map(), new Set()]
  /** Where each of what the agent wrote is in what is kept of it. */
  const keptAs = new Map()
  const all = Array.isArray(result?.changes) ? result.changes : []
  for (const [nth, one] of all.entries()) {
    const { change, why } = changeOf(one, nth)
    const owner = change?.places[0]?.ownerId
    const reason = why ?? (changes.length === MOST_CHANGES ? `一次最多 ${MOST_CHANGES} 处` : null)
      ?? (owner && (perPerson.get(owner) ?? 0) === MOST_EACH ? `同一个人的会话一次最多提 ${MOST_EACH} 处` : null) ?? (change.entries.some((id) => touched.has(id)) ? '同一条提了两次' : null)
    if (reason) dropped.push({ words: namedSafely(one?.when ?? one?.why ?? '看不出是什么'), why: reason })
    else {
      keptAs.set(nth, changes.push(change) - 1)
      if (owner) perPerson.set(owner, (perPerson.get(owner) ?? 0) + 1)
      for (const id of change.entries) touched.add(id)
    }
  }

  /** Its words about the skill, as far as they are fit for all agents of the team to read; without lines about what is not there. */
  function skillOf(skill) {
    if (!skill || problemsOfSkill(skill).length > 0) return null
    const { description, when, topics, note, why } = skill
    if (whyNotSafe([description, ...when, note, why, ...topics.flatMap(({ name, lines }) => [name, ...lines.map(({ line }) => line)])], { byAgent: true })) return null
    const lines = (all) => all.flatMap(({ entry, change, line }) => (present.has(entry) ? [{ entry, line }] : keptAs.has(change) ? [{ change: keptAs.get(change), line }] : []))
    return { description: description.replace(/\s+/g, ' ').trim(), when, note, why, topics: topics.map(({ name, repository, lines: all }) => ({ name, repository, lines: lines(all) })) }
  }

  return {
    changes, dropped, skill: skillOf(result?.skill),
    used: wellFormed(result, 'checked').filter(({ entry }) => present.has(entry)).map(({ entry, how, places }) => ({ entry, how, sessionId: placesOf(places)[0]?.sessionId ?? null })).filter(({ how, sessionId }) => how === 'unused' || sessionId),
    roots: wellFormed(result, 'roots').flatMap(({ name, how, entry, places }) => {
      const found = placesOf(places)
      return found.length > 0 && !whyNotSafe([name, how], { byAgent: true }) ? [{ name, how, entry: present.has(entry) ? entry : null, places: found }] : []
    }),
    rootsSeen: wellFormed(result, 'rootsSeen').map(({ root, seen, places }) => ({ root, seen, places: placesOf(places) })).filter(({ seen, places }) => !seen || places.length > 0),
    skills: wellFormed(result, 'skills').flatMap(({ name, about, steps, why, places }) => {
      const found = placesOf(places)
      return found.length > 0 && !whyNotSafe([about, steps, why], { byAgent: true }) ? [{ name, about, steps, why, places: found }] : []
    }),
    standard: wellFormed(result, 'standard')
  }
}

/** What was left out is called by its first words, for everybody to read: unless they are why it was left out. */
function namedSafely(words) {
  const text = shown(words)
  return whyNotSafe([text], { byAgent: true }) ? '' : shortened(text, 80)
}

/** Agents write `web` for `git.example.com/shop/web`. */
const nearest = (written, repositories) => [...repositories].find((one) => one !== '' && (one.endsWith(`/${written}`) || written.endsWith(one)))
