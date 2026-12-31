/** Sessions of the agents that keep all of them in one database, as the samples in agent-sessions.mjs: the tables have what Orca's readers ask for. */
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { clock, never, signIn } from './agent-sample.mjs'

/** Every sentence is written by itself, as by a program that has the database open while others read it. */
export function databaseIn(file, tables) {
  mkdirSync(path.dirname(file), { recursive: true })
  const work = (doing) => {
    const database = new DatabaseSync(file)
    const given = doing(database)
    database.close()
    return given
  }
  work((database) => database.exec(`PRAGMA journal_mode = WAL; ${tables}`))
  return { run: (sql, ...values) => work((database) => database.prepare(sql).run(...values)) }
}

const OPENCODES = `
  CREATE TABLE IF NOT EXISTS session (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, parent_id TEXT, directory TEXT NOT NULL, title TEXT NOT NULL, version TEXT NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, time_archived INTEGER, model TEXT);
  CREATE TABLE IF NOT EXISTS message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS part (id TEXT PRIMARY KEY, message_id TEXT NOT NULL, session_id TEXT NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);`

/** OpenCode, and what is made after it. `file`: the way to its database. */
const likeOpenCode = (kind, file, account, secret) => ({
  isInDatabase: true,
  hasSteps: true,
  hasResults: true,
  begin({ home, cwd, id = 'ses_shop0001' }) {
    const now = clock()
    const { run } = databaseIn(path.join(home, ...file), OPENCODES)
    const begun = now()
    run(`INSERT INTO session VALUES (?, 'p', NULL, ?, '', '1.17.0', ?, ?, NULL, '{"id":"glm-6"}')`, id, cwd, begun, begun)
    run(`INSERT INTO session VALUES (?, 'p', ?, ?, ?, '1.17.0', ?, ?, NULL, NULL)`, `${id}_sub`, id, cwd, never('of-a-sub-agent'), begun, begun)
    let count = 0
    const says = (role, ...parts) => {
      const [name, at] = [`msg_${id.slice(-4)}_${String(++count).padStart(4, '0')}`, now()]
      run('INSERT INTO message VALUES (?, ?, ?, ?, ?)', name, id, at, at, JSON.stringify({ role, time: { created: at }, modelID: 'glm-6' }))
      parts.forEach((part, nth) => run('INSERT INTO part VALUES (?, ?, ?, ?, ?, ?)', `${name}_${nth}`, name, id, at + nth, at + nth, JSON.stringify(part)))
      run('UPDATE session SET time_updated = ? WHERE id = ?', at, id)
    }
    return {
      id: `${kind}:${id}`,
      person: (text) => says('user', { type: 'text', text }, { type: 'text', synthetic: true, text: never('system-context') }),
      thinks: (text) => says('assistant', { type: 'reasoning', text }),
      agent: (text) => says('assistant', { type: 'step-start' }, { type: 'reasoning', text: never('thinking-of-an-answer') }, { type: 'text', text }),
      step: (tool, input, output, failed = false) => says('assistant', { type: 'tool', tool, callID: `c${count}`, state: { status: failed ? 'error' : 'completed', input, ...(failed ? { error: output } : { output }) } }),
      named: (title) => run('UPDATE session SET title = ? WHERE id = ?', title, id),
      // It deletes what was taken back with the next thing that is said; until then it only notes from where on.
      mark: () => {
        const last = `msg_${id.slice(-4)}_${String(count).padStart(4, '0')}`
        return () => {
          for (const [table, field] of [['part', 'message_id'], ['message', 'id']]) run(`DELETE FROM ${table} WHERE session_id = ? AND ${field} > ?`, id, last)
          run('UPDATE session SET time_updated = ? WHERE id = ?', now(), id)
        }
      }
    }
  },
  signIn: ({ home }) => signIn(path.join(home, ...account), secret)
})

const devins = (home) => path.join(home, ...(process.platform === 'win32' ? ['AppData', 'Roaming'] : ['.local', 'share']), 'devin')

