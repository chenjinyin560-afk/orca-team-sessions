/**
 * What the knowledge keeps of a session goes with it. Once nobody but its owner may open one any more, whether it was deleted or is
 * shared no longer, none of its words, nor its name, its number or whose it was, is written down here: not with an entry, nor in an
 * earlier writing of one, nor with what was found at night, nor with a run. What was published stays: that is the team's.
 *
 * That something was from such a session is still known, by a place that leads nowhere: what an administrator has not published yet
 * is not theirs to publish then, and what is told of a run is hidden as a whole (`run-views.mjs`). What does not say which session it
 * is from goes as well, with any that its run had read.
 */
import { asClosed } from './run-views.mjs'

/** Somebody besides its owner may open it. */
const SHARED = `(s.visibility = 'team' OR (s.visibility = 'people' AND EXISTS (SELECT 1 FROM grants g WHERE g.session_id = s.id)))`
/** @type {import('./entries.mjs').Place} */
const NOWHERE = { sessionId: null, seq: 0, quote: '' }

/** @param {{ tables: import('./tables.mjs').Tables }} server */
export function createGone({ tables }) {
  const isShared = (id) => tables.get(`SELECT 1 FROM sessions s WHERE s.id = ? AND ${SHARED}`, id) !== undefined
  /** Fit to be written down now: whoever takes something back within a few minutes brings places along from before. @param {import('./entries.mjs').Place[]} places */
  const placesKept = (places) => places.map((place) => (isShared(place.sessionId) ? place : NOWHERE))

  /** In a row that names this session, or any with '': `list` in it has one that nobody shares, by its `key`. */
  const names = (list, key) => `(? = '' OR instr(t.json, ?) > 0) AND EXISTS (SELECT 1 FROM json_each(t.json, '$.${list}') p
    WHERE json_extract(p.value, '$.${key}') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.id = json_extract(p.value, '$.${key}') AND ${SHARED}))`

  function rewrite(table, [list, key], id, change) {
    const rows = tables.all(`SELECT t.id, t.json FROM ${table} t WHERE ${names(list, key)}`, id, id)
    for (const { id: at, json } of rows) tables.run(`UPDATE ${table} SET json = ? WHERE id = ?`, JSON.stringify(change(JSON.parse(json))), at)
    return rows.length
  }

  /** @param {string} [id] of the session that this is about; '' for all of them @returns whether anything was different by it */
  function forget(id = '') {
    return tables.together(() => {
      const inPlaces = ['places', 'sessionId']
      // Also if only one of several sessions is gone: nobody can tell which of the words are from there. What holds by now is an entry.
      const dropped = tables.run(`DELETE FROM knowledge_proposals AS t WHERE state != 'taken' AND ${names(...inPlaces)}`, id, id).changes
      const withoutPlaces = (one) => ({ ...one, places: placesKept(one.places) })
      const changed = ['knowledge_entries', 'knowledge_history', 'knowledge_proposals'].map((table) => rewrite(table, inPlaces, id, withoutPlaces))
      const closed = rewrite('knowledge_runs', ['sessions', 'id'], id, (run) => asClosed(run, isShared))
      const placeless = tables.run(`DELETE FROM knowledge_proposals AS t WHERE state != 'taken' AND json_array_length(t.json, '$.places') = 0
        AND EXISTS (SELECT 1 FROM knowledge_runs r, json_each(r.json, '$.sessions') p WHERE r.id = t.run_id AND json_extract(p.value, '$.id') IS NULL)`).changes
      return [dropped, closed, placeless, ...changed].some((count) => count > 0)
    })
  }

  return { placesKept, forget }
}
