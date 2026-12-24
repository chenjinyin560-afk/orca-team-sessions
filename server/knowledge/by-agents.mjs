/**
 * What agents do, by `team know` in the name of their person: they look something up, write down what was found out, and say of an
 * entry whether it was of use. None of it changes what others are given: an agent has read what others wrote, and could have
 * been led astray by it.
 */
import { entriesFor, lookUp } from '../../host/knowledge/look-up.mjs'
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { fieldsFrom } from './entries.mjs'

const MOST_FETCHED = 8

/**
 * @param {{ tables: import('./tables.mjs').Tables, changed: (about?: string) => void, visible: (sessionId: unknown) => string | null, entries: ReturnType<typeof import('./entries.mjs').createEntries>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>,
 *   standards: ReturnType<typeof import('./standards.mjs').createStandards>, skill: ReturnType<typeof import('./skill.mjs').createSkill>, use: ReturnType<typeof import('./use.mjs').createUse>, trials: ReturnType<typeof import('./trials.mjs').createTrials> }} parts
 */
export function createByAgents({ tables, changed, visible, entries, proposals, standards, skill, use, trials }) {
  /** The session that an agent asks from, by the name that it has on its computer; null for one that is not open to the whole team: that is not noted down anywhere. */
  const sessionFor = (user, source) => (typeof source === 'string' ? visible(tables.get('SELECT id FROM sessions WHERE owner_id = ? AND source_id = ?', user.id, source)?.id) : null)

  const asFound = ({ id, kind, when, do: act, good, repository, sure }, doubt) => ({ id, kind, when, do: act, good, repository, note: [sure === 'middle' && '只看到做成过一部分，照着做的时候自己再核对一遍', doubt && `${doubt.name} 说过它不对${doubt.why && `：${doubt.why}`}，用前先核对`].filter(Boolean).join('；') })
  const forAgent = (entry) => asFound(entry, use.doubtOf(entry.id, Math.max(entry.at, entry.heldAt ?? 0)))

  /** Whether what is asked from a session may be told to this server: the whole team can read it there as it is. Of any other, the computer looks in its own copy. */
  const isOpen = (user, session) => ({ isOpen: sessionFor(user, session) !== null })

  /** What a computer has found in its own copy, as it is here now. What was looked for, nobody has told. @param {unknown} ids */
  function fetch(user, ids) {
    const wanted = (Array.isArray(ids) ? ids : []).slice(0, MOST_FETCHED).map(Number)
    const inUse = new Map(entries.inUse().map((entry) => [entry.id, entry]))
    const found = wanted.flatMap((id) => inUse.get(id) ?? [])
    use.noteLookup({ userId: user.id, sessionId: null, what: 'find', entries: found.map(({ id }) => id), version: skill.version() })
    return { found: found.map(forAgent) }
  }

  function find(user, { words, repository, session }) {
    const [rank, version] = [use.rankOf(), skill.version()]
    const all = entriesFor(entries.inUse().map((entry) => ({ ...entry, rank: rank.get(entry.id) ?? 0 })), String(repository ?? ''))
    const found = lookUp(all, String(words ?? ''))
    use.noteLookup({ userId: user.id, sessionId: sessionFor(user, session), what: 'find', words: String(words ?? ''), entries: found.map(({ id }) => id), version })
    return { found: found.map(forAgent) }
  }

  function showOne(user, id, session) {
    const entry = entries.one(id)
    if (entry.state !== 'on') throw new Refusal(404, 'not_found', entry.state === 'weak' ? `第 ${id} 条有人说不对，先停用了` : `没有第 ${id} 条，可能已经撤下了`)
    use.noteLookup({ userId: user.id, sessionId: sessionFor(user, session), what: 'show', entries: [entry.id], version: skill.version() })
    return { found: [forAgent(entry)] }
  }

  /** What an agent wrote down for its person: they look at it first. */
  function note(user, body) {
    const fields = fieldsFrom(body, { byAgent: true, kinds: standards.kinds() })
    proposals.addOwn(user, fields, sessionFor(user, body.session))
    changed('own')
    return { said: `写好了，还没有给别人用。请他在 Orca 右边“团队会话”的“待办”里看一眼，点“${user.isAdmin ? '记下来' : '提给管理员'}”。` }
  }

  /**
   * Its word, or what its person said to it: it stands beside the entry, also when that person is an administrator. Only a press takes one out.
   * @param {any} said `why`: everybody reads it, and so does every agent that finds the entry; it comes once this person has pressed for that, and goes with what was said before
   */
  function used(user, id, { isUseful, why, session }) {
    const [entry, words] = [entries.one(id), String(why ?? '').trim().slice(0, 300)]
    if (words) use.forgetEmpty(entry.id, user.id)
    use.vote({ entryId: entry.id, userId: user.id, sessionId: sessionFor(user, session), how: isUseful === true ? 'useful' : 'wrong', why: words })
    changed(isUseful === true ? 'use' : 'own')
  }

  /** What each computer keeps a copy of, for when this server cannot be reached. `owner`: whose copy it is. */
  function handed({ user }) {
    const rank = use.rankOf()
    return { at: now(), owner: user.id, entries: entries.inUse().map((entry) => ({ ...forAgent(entry), signs: entry.signs, said: entry.said, rank: rank.get(entry.id) ?? 0 })) }
  }

  /** A session of somebody's did what an entry says. */
  const checked = (user, id, body) => {
    const said = trials.ended(user, id, { ...body, sessionId: sessionFor(user, body.session) })
    changed()
    return { said }
  }

  return { isOpen, fetch, find, showOne, note, used, checked, handed }
}
