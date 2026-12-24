/**
 * What the server keeps of the team's knowledge. `knowledge_entries` is what holds now; every change of it is also written
 * into `knowledge_history` under the version that it made, so that one can go back to any of them. In `knowledge_skill_words` stands
 * how the skill reads from a version on, and in `knowledge_skill` how an agent would have it, until an administrator has decided.
 */
export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS knowledge_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, state TEXT NOT NULL, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS knowledge_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user_id TEXT NOT NULL, taken INTEGER NOT NULL, words TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS knowledge_history (id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER NOT NULL, entry_id INTEGER NOT NULL, state TEXT NOT NULL, json TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS knowledge_history_by_entry ON knowledge_history (entry_id, id);

  CREATE TABLE IF NOT EXISTS knowledge_agent (only INTEGER PRIMARY KEY CHECK (only = 1), json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS knowledge_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, state TEXT NOT NULL, asked_at INTEGER NOT NULL, asked_by TEXT, began_at INTEGER, ended_at INTEGER, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS knowledge_log (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL, text TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS knowledge_log_by_run ON knowledge_log (run_id, id);
  CREATE TABLE IF NOT EXISTS knowledge_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER, state TEXT NOT NULL, owner_id TEXT, at INTEGER NOT NULL, settled_by TEXT, settled_at INTEGER, json TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS knowledge_proposals_by_state ON knowledge_proposals (state, at);
  CREATE TABLE IF NOT EXISTS knowledge_checked (run_id INTEGER NOT NULL, entry_id INTEGER NOT NULL, how TEXT NOT NULL, session_id TEXT, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS knowledge_roots (id INTEGER PRIMARY KEY AUTOINCREMENT, state TEXT NOT NULL, entry_id INTEGER, by_id TEXT, at INTEGER NOT NULL, done_at INTEGER, json TEXT NOT NULL);

  CREATE TABLE IF NOT EXISTS knowledge_read (session_id TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE, up_to INTEGER NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS knowledge_not_read (session_id TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE);

  CREATE TABLE IF NOT EXISTS knowledge_votes (id INTEGER PRIMARY KEY AUTOINCREMENT, entry_id INTEGER NOT NULL, user_id TEXT NOT NULL, session_id TEXT, how TEXT NOT NULL, why TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS knowledge_votes_by_entry ON knowledge_votes (entry_id, at);
  CREATE TABLE IF NOT EXISTS knowledge_lookups (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, user_id TEXT NOT NULL, session_id TEXT, what TEXT NOT NULL, words TEXT NOT NULL, entries TEXT NOT NULL, version INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS knowledge_lookups_by_time ON knowledge_lookups (at);
  CREATE TABLE IF NOT EXISTS knowledge_skill (only INTEGER PRIMARY KEY CHECK (only = 1), json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS knowledge_skill_words (version INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS knowledge_trials (entry_id INTEGER PRIMARY KEY, state TEXT NOT NULL, user_id TEXT NOT NULL, at INTEGER NOT NULL, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS knowledge_settings (only INTEGER PRIMARY KEY CHECK (only = 1), json TEXT NOT NULL);
`

/** @typedef {ReturnType<import('../store.mjs').Store['tables']>} Tables */