export const DATABASES = {
  opencode: likeOpenCode('opencode', ['.local', 'share', 'opencode', 'opencode.db'], ['.local', 'share', 'opencode', 'auth.json'], 'Rt7-Qx81-Lm44-Zp90-Vv51'),
  zcode: likeOpenCode('zcode', ['.zcode', 'cli', 'db', 'db.sqlite'], ['.zcode', 'v2', 'credentials.json'], 'Rt7-Qx81-Lm44-Zp90-Vv52'),
  opencode2: {
    isInDatabase: true,
    hasSteps: true,
    hasResults: true,
    begin({ home, cwd, id = 'ses_shop0002' }) {
      const now = clock()
      const { run } = databaseIn(path.join(home, '.local', 'share', 'opencode', 'opencode.db'), `${OPENCODES}
        CREATE TABLE IF NOT EXISTS session_v2 (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, parent_id TEXT, directory TEXT NOT NULL, title TEXT, version TEXT NOT NULL, agent TEXT, model TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, time_archived INTEGER);
        CREATE TABLE IF NOT EXISTS session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL, seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);`)
      const begun = now()
      run(`INSERT INTO session_v2 VALUES (?, 'p', NULL, ?, NULL, '2.3.0', 'build', '{"id":"glm-6"}', ?, ?, NULL)`, id, cwd, begun, begun)
      let count = 0
      const says = (type, data) => {
        const at = now()
        run('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?, ?)', `m${id.slice(-4)}_${++count}`, id, type, count, at, at, JSON.stringify(data))
        run('UPDATE session_v2 SET time_updated = ? WHERE id = ?', at, id)
      }
      says('system', { text: never('system-prompt') })
      return {
        id: `opencode2:${id}`,
        person: (text) => says('user', { text }),
        thinks: (text) => says('assistant', { content: [{ type: 'reasoning', text }] }),
        agent: (text) => says('assistant', { content: [{ type: 'reasoning', text: never('thinking-of-an-answer') }, { type: 'text', text }] }),
        step: (name, input, output, failed = false) => says('assistant', { content: [{ type: 'tool', id: `c${count}`, name, state: { status: failed ? 'error' : 'completed', input, ...(failed ? { error: output } : { content: [{ type: 'text', text: output }] }) } }] }),
        mark: () => {
          const last = count
          return () => {
            run('DELETE FROM session_message WHERE session_id = ? AND seq > ?', id, last)
            run('UPDATE session_v2 SET time_updated = ? WHERE id = ?', now(), id)
          }
        }
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.local', 'share', 'opencode', 'auth.json'), 'Rt7-Qx81-Lm44-Zp90-Vv53')
  },
  hermes: {
    isInDatabase: true,
    hasSteps: true,
    hasResults: true,
    saysNoFailure: true,
    model: 'hermes-5',
    begin({ home, cwd, id = '20261224_030000_shop' }) {
      const now = clock()
      const { run } = databaseIn(path.join(home, '.hermes', 'state.db'), `
        CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, parent_session_id TEXT, started_at REAL NOT NULL, source TEXT, model TEXT, model_config TEXT, cwd TEXT, title TEXT, ended_at REAL, end_reason TEXT, last_activity_at REAL, hidden INTEGER, archived INTEGER);
        CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT, tool_calls TEXT, tool_call_id TEXT, reasoning TEXT, timestamp REAL NOT NULL);`)
      const begun = now() / 1000
      run(`INSERT INTO sessions VALUES (?, NULL, ?, 'cli', 'hermes-5', NULL, ?, NULL, NULL, NULL, ?, 0, 0)`, id, begun, cwd, begun)
      let thinking = null
      let count = 0
      const says = (role, content, { calls = null, of = null } = {}) => {
        const at = now() / 1000
        run('INSERT INTO messages (session_id, role, content, tool_calls, tool_call_id, reasoning, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)', id, role, content, calls && JSON.stringify(calls), of, role === 'assistant' ? thinking : null, at)
        run('UPDATE sessions SET last_activity_at = ? WHERE id = ?', at, id)
        count++
      }
      says('system', never('system-prompt'))
      return {
        id: `hermes:${id}`,
        person: (text) => says('user', text),
        thinks: (text) => { thinking = text },
        agent: (text) => says('assistant', text),
        step: (name, input, output) => {
          says('assistant', '', { calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(input) } }] })
          says('tool', output, { of: 'c1' })
        },
        mark: () => {
          const kept = count
          return () => {
            run('DELETE FROM messages WHERE session_id = ? AND id NOT IN (SELECT id FROM messages WHERE session_id = ? ORDER BY id LIMIT ?)', id, id, kept)
            run('UPDATE sessions SET last_activity_at = ? WHERE id = ?', now() / 1000, id)
            count = kept
          }
        }
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.hermes', 'auth.json'), 'Rt7-Qx81-Lm44-Zp90-Vv54')
  },
  // A chat of its is a tree, and the session says which end of it is the one that goes on.
  devin: {
    isNoted: true,
    isInDatabase: true,
    model: 'devin-3',
    begin({ home, cwd, id = 'devin-shop-1' }) {
      const now = clock()
      const { run } = databaseIn(path.join(devins(home), 'cli', 'sessions.db'), `
        CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, working_directory TEXT NOT NULL, model TEXT NOT NULL, created_at INTEGER NOT NULL, last_activity_at INTEGER NOT NULL, title TEXT, main_chain_id INTEGER, hidden INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS message_nodes (row_id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, node_id INTEGER NOT NULL, parent_node_id INTEGER, chat_message TEXT NOT NULL, created_at INTEGER NOT NULL);`)
      const seconds = () => Math.floor(now() / 1000)
      const begun = seconds()
      run(`INSERT INTO sessions VALUES (?, ?, 'devin-3', ?, ?, NULL, NULL, 0)`, id, cwd, begun, begun)
      let last = null
      let nodes = 0
      const says = (message) => {
        const at = seconds()
        const node = ++nodes
        run('INSERT INTO message_nodes (session_id, node_id, parent_node_id, chat_message, created_at) VALUES (?, ?, ?, ?, ?)', id, node, last, JSON.stringify(message), at)
        run('UPDATE sessions SET main_chain_id = ?, last_activity_at = ? WHERE id = ?', node, at, id)
        last = node
      }
      says({ role: 'user', content: never('system-context'), metadata: { is_user_input: false } })
      return {
        id: `devin:${id}`,
        person: (text) => says({ role: 'user', content: text, metadata: { is_user_input: true } }),
        thinks: (text) => says({ role: 'thinking', content: text }),
        agent: (text) => says({ role: 'assistant', content: text }),
        step: (name, input, output) => {
          says({ role: 'assistant', content: '', tool_calls: [{ id: 'c1', name, arguments: input }] })
          says({ role: 'tool', content: output })
        },
        mark: () => {
          const at = last
          return () => {
            last = at
            run('UPDATE sessions SET main_chain_id = ?, last_activity_at = ? WHERE id = ?', at, seconds(), id)
          }
        }
      }
    },
    signIn: ({ home }) => signIn(path.join(devins(home), 'credentials.toml'), 'Rt7-Qx81-Lm44-Zp90-Vv55')
  }
}
