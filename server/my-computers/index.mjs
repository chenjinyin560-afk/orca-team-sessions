/**
 * What a person wants to know of their own computers besides whether they are connected: when each was there last, and the
 * name they gave it, as DESKTOP-7Q2K says nothing. Both are for them alone. What a block is made of, `blocks.mjs` says.
 */
import { readable, Refusal } from '../http.mjs'

const MOST = 40

/** A computer that is given up takes its name along. */
const TABLES = 'CREATE TABLE IF NOT EXISTS my_computers (host_id TEXT PRIMARY KEY REFERENCES hosts ON DELETE CASCADE, name TEXT NOT NULL);'

/** The program on a computer has a login of its own, and Orca on this one that of its owner; each is noted when it is used. */
const ABOUT = `
  SELECT h.id, m.name AS givenName, max(l.used_at) AS seenAt FROM hosts h LEFT JOIN my_computers m ON m.host_id = h.id
  LEFT JOIN host_programs p ON p.host_id = h.id LEFT JOIN tokens t ON t.host_id = h.id OR t.hash = p.login LEFT JOIN logins l ON l.hash = t.hash
  WHERE h.user_id = ? GROUP BY h.id`

/** @type {import('../blocks.mjs').Block} */
export const myComputers = {
  name: 'my-computers',
  create({ store, tell }) {
    const { all, run } = store.tables(TABLES)
    return {
      routes: [
        ['GET', '/api/my-computers', { kind: 'app' }, ({ user }) => all(ABOUT, user.id)],
        ['PUT', '/api/my-computers/:id/name', { kind: 'app' }, ({ user, params, body }) => name(user, params.id, body)]
      ]
    }

    /** Without a name, it goes by its own again. */
    function name(user, hostId, body) {
      if (store.ownerOfHost(hostId) !== user.id) throw new Refusal(404, 'no_host', '没有找到你的这台电脑')
      const given = readable(body.name).replace(/\s+/g, ' ')
      if (given.length > MOST) throw new Refusal(400, 'bad_input', `名字最多 ${MOST} 个字`)
      if (given) run('INSERT INTO my_computers VALUES (?, ?) ON CONFLICT (host_id) DO UPDATE SET name = excluded.name', hostId, given)
      else run('DELETE FROM my_computers WHERE host_id = ?', hostId)
      tell([user.id], 'hosts')
    }
  }
}
