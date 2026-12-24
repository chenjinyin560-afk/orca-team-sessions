/**
 * 涂掉: words that should never have got in, as a password or the name of a customer. That somebody changed the entry, who and when
 * stays; what it said is gone, and with it every place that had taken it over: what waits and what was decided, the runs
 * and their logs, what need not happen any more, what people said of it, the notes that were sent about it, and the list in the
 * skill that every computer has. A run that goes on and was given them ends. What holds now is changed or taken out first: this is only about the past.
 */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'

const NAMES = ['when', 'do', 'good']
export const BLACK = '（涂掉了）'
/** Where something is copied, it is often cut short: so much of the beginning tells it by. Words shorter than the least stand anywhere, and count only where they stand alone. */
const [BEGINNING, LEAST] = [30, 10]

/** @param {string[]} gone @returns {(text: string) => string} takes these words out of a text, also where only their beginning was taken over */
export function without(gone) {
  const lines = [...new Set(gone.flatMap((words) => words.split('\n')).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean))].sort((one, other) => other.length - one.length)
  return (text) => lines.reduce((left, line) => {
    if (line.length < LEAST) return left.trim() === line ? BLACK : left
    const beginning = line.slice(0, BEGINNING)
    let from = 0
    for (let at = left.indexOf(beginning); at !== -1; at = left.indexOf(beginning, from)) {
      let length = beginning.length
      while (length < line.length && left[at + length] === line[length]) length++
      const isCut = left[at + length] === '…' || at + length === left.length
      from = at + length
      if (length < line.length && !isCut) continue // it goes on in another way: something else, that begins alike
      left = `${left.slice(0, at)}${BLACK}${left.slice(from + (left[from] === '…' ? 1 : 0))}`
      from = at + BLACK.length
    }
    return left
  }, text)
}

/** The same through all that is in something. */
export function through(value, clean) {
  if (typeof value === 'string') return clean(value)
  if (Array.isArray(value)) return value.map((one) => through(one, clean))
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, through(one, clean)])) : value
}

/**
 * @param {{ tables: import('./tables.mjs').Tables, entries: ReturnType<typeof import('./entries.mjs').createEntries>, skill: ReturnType<typeof import('./skill.mjs').createSkill>, runs: Pick<ReturnType<typeof import('./runs.mjs').createRuns>, 'forgetWords'>, inbox: { done(key: string): void } }} parts
 * @returns {(user: { id: string, name: string }, id: number, rev: number) => void}
 */
