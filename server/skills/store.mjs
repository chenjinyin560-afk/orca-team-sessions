/**
 * What the team server keeps of the skills and MCP servers of the team: every version of each with all its files, who
 * brought it and which administrator published it, and on which computers it is; and what waits for an administrator to
 * decide about. Both kinds stand in the same tables, as the same is done with them; an MCP server has a card in the place
 * of files (see `host/mcp/card.mjs`).
 *
 * In the team there is one of each name. Nothing is overwritten: whatever is published is a version more, also when it is
 * an older one that comes back, and what is no longer shared keeps its rows, so that those who have it are told what
 * became of it. The same content is stored once, whoever brings it and how often.
 *
 * `needed` in `skills`, and the tables `skill_troubles`, `skill_uses` and `skill_handed`, are of an earlier version, and
 * nothing is read from them or written into them any more.
 */
import { createHash, randomUUID } from 'node:crypto'
import { now } from '../clock.mjs'

/** Of who said it. However a login ends, what its computer had is not known here any more. */
const LOGIN = 'login TEXT REFERENCES logins (id) ON DELETE CASCADE'
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS skills (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, key TEXT UNIQUE, owner_id TEXT REFERENCES users,
    state TEXT NOT NULL, version INTEGER NOT NULL, needed INTEGER NOT NULL DEFAULT 0, why TEXT NOT NULL DEFAULT '', by_id TEXT REFERENCES users, changed_at INTEGER NOT NULL, UNIQUE (kind, name));
  CREATE TABLE IF NOT EXISTS skill_versions (skill_id TEXT NOT NULL REFERENCES skills ON DELETE CASCADE, version INTEGER NOT NULL, at INTEGER NOT NULL, note TEXT NOT NULL,
    fingerprint TEXT NOT NULL, bytes INTEGER NOT NULL, about TEXT NOT NULL, json TEXT NOT NULL, by_id TEXT REFERENCES users, publisher_id TEXT REFERENCES users, PRIMARY KEY (skill_id, version));
  CREATE TABLE IF NOT EXISTS skill_contents (hash TEXT PRIMARY KEY, data BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS skill_files (skill_id TEXT NOT NULL, version INTEGER NOT NULL, path TEXT NOT NULL, hash TEXT NOT NULL REFERENCES skill_contents, may_run INTEGER NOT NULL,
    PRIMARY KEY (skill_id, version, path), FOREIGN KEY (skill_id, version) REFERENCES skill_versions ON DELETE CASCADE);
  CREATE TABLE IF NOT EXISTS skill_installs (skill_id TEXT NOT NULL REFERENCES skills ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users, computer TEXT NOT NULL, computer_name TEXT NOT NULL,
    version INTEGER NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, ${LOGIN}, PRIMARY KEY (skill_id, user_id, computer));
  CREATE TABLE IF NOT EXISTS skill_handed (skill_id TEXT NOT NULL REFERENCES skills ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users, version INTEGER NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY (skill_id, user_id, version));
  CREATE TABLE IF NOT EXISTS skill_uses (skill_id TEXT NOT NULL REFERENCES skills ON DELETE CASCADE, day INTEGER NOT NULL, uses INTEGER NOT NULL, PRIMARY KEY (skill_id, day));
  CREATE TABLE IF NOT EXISTS skill_troubles (id TEXT PRIMARY KEY, skill_id TEXT NOT NULL REFERENCES skills ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users, version INTEGER NOT NULL,
    at INTEGER NOT NULL, text TEXT NOT NULL, done_at INTEGER);
  CREATE TABLE IF NOT EXISTS skill_suggestions (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, key TEXT, by_id TEXT REFERENCES users, at INTEGER NOT NULL, why TEXT NOT NULL, note TEXT NOT NULL,
    fingerprint TEXT NOT NULL, bytes INTEGER NOT NULL, about TEXT NOT NULL, json TEXT NOT NULL, state TEXT NOT NULL, decider_id TEXT REFERENCES users, decided_at INTEGER, said TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS skill_suggested_files (suggestion_id TEXT NOT NULL REFERENCES skill_suggestions ON DELETE CASCADE, path TEXT NOT NULL, hash TEXT NOT NULL REFERENCES skill_contents, may_run INTEGER NOT NULL,
    PRIMARY KEY (suggestion_id, path));
  CREATE INDEX IF NOT EXISTS skill_installs_by_user ON skill_installs (user_id);
  CREATE INDEX IF NOT EXISTS skill_suggestions_by_state ON skill_suggestions (state);
`
/** In the list of what people did, see `deeds` in store.mjs. */
const DEED = 'skill'
/** Whose something is that no person wrote: it came with the server, or the agent that reads sessions at night wrote it. */
const TEAM = '团队'

const SKILL = `
  SELECT s.id, s.kind, s.name, s.key, coalesce(s.owner_id, '') AS ownerId, coalesce(u.name, '${TEAM}') AS owner, u.left_at IS NOT NULL AS ownerLeft,
    iif(s.state = 'shared', 'shared', 'stopped') AS state, s.version, s.why, b.name AS "by", s.changed_at AS changedAt, v.at, v.note, v.fingerprint, v.bytes, v.about, v.json, p.name AS publisher
  FROM skills s LEFT JOIN users u ON u.id = s.owner_id JOIN skill_versions v ON v.skill_id = s.id AND v.version = s.version LEFT JOIN users b ON b.id = s.by_id LEFT JOIN users p ON p.id = v.publisher_id`
const SUGGESTION = `
  SELECT g.id, g.kind, g.name, g.key, g.by_id AS byId, u.name AS "by", g.at, g.why, g.note, g.fingerprint, g.bytes, g.about, g.json, g.state, d.name AS decider, g.said
  FROM skill_suggestions g LEFT JOIN users u ON u.id = g.by_id LEFT JOIN users d ON d.id = g.decider_id`

/**
 * @typedef {'shared' | 'stopped'} SkillState `stopped`: others keep what they have, and get nothing new
 * What is published, or suggested. `more`: what else is said of this version, see `sharedFrom` in rules.mjs.
 * @typedef {{ kind: 'skill' | 'mcp', name: string, about: string, note: string, fingerprint: string, bytes: number, more: object, files: import('../../host/skills/package.mjs').PackageFile[] }} Content
 */

const parsed = ({ json, ...row }) => ({ ...row, ...JSON.parse(json) })
const asFiles = (rows) => rows.map(({ path, mayRun, data }) => ({ path, data: Buffer.from(data), mayRun: mayRun === 1 }))

export class SkillStore {
  #tables

  /** @param {import('../store.mjs').Store} store */
  constructor(store) {
    this.#tables = store.tables(SCHEMA)
    if (!this.#tables.all('PRAGMA table_info(skill_installs)').some(({ name }) => name === 'login')) store.tables(`ALTER TABLE skill_installs ADD COLUMN ${LOGIN}`)
    this.#forget()
  }

  /** Who has looked at what is their own affair, and so is how often they use it: what an earlier version wrote down of that goes. Its lines about who installed something stay in the list of what people did, which shows them to nobody (`readDeeds` in ../store.mjs). */
  #forget() {
    for (const table of ['skill_uses', 'skill_handed']) this.#tables.run(`DELETE FROM ${table}`)
  }

  #found(which, ...params) {
    return this.#tables.all(`${SKILL} ${which}`, ...params).map((row) => ({ ...parsed(row), ownerLeft: row.ownerLeft === 1 }))
  }

  get(id) {
    return this.#found('WHERE s.id = ?', id)[0]
  }

  named(kind, name) {
    return this.#found('WHERE s.kind = ? AND s.name = ?', kind, name)[0]
  }

  /** One that the team itself provides, see provided.mjs. */
  keyed(key) {
    return this.#found('WHERE s.key = ?', key)[0]
  }

  /** What `userId` gets to see: everything that is shared, and of the rest what they have on a computer. `isAdmin`: that and all others. */
  listFor(userId, isAdmin) {
    return this.#found(`WHERE s.state = 'shared' OR ? OR s.id IN (SELECT skill_id FROM skill_installs WHERE user_id = ? AND state = 'installed') ORDER BY v.at DESC`, isAdmin ? 1 : 0, userId)
  }

  /** One that is shared now and has the same in it. */
  sameAs(kind, fingerprint) {
    return this.#found(`WHERE s.kind = ? AND v.fingerprint = ? AND s.state = 'shared' ORDER BY v.at LIMIT 1`, kind, fingerprint)[0]
  }

  /** All versions of all of them, the same content each time that it is there. */
  bytes() {
    return this.#tables.get('SELECT coalesce(sum(bytes), 0) AS bytes FROM skill_versions').bytes
  }

  count() {
    return this.#tables.get('SELECT count(*) AS count FROM skills').count
  }

  /**
   * A version more, or the first one. One that has nothing new in it only is shared again.
   * @param {Content} content
   * @param {{ byId: string | null, publisherId: string | null, key?: string | null }} whose `byId`: who brought it; `key`: the team provides it itself
   * @returns {{ id: string, version: number }}
   */
  publish(content, whose) {
    return this.#tables.together(() => this.#publish(content, whose))
  }

  /**
   * The same for what was suggested, as long as it still waits: whatever took its time before, this is one moment.
   * @param {string} id @param {number} against the version that it was laid beside @param {Content} content @param {Parameters<SkillStore['publish']>[1]} whose
   * @returns {{ id: string, version: number } | null} null: it was taken back, given back or published meanwhile, or there is another version by now
   */
  publishSuggested(id, against, content, whose) {
    return this.#tables.together(() => {
      if (this.suggestion(id)?.state !== 'open' || (this.named(content.kind, content.name)?.version ?? 0) !== against) return null
      const published = this.#publish(content, whose)
      this.#settleSuggestion(id, 'published', whose.publisherId)
      return published
    })
  }

  #publish({ kind, name, about, note, fingerprint, bytes, more, files }, { byId, publisherId, key = null }) {
    const known = (key && this.keyed(key)) || this.named(kind, name)
    const id = known?.id ?? randomUUID()
    const isSame = known?.fingerprint === fingerprint
    const version = isSame ? known.version : (known?.version ?? 0) + 1
    if (known) this.#tables.run(`UPDATE skills SET state = 'shared', name = ?, key = coalesce(?, key), version = ?, why = '', by_id = NULL, changed_at = ? WHERE id = ?`, name, key, version, now(), id)
    else this.#tables.run(`INSERT INTO skills (id, kind, name, key, owner_id, state, version, changed_at) VALUES (?, ?, ?, ?, ?, 'shared', ?, ?)`, id, kind, name, key, byId, version, now())
    if (isSame) this.#tables.run('UPDATE skill_versions SET json = ?, about = ? WHERE skill_id = ? AND version = ?', JSON.stringify(more), about, id, version)
    else {
      this.#addVersion(id, version, { note, fingerprint, bytes, about, json: JSON.stringify(more), byId, publisherId })
      for (const { path, data, mayRun } of files) this.#tables.run('INSERT INTO skill_files (skill_id, version, path, hash, may_run) VALUES (?, ?, ?, ?, ?)', id, version, path, this.#keep(data), mayRun ? 1 : 0)
    }
    if (publisherId) this.#note(publisherId, id, `${known?.state === 'shared' ? '发布了' : '放进团队：'}第 ${version} 版${note && `，${note}`}`)
    return { id, version }
  }

  #addVersion(id, version, { note, fingerprint, bytes, about, json, byId, publisherId }) {
    this.#tables.run('INSERT INTO skill_versions (skill_id, version, at, note, fingerprint, bytes, about, json, by_id, publisher_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, version, now(), note, fingerprint, bytes, about, json, byId, publisherId)
  }

  /** @returns {string} by what name the content is found */
  #keep(data) {
    const hash = createHash('sha256').update(data).digest('hex')
    this.#tables.run('INSERT INTO skill_contents (hash, data) VALUES (?, ?) ON CONFLICT DO NOTHING', hash, data)
    return hash
  }

  /** An older version is the newest one again, so that every computer goes on to it as to any other. @returns {number} its number now */
  goBack(id, version, publisherId, note) {
    return this.#tables.together(() => {
      const was = this.#tables.get('SELECT fingerprint, bytes, about, json, by_id AS byId FROM skill_versions WHERE skill_id = ? AND version = ?', id, version)
      const next = this.get(id).version + 1
      this.#addVersion(id, next, { ...was, note, publisherId })
      this.#tables.run('INSERT INTO skill_files (skill_id, version, path, hash, may_run) SELECT skill_id, ?, path, hash, may_run FROM skill_files WHERE skill_id = ? AND version = ?', next, id, version)
      this.#tables.run('UPDATE skills SET version = ?, changed_at = ? WHERE id = ?', next, now(), id)
      this.#note(publisherId, id, note)
      return next
    })
  }

  #forgetUnused() {
    this.#tables.run('DELETE FROM skill_contents WHERE hash NOT IN (SELECT hash FROM skill_files UNION SELECT hash FROM skill_suggested_files)')
  }

  /** @returns {{ path: string, data: Buffer, mayRun: boolean }[]} */
  filesOf(id, version) {
    return asFiles(this.#tables.all('SELECT f.path, f.may_run AS mayRun, c.data FROM skill_files f JOIN skill_contents c ON c.hash = f.hash WHERE f.skill_id = ? AND f.version = ? ORDER BY f.path', id, version))
  }

  versionOf(id, version) {
    const found = this.#tables.get('SELECT version, at, note, fingerprint, about, json FROM skill_versions WHERE skill_id = ? AND version = ?', id, version)
    return found && parsed(found)
  }

  /** The newest first. `by`: who brought it, and `publisher`: which administrator said yes; null where that was nobody. */
  versionsOf(id) {
    return this.#tables.all(`SELECT v.version, v.at, v.note, v.fingerprint, u.name AS "by", p.name AS publisher FROM skill_versions v LEFT JOIN users u ON u.id = v.by_id LEFT JOIN users p ON p.id = v.publisher_id
      WHERE v.skill_id = ? ORDER BY v.version DESC`, id)
  }

  /** What was said with each version after `since`, the newest first. */
  notesSince(id, since) {
    return this.#tables.all('SELECT version, at, note FROM skill_versions WHERE skill_id = ? AND version > ? ORDER BY version DESC', id, since)
  }

  /** @param {SkillState} state @param {string} byId whose doing it is */
  setState(id, state, byId, why = '') {
    this.#tables.together(() => {
      this.#tables.run('UPDATE skills SET state = ?, why = ?, by_id = ?, changed_at = ? WHERE id = ?', state, why, byId, now(), id)
      this.#note(byId, id, { shared: '又放进团队了', stopped: why ? `下架：${why}` : '下架' }[state])
    })
  }

  // On which computers it is

  /**
   * So that its owner is told which of their computers still has it, and may read it once it is not shared any more. Nobody
   * else is told, and nothing of it stays once it is gone from there.
   * @param {{ computer: string, name: string, version: number, state: 'installed' | 'removed', login: string | null }} where `computer`: what that calls itself, always the same; `login`: by which it was said, and with which this goes
   */
  noteInstall(id, userId, { computer, name, version, state, login }) {
    if (state === 'removed') return this.#tables.run('DELETE FROM skill_installs WHERE skill_id = ? AND user_id = ? AND computer = ?', id, userId, computer)
    this.#tables.run(`INSERT INTO skill_installs (skill_id, user_id, computer, computer_name, version, state, at, login) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (skill_id, user_id, computer) DO UPDATE SET computer_name = excluded.computer_name, version = excluded.version, state = excluded.state, at = excluded.at, login = excluded.login`, id, userId, computer, name, version, state, now(), login)
  }

  /** On which of their computers one person has these, and in which version. @param {string} userId @param {string[]} ids @returns {{ id: string, computer: string, computerName: string, version: number }[]} */
  installsOf(userId, ids) {
    return this.#tables.all(`SELECT skill_id AS id, computer, computer_name AS computerName, version FROM skill_installs WHERE user_id = ? AND state = 'installed' AND skill_id IN (SELECT value FROM json_each(?)) ORDER BY at`, userId, JSON.stringify(ids))
  }

  // What waits for an administrator, see suggestions.mjs

  /** @param {Content} content @param {{ byId: string | null, why: string, key?: string | null, more?: object }} whose `byId` null: the agent that reads sessions at night */
  addSuggestion({ kind, name, about, note, fingerprint, bytes, more, files }, { byId, why, key = null, more: besides = {} }) {
    return this.#tables.together(() => {
      const id = randomUUID()
      this.#tables.run(`INSERT INTO skill_suggestions (id, kind, name, key, by_id, at, why, note, fingerprint, bytes, about, json, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
        id, kind, name, key, byId, now(), why, note, fingerprint, bytes, about, JSON.stringify({ ...more, ...besides }))
      for (const { path, data, mayRun } of files) this.#tables.run('INSERT INTO skill_suggested_files (suggestion_id, path, hash, may_run) VALUES (?, ?, ?, ?)', id, path, this.#keep(data), mayRun ? 1 : 0)
      return id
    })
  }

  #suggestions(which, ...params) {
    return this.#tables.all(`${SUGGESTION} ${which}`, ...params).map(parsed)
  }

  suggestion(id) {
    return this.#suggestions('WHERE g.id = ?', id)[0]
  }

  /** The newest first. */
  openSuggestions() {
    return this.#suggestions(`WHERE g.state = 'open' ORDER BY g.at DESC`)
  }

  /** Of one person: those that wait, and those that came back and that they have not put away. */
  suggestionsBy(userId) {
    return this.#suggestions(`WHERE g.by_id = ? AND g.state IN ('open', 'returned') ORDER BY g.at DESC`, userId)
  }

  /** The last one with the same in it, or that was made of the same piece of knowledge, and that no person wrote. */
  suggestionLike(fingerprint, matter) {
    return this.#suggestions(`WHERE g.by_id IS NULL AND g.key IS NULL AND (g.fingerprint = ? OR (? IS NOT NULL AND json_extract(g.json, '$.from.knowledge') = ?)) ORDER BY g.at DESC LIMIT 1`, fingerprint, matter, matter)[0]
  }

  suggestedFilesOf(id) {
    return asFiles(this.#tables.all('SELECT f.path, f.may_run AS mayRun, c.data FROM skill_suggested_files f JOIN skill_contents c ON c.hash = f.hash WHERE f.suggestion_id = ? ORDER BY f.path', id))
  }

  /** Those that the agent made of sessions and that were not published, whatever was said about them. */
  madeOfSessions() {
    return this.#suggestions(`WHERE g.by_id IS NULL AND g.state != 'published' AND json_array_length(g.json, '$.from.sessions') > 0`)
  }

  /** With all their words. @param {string[]} ids */
  removeSuggestions(ids) {
    this.#tables.together(() => {
      for (const id of ids) this.#tables.run('DELETE FROM skill_suggestions WHERE id = ?', id)
      this.#forgetUnused()
    })
  }

  /** Its files are not needed any more: they are published by now, or on the computer of whoever suggested them. @param {'published' | 'returned' | 'gone'} state */
  settleSuggestion(id, state, deciderId, said = '') {
    this.#tables.together(() => this.#settleSuggestion(id, state, deciderId, said))
  }

  #settleSuggestion(id, state, deciderId, said = '') {
    this.#tables.run('UPDATE skill_suggestions SET state = ?, decider_id = ?, decided_at = ?, said = ? WHERE id = ?', state, deciderId, now(), said, id)
    this.#tables.run('DELETE FROM skill_suggested_files WHERE suggestion_id = ?', id)
    this.#forgetUnused()
  }

  /** One step of all that people did; what it was about stands in its words, as this list knows sessions alone by an id. */
  #note(userId, id, what) {
    const { name, kind } = this.#tables.get('SELECT name, kind FROM skills WHERE id = ?', id)
    this.#tables.run(`INSERT INTO deeds (at, user_id, kind, text) VALUES (?, ?, '${DEED}', ?)`, now(), userId, `${kind === 'mcp' ? 'MCP' : '技能'} ${name}：${what}`)
  }

  together(work) {
    return this.#tables.together(work)
  }
}
