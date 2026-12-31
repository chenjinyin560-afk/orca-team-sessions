/** What administrators do with what holds: other words, out, or all of it as it was in an earlier version. What was found at night is in `found.mjs`. Nobody else changes anything. */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { fieldsFrom } from './entries.mjs'
import { lacksIn } from './lacking.mjs'

/** What somebody changes of an entry, by the names that they know it by. */
const FIELDS = { when: '什么时候', do: '照这个做', good: '怎样算成了', repository: '给谁用', kind: '是哪一种' }

/**
 * @param {{ entries: ReturnType<typeof import('./entries.mjs').createEntries>, standards: ReturnType<typeof import('./standards.mjs').createStandards>, skill: ReturnType<typeof import('./skill.mjs').createSkill> }} parts
 */
export function createByPeople({ entries, standards, skill }) {
  function put(user, entry, words, change) {
    entries.change(user, { words }, () => entries.put({ ...entry, ...change }))
    return { undo: entries.undoable(user, entries.takingBack([entry])) }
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
  function edit(user, id, { rev, ...body }) {
    const entry = entries.one(id)
    const { when, do: act, good, repository, kind, signs } = fieldsFrom({ ...joined(entry, rev, body), signs: [] }, { byAgent: false, kinds: standards.kinds() })
    const [lacks] = lacksIn({ when, do: act, good })
    if (lacks) throw new Refusal(400, 'lacking', `还差“${lacks}”，写了才能保存`)
    const kept = entry.signs.filter((sign) => when === entry.when || when.includes(sign))
    return put(user, entry, `改了 #${entry.id}`, { state: 'on', when, do: act, good, repository, kind, signs: [...new Set([...kept, ...signs])], by: user.id, at: now() })
  }

  function withdraw(user, id) {
    const entry = entries.one(id)
    return put(user, entry, `撤下了 #${entry.id}`, { state: 'no' })
  }

  /** This entry alone reads again as it was written then; the others stay as they are. @param {{ to: unknown, rev: unknown }} asked `to`: which writing of it. `rev`: the one that this person had before them */
  function back(user, id, { to, rev }) {
    const [entry, then] = [entries.one(id), entries.asOf(Number(id), to)]
    if (then?.state !== 'on') throw new Refusal(404, 'not_found', '没有这一版')
    entries.requireAsSeen([entry.id], { [entry.id]: rev })
    return put(user, entry, `把 #${entry.id} 退回到以前的一版`, { ...then, by: user.id, at: now() })
  }

  /** All is again as it was in that version: the entries, and how the skill reads that leads to them. */
  function goBack(user, version) {
    let words = () => {}
    const back = entries.takingBack(entries.goBack(user, version, () => { words = skill.goBack(version) }))
    return { undo: entries.undoable(user, () => {
      back()
      words()
    }) }
  }

  return { edit, withdraw, back, goBack }
}