export function createBlackOut({ tables, entries, skill, runs, inbox }) {
  return function blackOut(user, id, rev) {
    const entry = entries.one(id)
    const row = tables.get('SELECT json FROM knowledge_history WHERE id = ? AND entry_id = ?', rev, id)
    if (!row) throw new Refusal(404, 'not_found', '没有这一次修改')
    const was = JSON.parse(row.json)
    const names = NAMES.filter((name) => was[name] && (entry.state === 'no' || was[name] !== entry[name]))
    if (names.length === 0) throw new Refusal(409, 'in_use', '现在用的就是这几句。先把它改掉或者撤下，再来涂掉')
    const clean = without(names.map((name) => was[name]))
    tables.together(() => {
      wipeEntry(user, entry, (said) => names.some((name) => said[name] === was[name]))
      wipeProposals(user, id, clean)
      wipeRuns(clean)
      wipeRoots(id, clean)
      wipeSaid(id, clean)
      skill.blackOut(user, clean)
    })
    entries.forgetUndos() // they know the words still
    runs.forgetWords(clean)
  }

  /** @param {(said: object) => boolean} isSame */
  function wipeEntry(user, entry, isSame) {
    const wipe = (table, rows) => {
      for (const { id: at, json } of rows) if (isSame(JSON.parse(json))) tables.run(`UPDATE ${table} SET json = ? WHERE id = ?`, blackened(user, JSON.parse(json)), at)
    }
    wipe('knowledge_history', tables.all('SELECT id, json FROM knowledge_history WHERE entry_id = ?', entry.id))
    if (entry.state === 'no') wipe('knowledge_entries', tables.all('SELECT id, json FROM knowledge_entries WHERE id = ?', entry.id))
  }

  function blackened(user, said) {
    return JSON.stringify({
      ...said, when: '', do: '', good: '', why: '', signs: [], said: [], places: (said.places ?? []).map((place) => ({ ...place, quote: '' })), wrong: said.wrong ? { ...said.wrong, why: '' } : null, black: { by: user.id, at: now() }
    })
  }

  /**
   * Of what is about this very entry, what waits would bring the words back in: it goes, and what was decided stays without any words. Whatever else has them
   * is somebody's own, about something else: only these words are covered in it. Nobody keeps a note that has them.
   */
  function wipeProposals(user, id, clean) {
    for (const { id: at, state, json } of tables.all('SELECT id, state, json FROM knowledge_proposals')) {
      const said = JSON.parse(json)
      const cleaned = JSON.stringify(through(said, clean))
      if (cleaned === JSON.stringify(said)) continue
      for (const what of ['asked', 'settled']) inbox.done(`knowledge ${what} ${at}`)
      if (said.made !== id && !said.entries.includes(id)) tables.run('UPDATE knowledge_proposals SET json = ? WHERE id = ?', cleaned, at)
      else if (state === 'open' || state === 'own') tables.run('DELETE FROM knowledge_proposals WHERE id = ?', at)
      else tables.run('UPDATE knowledge_proposals SET json = ? WHERE id = ?', blackened(user, { ...said, leftWhy: clean(said.leftWhy ?? '') }), at)
    }
  }

  /** A run keeps what it had written before it was cut short, what came of a trial, and what its agents said while they were at it. */
  function wipeRuns(clean) {
    for (const { id, json } of tables.all(`SELECT id, json FROM knowledge_runs WHERE json_extract(json, '$.kind') != 'wall'`)) {
      const { written = null, outcomes, dropped, note, why, ...run } = JSON.parse(json)
      const said = { outcomes, dropped, note, why }
      const cleaned = { ...run, written: written && JSON.stringify(through(written, clean)) !== JSON.stringify(written) ? null : written, ...through(said, clean) }
      if (JSON.stringify(cleaned) !== JSON.stringify({ ...run, written, ...said })) tables.run('UPDATE knowledge_runs SET json = ? WHERE id = ?', JSON.stringify(cleaned), id)
    }
    rewrite('knowledge_log', 'text', clean)
  }

  function wipeRoots(id, clean) {
    for (const { id: at, entryId, json } of tables.all('SELECT id, entry_id AS entryId, json FROM knowledge_roots')) {
      const cleaned = JSON.stringify(through(JSON.parse(json), clean))
      if (cleaned !== json) tables.run('UPDATE knowledge_roots SET json = ? WHERE id = ?', cleaned, at)
      if (cleaned !== json || entryId === id) inbox.done(`knowledge root ${at}`)
    }
  }

  /** What people and agents said of it, and would have in the standard. */
  function wipeSaid(id, clean) {
    tables.run('DELETE FROM knowledge_trials WHERE entry_id = ?', id)
    rewrite('knowledge_votes', 'why', clean)
    for (const { id: at, json } of tables.all('SELECT id, json FROM knowledge_standard_ideas')) {
      const cleaned = JSON.stringify(through(JSON.parse(json), clean))
      if (cleaned !== json) tables.run('UPDATE knowledge_standard_ideas SET json = ? WHERE id = ?', cleaned, at)
    }
  }

  function rewrite(table, column, clean) {
    for (const { id, words } of tables.all(`SELECT id, ${column} AS words FROM ${table} WHERE ${column} != ''`)) {
      const cleaned = clean(words)
      if (cleaned !== words) tables.run(`UPDATE ${table} SET ${column} = ? WHERE id = ?`, cleaned, id)
    }
  }
}
