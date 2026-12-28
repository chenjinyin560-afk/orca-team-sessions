/**
 * What an older server would not understand, or would do something wrong with, is put by before it runs on the same data,
 * and is back in its place once this one starts again. It lies in a table of its own, which no older server knows: a
 * session with all that belongs to it, whatever table that is in, row by row as it was.
 */

const TABLE = 'CREATE TABLE IF NOT EXISTS put_by (nth INTEGER PRIMARY KEY, session_id TEXT NOT NULL, kept_in TEXT NOT NULL, row TEXT NOT NULL)'
/** The words by which things are found are made anew, and what is in here belongs to nobody else. */
const [SESSIONS, ITEMS, OWN] = ['sessions', 'items', 'put_by']
const named = (name) => `"${name.replaceAll('"', '""')}"`

/**
 * @param {{ all: (sql: string, ...params: any[]) => any[], run: (sql: string, ...params: any[]) => any }} tables of the server's database; what is
 *   done here is done as a whole by whoever calls it
 */
export function createPutBy({ all, run }) {
  run(TABLE)
  return { putBy, putBack }

  /** The tables whose rows go with a session, and the column that names it. The session itself comes first, as the others lead to it. */
  function places() {
    const others = all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN (?, ?)`, SESSIONS, OWN).flatMap(({ name }) => (
      all(`PRAGMA foreign_key_list(${named(name)})`).filter(({ table }) => table === SESSIONS).map(({ from }) => ({ name, column: from }))
    ))
    return [{ name: SESSIONS, column: 'id' }, ...others]
  }

  function count(name, column, id) {
    return all(`SELECT count(*) AS count FROM ${named(name)} WHERE ${named(column)} = ?`, id)[0].count
  }

  /** @throws if not all of it is there afterwards: then whoever calls this undoes it, and nothing is lost */
  function putBy(sessionIds) {
    for (const id of sessionIds) {
      for (const { name, column } of places()) {
        const rows = all(`SELECT * FROM ${named(name)} WHERE ${named(column)} = ? ORDER BY rowid`, id)
        for (const row of rows) run('INSERT INTO put_by (session_id, kept_in, row) VALUES (?, ?, ?)', id, name, asText(name, row))
        const kept = all('SELECT count(*) AS count FROM put_by WHERE session_id = ? AND kept_in = ?', id, name)[0].count
        if (kept !== count(name, column, id)) throw new Error(`会话 ${id} 在 ${name} 里有 ${count(name, column, id)} 行，只收好了 ${kept} 行`)
      }
      run('DELETE FROM items WHERE session_id = ?', id)
      run('DELETE FROM sessions WHERE id = ?', id) // and what belongs to it goes along
    }
  }

  /**
   * @param {{ added: (seq: number, item: object) => void, isInTheWay: (session: object) => boolean, log: (line: string) => void }} how `added` hears of
   *   each item, for the words that it is found by; `isInTheWay`: whether the session is here again already. It stays put by then, and `log` says so
   */
  function putBack({ added, isInTheWay, log }) {
    const known = new Map(places().map(({ name }) => [name, new Set(all(`PRAGMA table_info(${named(name)})`).map((column) => column.name))]))
    for (const { session_id: id } of all('SELECT DISTINCT session_id FROM put_by ORDER BY nth')) {
      const rows = all('SELECT kept_in AS name, row FROM put_by WHERE session_id = ? ORDER BY nth', id).map(({ name, row }) => ({ name, row: JSON.parse(row) }))
      if (isInTheWay(rows[0].row)) {
        log(`退回旧版本以前收起来的会话 ${id} 没有放回来：同一个会话已经又存上来一份。收起来的那一份还在 put_by 表里`)
        continue
      }
      for (const { name, row } of rows) {
        // A table can have gone since, or a column: of what this server does not know any more, nothing is to be put anywhere.
        const columns = Object.keys(row).filter((column) => known.get(name)?.has(column))
        if (columns.length === 0) continue
        run(`INSERT INTO ${named(name)} (${columns.map(named).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, ...columns.map((column) => row[column]))
        if (name === ITEMS) added(row.seq, JSON.parse(row.json))
      }
      run('DELETE FROM put_by WHERE session_id = ?', id)
    }
  }
}

/** Every column here is a number or a text; anything else would not come back as it was. */
function asText(name, row) {
  const strange = Object.entries(row).find(([, value]) => value !== null && !['string', 'number'].includes(typeof value))
  if (strange) throw new Error(`${name} 的 ${strange[0]} 不是文字也不是数，收不起来`)
  return JSON.stringify(row)
}
