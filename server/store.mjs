/** Everything the team server remembers, in one SQLite file. */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { isClaude, sourceIdOf, sourceOf } from '../host/agents.mjs'
import { repositoryName } from '../host/repository.mjs'
import { now } from './clock.mjs'
import { copyBeside } from './copy-beside.mjs'
import { createEndings } from './endings.mjs'
import { gistFailed, gistOf } from './gist.mjs'
import { asItWas, isFilledIn, MARK } from './left-out.mjs'
import { cleanName } from './names.mjs'
import { createPutBy } from './put-by.mjs'
import { indexedText, matchFor } from './words.mjs'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, is_admin INTEGER NOT NULL, created_at INTEGER NOT NULL, left_at INTEGER);
  CREATE TABLE IF NOT EXISTS former_names (name TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users, PRIMARY KEY (name, user_id));
  CREATE TABLE IF NOT EXISTS tokens (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users, kind TEXT NOT NULL, host_id TEXT, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS codes (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id TEXT REFERENCES users, expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS rules (only INTEGER PRIMARY KEY CHECK (only = 1), json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS hosts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users, name TEXT NOT NULL, place TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS host_programs (host_id TEXT PRIMARY KEY REFERENCES hosts ON DELETE CASCADE, login TEXT, version TEXT, taken_by TEXT);
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users, host_id TEXT NOT NULL, source_id TEXT NOT NULL,
    title TEXT NOT NULL, project TEXT NOT NULL, remote TEXT NOT NULL, branch TEXT NOT NULL, commit_id TEXT NOT NULL, version TEXT NOT NULL,
    visibility TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'view', state TEXT NOT NULL DEFAULT 'closed', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, decided_at INTEGER, gist TEXT, lost INTEGER NOT NULL DEFAULT 0, env_missing INTEGER NOT NULL DEFAULT 0, keeper_id TEXT REFERENCES users, lost_at INTEGER, mode TEXT NOT NULL DEFAULT '', in_chat INTEGER NOT NULL DEFAULT 0,
    UNIQUE (owner_id, source_id));
  CREATE INDEX IF NOT EXISTS sessions_by_time ON sessions (updated_at);
  CREATE TABLE IF NOT EXISTS starts_private (owner_id TEXT NOT NULL REFERENCES users, source_id TEXT NOT NULL, PRIMARY KEY (owner_id, source_id));
  CREATE TABLE IF NOT EXISTS log (at INTEGER NOT NULL, user_id TEXT NOT NULL REFERENCES users, text TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS removed (owner_id TEXT NOT NULL REFERENCES users, source_id TEXT NOT NULL, PRIMARY KEY (owner_id, source_id));
  CREATE TABLE IF NOT EXISTS continued (owner_id TEXT NOT NULL REFERENCES users, source_id TEXT NOT NULL, PRIMARY KEY (owner_id, source_id));
  CREATE TABLE IF NOT EXISTS grants (session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users, role TEXT NOT NULL, PRIMARY KEY (session_id, user_id));
  CREATE TABLE IF NOT EXISTS visits (session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users, kind TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS visits_by_session ON visits (session_id, at);
  CREATE TABLE IF NOT EXISTS items (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE, id TEXT NOT NULL,
    current INTEGER NOT NULL, json TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS items_by_session ON items (session_id, seq);
  CREATE INDEX IF NOT EXISTS items_by_id ON items (id);
  CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(text, content = '', contentless_delete = 1);
  CREATE TRIGGER IF NOT EXISTS words_of_deleted_items AFTER DELETE ON items BEGIN DELETE FROM words WHERE rowid = old.seq; END;
  CREATE TABLE IF NOT EXISTS logins (hash TEXT PRIMARY KEY REFERENCES tokens ON DELETE CASCADE, id TEXT NOT NULL UNIQUE, used_at INTEGER NOT NULL, address TEXT, release INTEGER, can TEXT);
  CREATE TABLE IF NOT EXISTS features_off (name TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS deeds (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL, session_id TEXT, session_title TEXT, text TEXT NOT NULL DEFAULT '');
  CREATE INDEX IF NOT EXISTS deeds_by_time ON deeds (at);
  CREATE INDEX IF NOT EXISTS deeds_by_session ON deeds (session_id, at);
  CREATE TABLE IF NOT EXISTS session_content (session_id TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE, rules INTEGER NOT NULL, up_to INTEGER NOT NULL, bytes INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS session_earlier (session_id TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE, first INTEGER NOT NULL, left_over INTEGER NOT NULL, is_full INTEGER NOT NULL DEFAULT 0);
  CREATE TRIGGER IF NOT EXISTS deeds_stay_as_written BEFORE UPDATE ON deeds BEGIN SELECT RAISE(ABORT, 'what was done is written down once, and not changed'); END;
`

/**
 * Whether the computer `h` still belongs to its owner, connected or not: they are in the team, and the login it uses
 * is good. That is one of its own, or `host_programs.login`, that of the Orca which runs there. What else is known
 * about the program on a computer is in that table, too: older servers can only add rows to `hosts` as it was.
 */
const IN_USE = `EXISTS (SELECT 1 FROM tokens t JOIN users person ON person.id = t.user_id
  WHERE person.left_at IS NULL AND (t.host_id = h.id OR t.hash = (SELECT login FROM host_programs WHERE host_id = h.id)))`

/** Whether the computer of the session `s` can connect again by itself. What an Orca signs in with is not known before it connects to a server that notes it. */
const MAY_RETURN = `EXISTS (SELECT 1 FROM hosts h JOIN users o ON o.id = h.user_id LEFT JOIN host_programs p ON p.host_id = h.id
  WHERE h.id = s.host_id AND o.left_at IS NULL AND (p.login IS NULL OR ${IN_USE}))`

/**
 * Whether anything of the session `s` is there. A program from before first says that its owner shares a session, and then
 * brings what was said, which can take several tries. Until then nobody is shown that there is one, and its computer
 * is not told that it is here.
 */
const HAS_CONTENT = 'EXISTS (SELECT 1 FROM items WHERE session_id = s.id)'
/**
 * What `session_earlier` says of the session `s`: that something was said before the first item that is here, and is still on its way, or did not
 * fit. It only counts while that item is the first one: a server from before does not know of it, and can have taken in all of the session since.
 */
const EARLIER = `(SELECT iif(e.is_full, 'full', 'coming') FROM session_earlier e WHERE e.session_id = s.id AND e.first = (SELECT min(seq) FROM items WHERE session_id = s.id))`
/** What was said first in the session `s` is not here yet. */
export const IS_COMING = `${EARLIER} IS 'coming'`
/** That a session is of none of the agents that are left out, by what their sessions are called. */
const OF_OTHERS = 'NOT EXISTS (SELECT 1 FROM json_each($without) WHERE s.source_id GLOB value)'
const namesOf = (kinds) => JSON.stringify(kinds.map((kind) => sourceIdOf({ kind }, '*')))

const SESSION = `
  SELECT s.id, s.owner_id AS ownerId, u.name AS owner, s.host_id AS hostId, s.source_id AS sourceId, s.title, s.project, s.remote, s.branch,
    s.commit_id AS "commit", s.version, s.visibility, s.role, s.state, s.lost, s.lost_at AS lostAt, s.mode, ${MAY_RETURN} AS mayReturn, s.no_key AS noKey, s.in_chat AS inChat, s.created_at AS createdAt, s.updated_at AS updatedAt, s.gist, ${EARLIER} AS earlier
  FROM sessions s JOIN users u ON u.id = s.owner_id`
/**
 * The session `s` is its owner's alone. It is from when the team could store sessions by itself; or whoever it was shared with has left; or a program
 * from before is just bringing it. It is on no list but its owner's, and nothing more of it is taken in.
 */
export const UNSHARED = `(s.visibility = 'private' OR (s.visibility = 'people' AND NOT EXISTS (SELECT 1 FROM grants WHERE session_id = s.id)))`
/**
 * Who may do what with the session `s`, said once for all of the server: what `who` is to it. Its owner; whoever may
 * write into it, as the whole team or as one of the chosen people; whoever may only read it; and nothing to everyone
 * else.
 * @param {string} who the id of a person, as SQL
 */
const roleOf = (who) => `(CASE
  WHEN s.owner_id = ${who} THEN 'owner'
  WHEN (s.visibility = 'team' AND s.role = 'edit') OR EXISTS (SELECT 1 FROM grants WHERE session_id = s.id AND user_id = ${who} AND role = 'edit') THEN 'edit'
  WHEN s.visibility = 'team' OR EXISTS (SELECT 1 FROM grants WHERE session_id = s.id AND user_id = ${who}) THEN 'view'
END)`
/** The sessions that `$me` may open. */
const VISIBLE = `${roleOf('$me')} IS NOT NULL`

const DAY = 86_400_000
/** How it is written down that somebody took another name; the one from before follows. */
export const RENAMED = '改了名字，原来叫'
/** For how long it is kept what people did. */
export const DEEDS_KEPT = 180 * DAY
/** What administrators do to the team and to what others have, as an older server wrote it into `log`. */
const MANAGING = 'manage'
/** What somebody does with what is theirs alone, as a bot of theirs. */
const OWN = 'own'
/**
 * Whether `$me` may read of the deed `d`: what somebody did with a bot of theirs, only they do, an administrator no more than
 * anybody else. Up to 0.2.0-beta.4 these were written down among what administrators do; they are told by how they begin, as
 * further on in such a line can stand what somebody has called a session.
 */
const MINE_TO_READ = `(d.user_id = $me OR NOT (d.kind = '${OWN}' OR (d.kind = '${MANAGING}' AND (d.text LIKE '把自己电脑上的一个会话接到了飞书群「%' OR d.text LIKE '把「%」接到了飞书群「%' OR d.text LIKE '把一个会话接到了飞书群「%' OR d.text LIKE '让机器人在飞书群「%'))))`
/** What `$me` may read of what is written down about a session: all of it, as long as they may open that session, and else not even that there is something. What administrators did does not say which session it was. */
const OPEN_TO_READ = `(d.session_id IS NULL OR d.kind IN ('${MANAGING}', '${OWN}') OR EXISTS (SELECT 1 FROM sessions s WHERE s.id = d.session_id AND ${VISIBLE}))`
/** The row `d` says what a session is called that is not here, or that nobody but its owner may open. */
const NAMES_UNSHARED = `(d.session_title IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.id = d.session_id AND NOT ${UNSHARED}))`
/** What the session of the row `d` is called now, where the row says what it was called: that can have been made of what its owner has taken back since. */
const CALLED_NOW = `iif(d.session_title IS NULL, NULL, coalesce((SELECT s.title FROM sessions s WHERE s.id = d.session_id), d.session_title))`
/** In these the name of the session can be among the words as well; in the others what looks like it is somebody's name. */
const SAYS_TITLE = [MANAGING, OWN]
/** So an administrator's deed was written down up to 0.2.0-beta.5, in `log` as well. */
const DELETED = { like: '删除了 % 的会话「%', title: /^删除了 .*? 的会话「([^]*)」$/ }
/** What somebody does with a session of someone else, as an older server wrote it into `visits`. */
const VISITS = ['view', 'message', 'takeover']
/** Its owner shares a session, or changes with whom; or that ends. */
const SHARING = 'share'
/** Somebody had a message go before others, moved it, changed it, or took it out of the queue. */
const QUEUEING = 'queue'
/** How many bytes an item is as it is stored. */
const BYTES = 'length(CAST(json AS BLOB))'
/** How many pages of the index of the search are put together at once. */
const PUT_TOGETHER = 200
/** So many numbers more than there are items to come are left free in front of a session: a program can find a few more of them once it reads its files again. */
const SPARE = 1_000
/** How many of the newest items are read again to say what a session is at. */
const GIST_ITEMS = 60
const NO_GIST = { preview: null, model: '', messages: 0, doing: null }
/** Of a session that nobody has open, as far as is known; of an agent that does not say whether it is, its computer says `unknown`. */
export const isOpen = (state) => state !== 'closed' && state !== 'unknown'
/** The same of the session `s`, as SQL. */
const IS_OPEN = `s.state NOT IN ('closed', 'unknown')`
/** Not `starting`: what was open when the session was closed does not go on by itself. */
const RUNNING = ['working', 'waiting']
/** Codes are read out, typed and put on command lines: letters and digits only. */
export const newCode = () => randomBytes(10).toString('hex')
export const hashOf = (secret) => createHash('sha256').update(secret).digest('hex')

export class Store {
  #db
  #statements = new Map()
  #isTogether = false
  /** What waits for the end of the step that is being written down. */
  #after = []
  #endings = createEndings((line) => console.error(line))
  /** What to ask SQLite for next so that no word of what was deleted is left, see `forgetWords`: 0 for nothing; below 0 to begin with. Before this start something may have been. */
  #toForget = -PUT_TOGETHER
  /** What lay by while an older server ran on this data. */
  #putBy

  constructor(file) {
    this.#db = new DatabaseSync(file)
    this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;')
    this.#db.exec(SCHEMA)
    this.#noteOlderLogins()
    this.#takeInOlderDeeds()
    this.#noteFormerNames()
    this.#addColumn('gist', 'TEXT')
    this.#renewGists()
    this.#addColumn('lost', 'INTEGER NOT NULL DEFAULT 0')
    this.#addColumn('env_missing', 'INTEGER NOT NULL DEFAULT 0') // servers from before wrote there whether passwords may be left in a session, and nothing reads it
    this.#addColumn('keeper_id', 'TEXT REFERENCES users') // who had the sessions of someone who left: servers from 0.1.0 to 0.2.0-beta.4 wrote that there, and nothing reads it
    this.#addColumn('lost_at', 'INTEGER')
    this.#addColumn('decision', 'INTEGER NOT NULL DEFAULT 0') // counts how often its owner decided who may open it
    this.#addColumn('mode', `TEXT NOT NULL DEFAULT ''`)
    this.#addColumn('in_chat', 'INTEGER NOT NULL DEFAULT 0')
    this.#addColumn('no_key', `TEXT NOT NULL DEFAULT ''`)
    this.#putBy = createPutBy({ all: (sql, ...params) => this.#all(sql, ...params), run: (sql, ...params) => this.#run(sql, ...params) })
    this.#putBack()
    this.#leaveOutFolders()
    this.#endSharingWithLeavers()
    this.#endWhatNobodyShared()
    this.#leaveOutOldTitles()
  }

  /** For a database from before there was one. */
  #addColumn(name, type) {
    if (this.#all('PRAGMA table_info(sessions)').some((column) => column.name === name)) return
    this.#db.exec(`ALTER TABLE sessions ADD COLUMN ${name} ${type}`)
  }

  /** Computers with an older program said of a repository in which folder of theirs it is: see `repositoryName`. */
  #leaveOutFolders() {
    for (const { remote } of this.#all(`SELECT DISTINCT remote FROM sessions WHERE remote != ''`)) {
      const name = repositoryName(remote)
      if (name !== remote) this.#run('UPDATE sessions SET remote = ? WHERE remote = ?', name, remote)
    }
  }

  /** An older server that ran on this database meanwhile changed sessions without their gists, or knew of none. */
  #renewGists() {
    this.#together(() => {
      const stale = this.#all(`
        SELECT id, (SELECT count(*) FROM items WHERE session_id = s.id) AS messages FROM sessions s
        WHERE json_extract(gist, '$.upTo') IS NOT (SELECT max(seq) FROM items WHERE session_id = s.id)
          OR coalesce(json_extract(gist, '$.messages'), 0) != messages`)
      for (const { id, messages } of stale) this.#renewGist(id, messages)
    })
  }

  /** What a session is at, from what is said in it now: nothing of what was noted before counts. */
  #renewGist(id, messages) {
    this.#run('UPDATE sessions SET gist = NULL WHERE id = ?', id)
    const { preview, model } = this.#updateGist(id)
    if (!(preview && model) && messages > GIST_ITEMS) this.#updateGist(id, { limit: messages })
  }

  /**
   * An older server could store sessions by itself, and open those to the whole team. Whenever an owner decides who may open
   * theirs, that is noted (`decided_at`), as every server has done: so of one without it nobody was asked. It is its owner's
   * alone. What becomes of these, and of others that nobody shares any more, `stored-before.mjs` says.
   */
  #endWhatNobodyShared() {
    this.#together(() => {
      this.#run(`UPDATE sessions SET visibility = 'private' WHERE visibility != 'private' AND decided_at IS NULL`)
      this.#run(`DELETE FROM grants WHERE session_id IN (SELECT s.id FROM sessions s WHERE ${UNSHARED})`)
      this.#run(`DELETE FROM sessions WHERE id IN (SELECT s.id FROM sessions s WHERE ${UNSHARED} AND NOT ${HAS_CONTENT})`) // it was begun to be brought, and nobody saw that
    })
  }

  /**
   * An older server let the names of sessions stand in what is written down after they were shared no longer. All data is copied before
   * they go. Where that does not work out they stay until the next start, and nobody reads them for that.
   */
  #leaveOutOldTitles() {
    const deeds = this.#namingRows(`${NAMES_UNSHARED} OR (d.kind = '${MANAGING}' AND d.text LIKE '${DELETED.like}')`)
    const lines = this.#all(`SELECT rowid AS id, text AS was FROM log WHERE text LIKE '${DELETED.like}'`).map(({ id, was }) => ({ id, was, text: withoutTitle(was) })).filter(({ was, text }) => was !== text)
    if (deeds.length + lines.length === 0) return
    try {
      console.error('操作记录里还写着一些不再共享的会话叫什么，要去掉。先把全部数据存一份，1 GB 大约半分钟，存完才能打开，先不要重启')
      const copy = copyBeside(this.file(), 'titles')
      this.#together(() => {
        this.#leaveOutTitles(deeds)
        for (const { id, text } of lines) this.#run('UPDATE log SET text = ? WHERE rowid = ?', text, id) // or it would be taken in once more
      })
      console.error(`操作记录里，不再共享的会话叫什么，去掉了；哪一行都没有删。去掉以前的全部数据在 ${copy}，确认不用了就把它删掉`)
    } catch (error) {
      console.error(`操作记录里，不再共享的会话叫什么，还没有去掉，下次启动再试：${error.message}`)
    }
  }

  /**
   * Before an older server runs on this data (`step-back.mjs`): it takes every session for one of Claude's, so those of
   * other agents are put by until this one starts again. Where that
   * does not work out, nothing of it is done.
   * @returns {number} how many sessions that is
   */
  stepBack() {
    return this.#together(() => {
      const others = this.#all(`SELECT id, source_id AS sourceId FROM sessions WHERE source_id GLOB '*:*'`).filter(({ sourceId }) => !isClaude(sourceOf(sourceId).agent))
      this.#putBy.putBy(others.map(({ id }) => id))
      return others.length
    })
  }

  /** What was put by is here again as it was: who may see it, and what each found by its words. */
  #putBack() {
    const isInTheWay = ({ id, owner_id: ownerId, source_id: sourceId }) => this.#get('SELECT 1 FROM sessions WHERE id = ? OR (owner_id = ? AND source_id = ?)', id, ownerId, sourceId) !== undefined
    const added = (seq, item) => this.#run('INSERT INTO words (rowid, text) VALUES (?, ?)', seq, indexedText(item))
    try {
      this.#together(() => this.#putBy.putBack({ added, isInTheWay, log: (line) => console.error(line) }))
    } catch (error) {
      throw new Error(`退回旧版本以前收起来的会话放不回来，它们还好好地收在里面：${error.message}`, { cause: error })
    }
  }

  /**
   * What others shared with just them is over for whoever leaves, and does not come back with them: its owner shares
   * it again, or not. Whoever left while the server was an older one still has it until this one starts.
   */
  #endSharingWithLeavers() {
    this.#run('DELETE FROM grants WHERE user_id IN (SELECT id FROM users WHERE left_at IS NOT NULL)')
  }

  close() {
    this.#endings.stop()
    this.#db.close()
  }

  /** The file that all of this is in; '' where it is in none. */
  file() {
    return this.#get(`SELECT file FROM pragma_database_list WHERE name = 'main'`).file ?? ''
  }

  #prepared(sql) {
    if (!this.#statements.has(sql)) this.#statements.set(sql, this.#db.prepare(sql))
    return this.#statements.get(sql)
  }

  #get(sql, ...params) {
    return this.#prepared(sql).get(...params)
  }

  #all(sql, ...params) {
    return this.#prepared(sql).all(...params)
  }

  #run(sql, ...params) {
    return this.#prepared(sql).run(...params)
  }

  /** The row that a statement gives back of what it changed. Not `#get`: that stops at the row, and does not notice when the change cannot be written. */
  #take(sql, ...params) {
    return this.#all(sql, ...params)[0]
  }

  /**
   * For a block that keeps something of its own: its tables are said, and what is asked of them stands, in a file of that
   * block. They are in the same database file, so that one copy of it has everything.
   * @param {string} schema with `IF NOT EXISTS`: it is said each time that the server starts
   */
  tables(schema) {
    this.#db.exec(schema)
    return {
      get: (sql, ...params) => this.#get(sql, ...params),
      all: (sql, ...params) => this.#all(sql, ...params),
      run: (sql, ...params) => this.#run(sql, ...params),
      together: (work) => this.#together(work)
    }
  }

  /** For what several parts write down as one step: all of it is there or nothing, and nobody hears of it before it is. */
  inOneStep(work) {
    return this.#together(work)
  }

  /** What is to be told of something, or done because of it, once that is surely written down, each by itself: see `endings.mjs`; at once, where it is no part of a step. */
  afterwards(work) {
    if (this.#isTogether) this.#after.push(work)
    else work()
  }

  /** All of it or nothing. What is done together can be a part of something larger. */
  #together(work) {
    if (this.#isTogether) return work()
    this.#db.exec('BEGIN IMMEDIATE')
    this.#isTogether = true
    let result
    try {
      result = work()
      this.#db.exec('COMMIT')
    } catch (error) {
      this.#after = []
      try {
        this.#db.exec('ROLLBACK')
      } catch {
        // SQLite has undone it by itself, as it does when the disk is full: why it failed is what counts.
      }
      throw error
    } finally {
      this.#isTogether = false
    }
    for (const one of this.#after.splice(0)) this.#endings.carryOut(one)
    return result
  }

  // People and logins

  hasUsers() {
    return this.#get('SELECT 1 FROM users LIMIT 1') !== undefined
  }

  addUser(name, isAdmin) {
    const id = randomUUID()
    this.#run('INSERT INTO users (id, name, is_admin, created_at) VALUES (?, ?, ?, ?)', id, name, isAdmin ? 1 : 0, Date.now())
    return id
  }

  renameUser(userId, name) {
    this.inOneStep(() => {
      this.#run('INSERT INTO former_names SELECT name, id FROM users WHERE id = ? ON CONFLICT DO NOTHING', userId)
      this.#run('UPDATE users SET name = ? WHERE id = ?', name, userId)
    })
  }

  /** Until 0.2.0-beta.5 it stood only among what people did, for as long as that is kept. */
  #noteFormerNames() {
    const begins = `${RENAMED} `
    this.#run('INSERT INTO former_names SELECT substr(text, ?), user_id FROM deeds WHERE substr(text, 1, ?) = ? ON CONFLICT DO NOTHING', begins.length + 1, begins.length, begins)
  }

  /**
   * Whose name this is; where it is nobody's, who had it before: a computer of theirs that lost its login still asks for them by it.
   * Also one that only looks the same: some are from before names were cleaned.
   */
  findUserByName(name) {
    const users = this.#all('SELECT id, name, left_at AS leftAt FROM users')
    const isSame = (user) => cleanName(user.name) === cleanName(name)
    const before = () => this.#all('SELECT name, user_id AS id FROM former_names').find(isSame)
    return users.find((user) => user.name === name) ?? users.find(isSame) ?? users.find(({ id }) => id === before()?.id)
  }

  /** Everyone who is still in the team. */
  listUsers() {
    return this.#all('SELECT id, name FROM users WHERE left_at IS NULL ORDER BY name')
  }

  /** The same people, with what all of them may know of each other besides the name. */
  listMembers() {
    return this.#all('SELECT id, name, is_admin AS isAdmin FROM users WHERE left_at IS NULL ORDER BY name').map((person) => ({ ...person, isAdmin: person.isAdmin === 1 }))
  }

  /** Someone who is in the team or was. */
  findUser(id) {
    return this.#get('SELECT id, name, left_at AS leftAt FROM users WHERE id = ?', id)
  }

  /** Everybody who is in the team or was, for administrators. */
  overview() {
    return this.#all('SELECT id, name, is_admin AS isAdmin, left_at AS leftAt FROM users ORDER BY left_at IS NOT NULL, name').map((person) => ({ ...person, isAdmin: person.isAdmin === 1 }))
  }

  /** Someone left: their logins end (`whoHas` still knows whose they were, to say why), and so does every code that makes a new one; what others only let them open is not theirs to open any more. What they shared themselves, `leaving.mjs` sees to in the same step. */
  removeUser(userId) {
    this.#together(() => {
      const sharedWithThem = this.#all('SELECT session_id AS id FROM grants WHERE user_id = ?', userId)
      this.#run('UPDATE users SET left_at = ? WHERE id = ?', Date.now(), userId)
      this.#endSharingWithLeavers()
      for (const session of sharedWithThem) if (!this.isShared(session)) this.#leaveOutTitlesOf(session)
      this.#run('DELETE FROM codes WHERE user_id = ?', userId)
    })
  }

  /** Someone who left is in the team again, at first without being an administrator; `signOutEverywhere` first, or their old logins work again, too. */
  comeBack(userId) {
    this.#run('UPDATE users SET left_at = NULL, is_admin = 0 WHERE id = ?', userId)
  }

  setAdmin(userId, isAdmin) {
    this.#run('UPDATE users SET is_admin = ? WHERE id = ?', isAdmin ? 1 : 0, userId)
  }

  /**
   * @param {'app' | 'host'} kind what the token may be used for
   * @param {string | null} hostId the one computer that a `host` token is for
   * @param {string} [token] what whoever joins has made up and written down before they asked, see `members.join`
   */
  addToken(userId, kind, hostId = null, token = `ots_${randomBytes(32).toString('base64url')}`) {
    this.#run('INSERT INTO tokens VALUES (?, ?, ?, ?, ?)', hashOf(token), userId, kind, hostId, Date.now())
    this.#run('INSERT INTO logins (hash, id, used_at) VALUES (?, ?, ?)', hashOf(token), randomUUID(), now())
    return token
  }

  /** Whose login this is. With `hasLeft` it is good for nothing any more. */
  whoHas(token) {
    const user = this.#get('SELECT u.id, u.name, u.is_admin AS isAdmin, u.left_at AS leftAt, t.kind, t.host_id AS hostId FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.hash = ?', hashOf(token))
    if (!user) return undefined
    const { leftAt, isAdmin, ...rest } = user
    return { ...rest, isAdmin: isAdmin === 1, hasLeft: leftAt !== null }
  }

  dropToken(token) {
    this.#run('DELETE FROM tokens WHERE hash = ?', hashOf(token))
  }

  /** Ends every sign-in of a person, on computers too, and every code that could make a new one. */
  signOutEverywhere(userId) {
    this.#run('DELETE FROM tokens WHERE user_id = ?', userId)
    this.#run('DELETE FROM codes WHERE user_id = ?', userId)
  }

  /** @param {'invite' | 'relogin' | 'host'} kind */
  addCode(kind, userId, lifetime) {
    const code = newCode()
    this.#run('DELETE FROM codes WHERE expires_at < ?', Date.now())
    this.#run('INSERT INTO codes VALUES (?, ?, ?, ?)', hashOf(code), kind, userId, Date.now() + lifetime)
    return code
  }

  findCode(kind, code) {
    return this.#get('SELECT user_id AS userId FROM codes WHERE hash = ? AND kind = ? AND expires_at >= ?', hashOf(code), kind, Date.now())
  }

  /** A code works once. */
  useCode(kind, code) {
    return this.#take('DELETE FROM codes WHERE hash = ? AND kind = ? AND expires_at >= ? RETURNING user_id AS userId', hashOf(code), kind, Date.now())
  }

  // What is known of each login besides whose it is, in `logins`: older servers add rows to `tokens` as it was.

  /** A login that an older server made, or one from before this was noted, counts as used now. */
  #noteOlderLogins() {
    this.#run('INSERT INTO logins (hash, id, used_at) SELECT hash, lower(hex(randomblob(16))), ? FROM tokens WHERE hash NOT IN (SELECT hash FROM logins)', now())
  }

  /** @returns {{ id: string, at: number, address: string | null, release: number | null, can: string | null } | undefined} what was noted when this login was used last */
  lastUseOf(token) {
    return this.#get('SELECT id, used_at AS at, address, release, can FROM logins WHERE hash = ?', hashOf(token))
  }

  /** @param {{ at: number, address: string | null, release: number | null, can: string | null }} use from where, and what the program says about itself */
  noteUse(token, { at, address, release, can }) {
    this.#run('UPDATE logins SET used_at = ?, address = ?, release = ?, can = ? WHERE hash = ?', at, address, release, can, hashOf(token))
  }

  /** A person's logins, the one that was used last first. `computer`: the name of the one it is used on, once a program has connected from there. */
  loginsOf(userId) {
    return this.#all(`
      SELECT l.id, t.kind, t.created_at AS createdAt, l.used_at AS usedAt, l.address, l.release, l.can,
        (SELECT h.name FROM hosts h LEFT JOIN host_programs p ON p.host_id = h.id WHERE h.id = t.host_id OR p.login = t.hash LIMIT 1) AS computer
      FROM tokens t JOIN logins l ON l.hash = t.hash WHERE t.user_id = ? ORDER BY l.used_at DESC, t.rowid DESC`, userId)
  }

  /**
   * The oldest release of the plugin, or of the program for other computers, that anybody in the team is signed in
   * with, and who is. 0: one from before they said which release they are.
   * @returns {{ release: number, names: string[] } | undefined} nothing while nobody is signed in
   */
  oldestRelease() {
    const { release, names } = this.#get(`
      WITH used AS (SELECT coalesce(l.release, 0) AS release, u.name FROM tokens t JOIN users u ON u.id = t.user_id LEFT JOIN logins l ON l.hash = t.hash WHERE u.left_at IS NULL)
      SELECT min(release) AS release, (SELECT json_group_array(DISTINCT name) FROM used WHERE release = (SELECT min(release) FROM used)) AS names FROM used`)
    return release === null ? undefined : { release, names: JSON.parse(names).sort() }
  }

  /** Ends one login of this person. @returns {{ kind: string, hostIds: string[] } | undefined} nothing if they have no such login */
  endLogin(userId, id) {
    return this.#endLogins('t.user_id = ? AND l.id = ?', userId, id)[0]
  }

  /** Ends the logins that nobody used since then. @returns the same of each */
  endLoginsUnusedSince(time) {
    return this.#endLogins('l.used_at < ?', time)
  }

  /**
   * Ends the logins that `which` is true for.
   * @returns {{ kind: string, hostIds: string[] }[]} of each, what it was for, and the computers whose programs signed in with it last
   */
  #endLogins(which, ...params) {
    return this.#together(() => {
      const over = this.#all(`
        SELECT t.hash, t.kind, (SELECT json_group_array(host_id) FROM host_programs WHERE login = t.hash) AS hostIds
        FROM tokens t JOIN logins l ON l.hash = t.hash WHERE ${which}`, ...params)
      for (const { hash } of over) this.#run('DELETE FROM tokens WHERE hash = ?', hash)
      return over.map(({ kind, hostIds }) => ({ kind, hostIds: JSON.parse(hostIds) }))
    })
  }

  // What whoever runs the server turned off

  /** @returns {string[]} the names of the blocks that are turned off; a newer server may have known more of them */
  featuresOff() {
    return this.#all('SELECT name FROM features_off').map(({ name }) => name)
  }

  turnFeature(name, on) {
    if (on) this.#run('DELETE FROM features_off WHERE name = ?', name)
    else this.#run('INSERT INTO features_off (name) VALUES (?) ON CONFLICT DO NOTHING', name)
  }

  // Computers

  /**
   * A system account is one person's at a time, and it is one computer for each who ever had it.
   * @param {{ id: string | null, sameAccount?: string[], userId: string, name: string, place: string }} host `id`: what
   *   it was called before. `sameAccount`: the ids by which its system account is known, also those of other people;
   *   they learn who has it now
   */
  saveHost({ id, sameAccount = [], userId, name, place }) {
    const account = JSON.stringify(sameAccount)
    return this.#together(() => {
      const known = this.#get('SELECT id FROM hosts WHERE id = ? AND user_id = ?', id, userId)
        ?? this.#get('SELECT h.id FROM hosts h JOIN host_programs p ON p.host_id = h.id WHERE h.user_id = ? AND p.taken_by IN (SELECT value FROM json_each(?))', userId, account)
      const hostId = known?.id ?? randomUUID()
      this.#run('INSERT INTO hosts VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, place = excluded.place', hostId, userId, name, place)
      this.#run(`
        INSERT INTO host_programs (host_id, taken_by) SELECT h.id, ? FROM hosts h LEFT JOIN host_programs p ON p.host_id = h.id, json_each(?) known
        WHERE known.value IN (h.id, p.taken_by) AND h.user_id != ? AND NOT ${IN_USE}
        ON CONFLICT (host_id) DO UPDATE SET taken_by = excluded.taken_by`, hostId, account, userId)
      this.#run('UPDATE host_programs SET taken_by = NULL WHERE host_id = ?', hostId)
      return hostId
    })
  }

  /** Somebody else who has one of these computers. @returns {{ owner: string, place: string } | undefined} */
  otherWhoUses(hostIds, userId) {
    return this.#get(`SELECT u.name AS owner, h.place FROM hosts h JOIN users u ON u.id = h.user_id
      WHERE h.id IN (SELECT value FROM json_each(?)) AND h.user_id != ? AND ${IN_USE} LIMIT 1`, JSON.stringify(hostIds), userId)
  }

  /** What the program that connects from a computer now signs in with, and which one it is; older ones do not say. */
  noteProgram(hostId, { token, version = null }) {
    this.#run('INSERT INTO host_programs (host_id, login, version) VALUES (?, ?, ?) ON CONFLICT (host_id) DO UPDATE SET login = excluded.login, version = excluded.version', hostId, hashOf(token), version)
  }

  /** The computers whose program signed in with this when it connected last. */
  hostsWith(token) {
    return this.#all('SELECT host_id AS id FROM host_programs WHERE login = ?', hashOf(token)).map(({ id }) => id)
  }

  /**
   * Every time a computer is connected it gets a new login. Those from before the newest one that is used now are over,
   * unless they are used as well: a new program can still fail, and then the old one goes on.
   * @param {string[]} used the logins of the programs that are connected
   */
  endOldLogins(hostId, used) {
    const hashes = JSON.stringify(used.map(hashOf))
    this.#run(`DELETE FROM tokens WHERE host_id = ? AND hash NOT IN (SELECT value FROM json_each(?))
      AND rowid < (SELECT max(rowid) FROM tokens WHERE hash IN (SELECT value FROM json_each(?)))`, hostId, hashes, hashes)
  }

  /** The login that a computer uses ends with it. */
  removeHost(hostId) {
    this.#run('DELETE FROM tokens WHERE host_id = ?', hostId)
    this.#run('DELETE FROM hosts WHERE id = ?', hostId)
  }

  /** `usedBy`: somebody else who has the same system account now. `joinedAt`: when the login was made that its program came with last. */
  hostsOf(userId) {
    return this.#all(`
      SELECT own.id, own.name, own.place, p.version, (SELECT created_at FROM tokens WHERE hash = p.login) AS joinedAt, (SELECT u.name FROM hosts h JOIN users u ON u.id = h.user_id WHERE h.id = p.taken_by AND ${IN_USE}) AS usedBy
      FROM hosts own LEFT JOIN host_programs p ON p.host_id = own.id WHERE own.user_id = ? ORDER BY own.name`, userId)
  }

  ownerOfHost(hostId) {
    return this.#get('SELECT user_id AS userId FROM hosts WHERE id = ?', hostId)?.userId
  }

  nameOfHost(hostId) {
    return this.#get('SELECT name FROM hosts WHERE id = ?', hostId)?.name
  }

  /**
   * The computer is gone: what it said last about its open sessions stays, but nobody knows whether it is still so.
   * When that was found is noted with it, and only counts while the session is `lost`.
   * @param {string} [hostId] every computer without one
   * @returns the sessions this is news for
   */
  loseSessions(hostId = null) {
    const which = `${IS_OPEN} AND NOT s.lost AND s.host_id = coalesce(?, s.host_id)`
    const open = this.#sessions(`WHERE ${which}`, hostId)
    this.#run(`UPDATE sessions AS s SET lost = 1, lost_at = ? WHERE ${which}`, now(), hostId)
    return open
  }

  /** The computer is back, and did not say anything about these: they are not open there any more, or it cannot tell. @returns them */
  closeLostSessions(hostId) {
    const lost = this.#sessions('WHERE s.host_id = ? AND s.lost', hostId)
    for (const { id, sourceId } of lost) this.#run('UPDATE sessions SET state = ?, lost = 0 WHERE id = ?', isClaude(sourceOf(sourceId).agent) ? 'closed' : 'unknown', id)
    return lost
  }

  // Sessions

  /**
   * Adds a session that its owner shares. A known one stays as it is: who may open it, which computer counts for it, and what that said about it.
   * @param {{ shared: boolean }} how whether their owner is sharing it just now; otherwise it has to be shared already
   * @returns {string | null} its id; null if it is not shared: then nothing is noted of it
   */
  saveSession(ownerId, about, { shared }) {
    if (!shared && !this.isShared(this.findSession(ownerId, about.sourceId))) return null
    const now = Date.now()
    return this.#take(`
      INSERT INTO sessions (id, owner_id, host_id, source_id, title, project, remote, branch, commit_id, version, visibility, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'private', ?, ?)
      ON CONFLICT (owner_id, source_id) DO UPDATE SET source_id = excluded.source_id
      RETURNING id`,
    randomUUID(), ownerId, about.hostId, about.sourceId, about.title, about.project, about.remote, about.branch, about.commit, about.version, now, now).id
  }

  /**
   * Everything about a session that is shared now, at once.
   * @param {{ content: { items: object[], currentFrom: number, earlier?: number, check?: Function } | null, access: object }} how without `content`, what is here stays; `check` and `earlier` as for `replaceItems`
   * @returns its id
   */
  shareSession(ownerId, about, { content, access }) {
    return this.#together(() => {
      const id = this.saveSession(ownerId, about, { shared: true })
      if (content) {
        this.replaceItems(id, content.items, content.currentFrom, about, content.check, content.earlier)
        this.setState(id, about)
        this.setVersion(id, about)
      }
      this.setAccess(id, access)
      return id
    })
  }

  /** Whether anybody but its owner may open it. @param {{ id: string } | undefined} session */
  isShared(session) {
    return session !== undefined && this.#get(`SELECT 1 FROM sessions s WHERE s.id = ? AND NOT ${UNSHARED}`, session.id) !== undefined
  }

  /**
   * The conversation goes on in another file of its owner: it stays the same session for everyone. Which file that is,
   * is for the computer that counts for the session to say. Not if that file is a session already.
   * @param {{ project: string, remote: string }} [place] what it is about there: a session whose folder is gone goes on in another one
   */
  continueAs(sharedId, sourceId, place) {
    this.#together(() => {
      const session = this.#get('SELECT owner_id AS ownerId FROM sessions WHERE id = ?', sharedId)
      if (!session || this.#get('SELECT 1 FROM sessions WHERE owner_id = ? AND source_id = ?', session.ownerId, sourceId)) return
      this.#run('UPDATE sessions SET source_id = ? WHERE id = ?', sourceId, sharedId)
      if (place) this.#run('UPDATE sessions SET project = ?, remote = ? WHERE id = ?', place.project, place.remote, sharedId)
    })
  }

  getSession(id) {
    return this.#sessions('WHERE s.id = ?', id)[0]
  }

  /** Those that a computer counts for. */
  sessionsOn(hostId) {
    return this.#sessions('WHERE s.host_id = ?', hostId)
  }

  /** One of this person's own, by what it is called on their computer. */
  findSession(ownerId, sourceId) {
    return this.#sessions('WHERE s.owner_id = ? AND s.source_id = ?', ownerId, sourceId)[0]
  }

  /**
   * What an agent is doing is only news while it runs, whatever ended it, and `mode`, whether it asks its owner first in
   * Claude Code's own word, while it is open: '' where its computer does not say. A lost session counts as closed for
   * everyone who does not know what `lastState` is: what it was at when its computer was last heard of; `lostAt` is
   * when that one was found gone, unless an older server found it. Nobody waits for that computer once it is given
   * up: `disconnected` by its owner, or with a login that has ended. Until it is connected anew nothing reaches it,
   * whatever the session was at. `earlier`: `coming`, not all that
   * was said before is here yet; `full`, it is not, as there was no more room for it.
   */
  #sessions(which, ...params) {
    return this.#all(`${SESSION} ${which}`, ...params).map(({ gist, lost, lostAt, mayReturn, inChat, state: said, mode, noKey, earlier, ...session }) => {
      const { doing, upTo, behind, ...rest } = gist ? JSON.parse(gist) : NO_GIST
      const state = lost ? 'closed' : said
      return { ...session, state, mode: state === 'closed' ? '' : mode, noKey: state === 'closed' || inChat === 1 ? '' : noKey, inChat: inChat === 1 && !lost, ...(mayReturn ? lost && { lastState: said, ...(lostAt && { lostAt }) } : { disconnected: true }), ...rest, doing: RUNNING.includes(state) ? doing : null, ...(earlier && { earlier }) }
    })
  }

  /**
   * Sessions, the last used first.
   * @param {{ me: string, ownerId?: string, project?: string, agent?: string, running?: boolean, shared?: boolean, search?: string, called?: string[], among?: string[], withoutAgents?: string[], limit: number }} wanted
   *   `shared` leaves out those that only their owner may open; `withoutAgents`: the kinds whose sessions are left out;
   *   `agent`: the one kind whose sessions they are, which of Claude's says nothing, as their names say no kind;
   *   `among`: only of these; `called`: with `search`, these are found as well
   */
  listSessions({ me, ownerId, project, agent, running, shared, search, called = [], among, withoutAgents = [], limit }) {
    const params = { $limit: limit, $me: me }
    const conditions = [HAS_CONTENT, VISIBLE]
    const only = (condition, values) => {
      conditions.push(condition)
      Object.assign(params, values)
    }
    if (withoutAgents.length > 0) only(OF_OTHERS, { $without: namesOf(withoutAgents) })
    if (ownerId) only('s.owner_id = $owner', { $owner: ownerId })
    if (project) only('s.project = $project', { $project: project })
    if (agent) only('s.source_id GLOB $agents', { $agents: sourceIdOf({ kind: agent }, '*') })
    if (running) only(`${IS_OPEN} AND NOT s.lost`)
    if (shared) only(`NOT ${UNSHARED}`)
    if (among) only('s.id IN (SELECT value FROM json_each($among))', { $among: JSON.stringify(among) })
    if (search) {
      const words = matchFor(search)
      const said = words && ' OR s.id IN (SELECT i.session_id FROM words JOIN items i ON i.seq = words.rowid WHERE words MATCH $words)'
      const named = called.length > 0 ? ' OR s.id IN (SELECT value FROM json_each($called))' : ''
      only(`(s.title LIKE $title ESCAPE '\\'${said}${named})`, { $title: `%${search.replace(/[\\%_]/g, '\\$&')}%`, ...(words && { $words: words }), ...(named && { $called: JSON.stringify(called) }) })
    }
    return this.#sessions(`WHERE ${conditions.join(' AND ')} ORDER BY s.updated_at DESC LIMIT $limit`, params)
  }

  /**
   * The newest item of each of these sessions that contains the words. For all at once: SQLite goes through
   * everything with the words that there is, whoever it belongs to, to find those of one session.
   * @returns {Map<string, object>} by session id
   */
  findItems(sessionIds, search) {
    const words = matchFor(search)
    if (!words) return new Map()
    const found = this.#all(`
      SELECT i.session_id AS sessionId, i.json FROM items i WHERE i.seq IN (
        SELECT max(i.seq) FROM words CROSS JOIN items i ON i.seq = words.rowid
        WHERE words MATCH ? AND i.session_id IN (SELECT value FROM json_each(?)) GROUP BY i.session_id)`, words, JSON.stringify(sessionIds))
    return new Map(found.map(({ sessionId, json }) => [sessionId, JSON.parse(json)]))
  }

  /** @param {string[]} [withoutAgents] as for `listSessions` */
  projectsFor(userId, withoutAgents = []) {
    return this.#all(`SELECT DISTINCT s.project FROM sessions s WHERE ${VISIBLE} AND ${HAS_CONTENT} AND ${OF_OTHERS} ORDER BY s.project`, { $me: userId, $without: namesOf(withoutAgents) }).map(({ project }) => project)
  }

  /** @returns {'owner' | 'edit' | 'view' | null} */
  roleOf(userId, { id }) {
    return this.#get(`SELECT ${roleOf('$me')} AS role FROM sessions s WHERE s.id = $id`, { $me: userId, $id: id })?.role ?? null
  }

  /** Of all sessions that this person may open, what they are called. @returns {{ id: string, ownerId: string, sourceId: string }[]} */
  namesFor(userId) {
    return this.#all(`SELECT s.id, s.owner_id AS ownerId, s.source_id AS sourceId FROM sessions s WHERE ${VISIBLE}`, { $me: userId })
  }

  /** Everyone in the team who may open a session, its owner included. */
  audienceOf({ id }) {
    return this.#all(`SELECT u.id FROM sessions s JOIN users u ON u.left_at IS NULL AND ${roleOf('u.id')} IS NOT NULL WHERE s.id = ?`, id).map((person) => person.id)
  }

  grantsOf(sessionId) {
    return this.#all('SELECT g.user_id AS userId, u.name, g.role FROM grants g JOIN users u ON u.id = g.user_id WHERE g.session_id = ? ORDER BY u.name', sessionId)
  }

  /** How often its owner has decided who may open it: another number each time that they do. */
  decisionOf(sessionId) {
    return this.#get('SELECT decision FROM sessions WHERE id = ?', sessionId)?.decision
  }

  /** Who may open a session besides its owner and what each may do there, as it is written down when that changes; '' for nobody. */
  #sharedWith(id) {
    const { visibility, role } = this.#get('SELECT visibility, role FROM sessions WHERE id = ?', id)
    // Of the whole team, some can be let write as well.
    const chosen = this.grantsOf(id)
    const all = visibility === 'team' ? [{ name: '全团队', role }, ...(role === 'edit' ? [] : chosen.filter((one) => one.role === 'edit'))] : chosen
    return all.map((one) => `${one.name}（${one.role === 'edit' ? '能看、能发话' : '能看'}）`).join('、')
  }

  /**
   * What its owner decides. It is written down in the same step, so that it can be told later since when a session was
   * open to whom; not when nothing changes with it.
   * @param {{ visibility: 'private' | 'people' | 'team', role: 'view' | 'edit', grants: { userId: string, role: 'view' | 'edit' }[] }} access
   */
  setAccess(sessionId, { visibility, role, grants }) {
    this.#together(() => {
      const before = this.#sharedWith(sessionId)
      this.#run('UPDATE sessions SET visibility = ?, role = ?, decided_at = ?, decision = decision + 1 WHERE id = ?', visibility, role, Date.now(), sessionId)
      this.#run('DELETE FROM grants WHERE session_id = ?', sessionId)
      for (const grant of grants) this.#run('INSERT INTO grants VALUES (?, ?, ?)', sessionId, grant.userId, grant.role)
      const now = this.#sharedWith(sessionId)
      if (now === before) return
      const session = this.getSession(sessionId)
      this.#noteSharing(session.ownerId, session, now ? `共享给 ${now}` : '停止共享', before)
    })
  }

  /**
   * @param {{ inChat?: boolean, noKey?: string }} about `noKey`: why no words can be typed there, see `whyOnlyEnter` in host/send-key.mjs.
   *   `inChat`: it is open in one of Orca's chats; older programs say that only of agents into whose sessions words get nowhere else.
   *   `isRenamed`: its computer knows that it got another name; without that, a title that has something else in the place of a password is taken for the same one
   */
  setState(sessionId, { state, mode = '', title: said, branch, commit, inChat = false, noKey = '', isRenamed = false }) {
    const { title } = this.#get('SELECT title FROM sessions WHERE id = ?', sessionId)
    this.#run('UPDATE sessions SET state = ?, lost = 0, mode = ?, no_key = ?, title = ?, branch = ?, commit_id = ?, in_chat = ? WHERE id = ?', state, mode, noKey, !isRenamed && isFilledIn(said, title) ? title : said, branch, commit, inChat ? 1 : 0, sessionId)
  }

  /** See `gistFailed`. */
  noteFailure(sessionId, said) {
    const { gist } = this.#get('SELECT gist FROM sessions WHERE id = ?', sessionId)
    this.#saveGist(sessionId, gistFailed(gist ? JSON.parse(gist) : NO_GIST, said))
  }

  /** Which version of its agent the computer that counts has; a copy of one of Claude's says the same. */
  setVersion(sessionId, { version }) {
    this.#run('UPDATE sessions SET version = ? WHERE id = ?', version, sessionId)
  }

  /** What their computers hear that is here of a person: they keep that up to date, and so nothing that is not shared is among it. */
  sourcesOf(ownerId) {
    return this.#all(`SELECT s.id AS sharedId, s.source_id AS sourceId FROM sessions s WHERE s.owner_id = ? AND NOT ${UNSHARED} AND ${HAS_CONTENT}`, ownerId)
  }

  /**
   * @param {{ by?: string, why?: string }} [how] `by` whom, if not by its owner, and `why`: that is written down if it was shared
   */
  deleteSession(session, { by = session.ownerId, why = '停止共享，从服务器删除' } = {}) {
    const { id } = session
    this.#together(() => {
      const before = this.#sharedWith(id)
      if (before) this.#noteSharing(by, session, why, before)
      this.#run('DELETE FROM items WHERE session_id = ?', id)
      this.#run('DELETE FROM sessions WHERE id = ?', id)
      this.#leaveOutTitlesOf(session)
    })
    this.#toForget = -PUT_TOGETHER
  }

  /** All that is here of a person. */
  sessionsOf(ownerId) {
    return this.#sessions('WHERE s.owner_id = ?', ownerId)
  }

  // Conversations

  /**
   * All of a conversation, in the place of what is here. Up to where it is the same conversation, every item keeps
   * its `seq`: whoever reads an older part asks for what is before the one they have, and goes on from there.
   * @param {object[]} said oldest first; those before `currentFrom` are from before the last compaction
   * @param {{ hostId?: string, state?: string, sourceId?: string, behind?: number } | null} from the computer that brings it:
   *   with `hostId`, it counts from now on, see `countsFrom`. `behind`: see `gistOf`
   * @param {(bytes: { session: number, person: number }) => void} [check] throws if that is more than may be kept: then nothing is
   * @param {number} [earlier] so many items were said before these, and come later, see `addEarlier`
   */
  replaceItems(sessionId, said, currentFrom, from = null, check = () => {}, earlier = 0) {
    this.#together(() => {
      if (from?.hostId) this.countsFrom(sessionId, from)
      const items = this.#asTheyWere(sessionId, said)
      const here = this.#all('SELECT seq, id FROM items WHERE session_id = ? ORDER BY seq', sessionId)
      const other = items.findIndex((item, at) => item.id !== here[at]?.id)
      const same = other === -1 ? items.length : other
      this.#run('DELETE FROM items WHERE session_id = ? AND seq > ?', sessionId, here[same - 1]?.seq ?? 0)
      const begins = earlier > 0 && same === 0 ? this.#lastNumber() + earlier + SPARE : null
      const bytes = items.reduce((sum, item, at) => sum + (at < same ? this.#putItem(here[at].seq, item, at >= currentFrom) : this.#addItem(sessionId, item, at >= currentFrom, at === 0 ? begins : null)), 0)
      this.#noteUse(sessionId, items.at(-1))
      this.#saveGist(sessionId, gistOf(items, { currentFrom, behind: from?.behind }))
      this.#noteContent(sessionId, bytes)
      this.#noteEarlier(sessionId, earlier)
      check(this.#sizes(sessionId))
    })
  }

  /** The highest number that any item has, or had. */
  #lastNumber() {
    return this.#get(`SELECT max(coalesce((SELECT max(seq) FROM items), 0), coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'items'), 0)) AS seq`).seq
  }

  /** What a computer goes on from that brings only what is not here. `currentFrom`: where the part since the last compaction starts */
  itemNames(sessionId) {
    const all = this.#all('SELECT id, current FROM items WHERE session_id = ? ORDER BY seq', sessionId)
    const at = all.findIndex(({ current }) => current === 1)
    return { ids: all.map(({ id }) => id), currentFrom: at === -1 ? all.length : at, isComing: this.getSession(sessionId)?.earlier === 'coming' }
  }

  /**
   * What was said right before the first item that is here, a piece at a time, the newest one first. Nothing else of the session changes with it.
   * @param {{ before: string, items: object[], currentFrom: number, left: number }} piece `before`: which item it goes in front of. `left`: how many more are to come
   * @returns {{ first: string }} what the first item is by now: where that is not the first one of this piece, that one belongs elsewhere, or was here already, and nothing was added
   */
  addEarlier(sessionId, { before, items, currentFrom, left }, check = () => {}) {
    return this.#together(() => {
      const first = this.#get('SELECT seq, id, current FROM items WHERE session_id = ? ORDER BY seq LIMIT 1', sessionId)
      const from = (first?.seq ?? 0) - items.length
      if (from < 1) throw outOfSync()
      if (first.id !== before) return { first: first.id }
      if (this.#get('SELECT 1 FROM items WHERE seq >= ? AND seq < ? LIMIT 1', from, first.seq)) throw outOfSync()
      // After a compaction that this piece does not know of yet, nothing before it is what the agent has in mind.
      const bytes = items.reduce((sum, item, at) => sum + this.#addItem(sessionId, item, first.current === 1 && at >= currentFrom, from + at), 0)
      this.#noteMoreContent(sessionId, bytes)
      this.#noteEarlier(sessionId, left)
      check(this.#sizes(sessionId))
      const { gist } = this.#get('SELECT gist FROM sessions WHERE id = ?', sessionId)
      if (gist && JSON.parse(gist).preview) this.#run(`UPDATE sessions SET gist = json_set(gist, '$.messages', (SELECT count(*) FROM items WHERE session_id = sessions.id)) WHERE id = ?`, sessionId)
      else this.#updateGist(sessionId)
      return { first: items[0]?.id ?? first.id }
    })
  }

  /** There is no more room for what was said before. */
  earlierIsFull(sessionId) {
    this.#noteEarlier(sessionId, 0, true)
  }

  #noteEarlier(sessionId, left, isFull = false) {
    if (left <= 0 && !isFull) return void this.#run('DELETE FROM session_earlier WHERE session_id = ?', sessionId)
    this.#run(`INSERT INTO session_earlier (session_id, first, left_over, is_full) SELECT ?, min(seq), ?, ? FROM items WHERE session_id = ?
      ON CONFLICT (session_id) DO UPDATE SET first = excluded.first, left_over = excluded.left_over, is_full = excluded.is_full`, sessionId, left, isFull ? 1 : 0, sessionId)
  }

  /** Whether something that the agent still has in mind can have been said before the first item that is here. */
  beginsInMind(sessionId) {
    return this.#get('SELECT current FROM items WHERE session_id = ? ORDER BY seq LIMIT 1', sessionId)?.current === 1
  }

  /** This computer counts for the session from now on. `state`: whether it is open there; `sourceId`: the file that its chat goes on in there, if it was rewound. */
  countsFrom(sessionId, { hostId, state = 'closed', sourceId }) {
    this.#together(() => {
      this.#run('UPDATE sessions SET host_id = ?, state = ?, lost = 0, mode = \'\', in_chat = 0 WHERE id = ? AND host_id != ?', hostId, state, sessionId, hostId)
      if (sourceId) this.continueAs(sessionId, sourceId)
    })
  }

  /**
   * What a program from before left out stays out while the session is shared, see left-out.mjs. In a file that a chat goes on in since it was rewound every
   * item is called otherwise than here: those are known by who said them, and when.
   */
  #asTheyWere(sessionId, items) {
    const held = this.isShared({ id: sessionId }) ? this.itemsWithMarks(sessionId, [MARK]) : []
    if (held.length === 0) return items
    const nameOf = ({ kind, at }) => `${kind} ${at}`
    const known = new Map(held.flatMap((item) => [[nameOf(item), item], [item.id, item]]))
    return items.map((item) => asItWas(known.get(item.id) ?? known.get(nameOf(item)), item))
  }

  /** The same of one that is brought once more as it changed. */
  #asItWas(sessionId, item) {
    const held = this.#get('SELECT json FROM items WHERE session_id = ? AND id = ?', sessionId, item.id)
    return held?.json.includes(MARK) && this.isShared({ id: sessionId }) ? asItWas(JSON.parse(held.json), item) : item
  }

  /** @param {(bytes: { session: number, person: number }) => void} [check] as for `replaceItems`, and `behind` too */
  changeItems(sessionId, changes, check = () => {}, behind = 0) {
    this.#together(() => {
      let bytes = 0
      for (const { item: said, after, reset } of changes) {
        const item = this.#asItWas(sessionId, said)
        // Two programs on one computer may both report the same compaction.
        const isKnown = reset && this.#get('SELECT id FROM items WHERE session_id = ? AND current = 1 ORDER BY seq LIMIT 1', sessionId)?.id === item.id
        if (reset && !isKnown) this.#run('UPDATE items SET current = 0 WHERE session_id = ? AND current = 1', sessionId)
        else bytes -= this.#dropAfter(sessionId, reset ? item.id : after)
        if (!isKnown) bytes += this.#addItem(sessionId, item, true)
      }
      this.#noteUse(sessionId, changes.at(-1)?.item)
      this.#updateGist(sessionId, { behind })
      this.#noteMoreContent(sessionId, bytes)
      check(this.#sizes(sessionId))
    })
  }

  hasContent(sessionId) {
    return this.#get('SELECT 1 FROM items WHERE session_id = ? LIMIT 1', sessionId) !== undefined
  }

  /** When the last thing in a session was said; 0 while nothing is there. */
  lastSaidAt(sessionId) {
    const last = this.#get('SELECT json FROM items WHERE session_id = ? ORDER BY seq DESC LIMIT 1', sessionId)
    return last ? timeOf(JSON.parse(last.json)) : 0
  }

  /** @param {number | null} [seq] its number, where that is not the next one @returns {number} how many bytes it is as it is stored */
  #addItem(sessionId, item, current, seq = null) {
    const json = JSON.stringify(item)
    const { lastInsertRowid } = this.#run('INSERT INTO items (seq, session_id, id, current, json) VALUES (?, ?, ?, ?, ?)', seq, sessionId, item.id, current ? 1 : 0, json)
    this.#run('INSERT INTO words (rowid, text) VALUES (?, ?)', lastInsertRowid, indexedText(item))
    return Buffer.byteLength(json)
  }

  /** What an item is now, in the place that it has, and with it the words that it is found by. @returns {number} how many bytes it is as it is stored */
  #putItem(seq, item, current) {
    const json = JSON.stringify(item)
    this.#run('UPDATE items SET current = ?, json = ? WHERE seq = ?', current ? 1 : 0, json, seq)
    this.#run('DELETE FROM words WHERE rowid = ?', seq)
    this.#run('INSERT INTO words (rowid, text) VALUES (?, ?)', seq, indexedText(item))
    return Buffer.byteLength(json)
  }

  /** The conversation was rewound: whatever came after `after` is no longer part of it. @returns {number} how many bytes that was */
  #dropAfter(sessionId, after) {
    const seq = after === null ? 0 : this.#get('SELECT seq FROM items WHERE session_id = ? AND id = ? AND current = 1', sessionId, after)?.seq
    if (seq === undefined) throw outOfSync()
    const { bytes } = this.#get(`SELECT coalesce(sum(${BYTES}), 0) AS bytes FROM items WHERE session_id = ? AND current = 1 AND seq > ?`, sessionId, seq)
    if (bytes > 0) this.#run('DELETE FROM items WHERE session_id = ? AND current = 1 AND seq > ?', sessionId, seq)
    return bytes
  }

  // How much there is of each session, in `session_content`. Servers from before noted there, too, by which rules a session was cleaned, and up to
  // which item: `rules` is 0 for by none, so that such a one, should it run on this data again, does that by itself.

  /** All that there is of a session came just now, and is this much. */
  #noteContent(sessionId, bytes) {
    this.#run(`INSERT INTO session_content (session_id, rules, up_to, bytes) VALUES (?, 0, 0, ?)
      ON CONFLICT (session_id) DO UPDATE SET rules = 0, up_to = 0, bytes = excluded.bytes`, sessionId, bytes)
  }

  /** It is this much more now, or less. */
  #noteMoreContent(sessionId, bytes) {
    this.#run(`INSERT INTO session_content (session_id, rules, up_to, bytes) VALUES ($id, 0, 0, max($bytes, 0))
      ON CONFLICT (session_id) DO UPDATE SET rules = 0, up_to = 0, bytes = max(bytes + $bytes, 0)`, { $id: sessionId, $bytes: bytes })
  }

  /** How much is stored of a session, and of all that its owner has here. */
  #sizes(sessionId) {
    return this.#get(`SELECT coalesce((SELECT bytes FROM session_content WHERE session_id = s.id), 0) AS session,
      (SELECT coalesce(sum(c.bytes), 0) FROM session_content c JOIN sessions own ON own.id = c.session_id WHERE own.owner_id = s.owner_id) AS person
      FROM sessions s WHERE s.id = ?`, sessionId)
  }

  /**
   * What is deleted is not found any more, but SQLite leaves its words in the index of the search until it puts together the
   * parts that they are in. This has it do that, a little at a time.
   * @returns {boolean} whether there is more to do
   */
  forgetWords() {
    if (this.#toForget === 0) return false
    const changes = () => this.#get('SELECT total_changes() AS n').n
    const before = changes()
    this.#run(`INSERT INTO words (words, rank) VALUES ('merge', ${this.#toForget})`)
    this.#toForget = changes() - before < 2 ? 0 : PUT_TOGETHER // that is how SQLite says that there was nothing to do
    return this.#toForget !== 0
  }

  /** A session was last used when its last message was written, not when that got here. */
  #noteUse(sessionId, lastItem) {
    this.#run('UPDATE sessions SET updated_at = ? WHERE id = ?', Math.min(Date.parse(lastItem?.at) || Date.now(), Date.now()), sessionId)
  }

  /**
   * Reads only the newest items: this happens every second while an agent works. Asking for `current`
   * ones would go through all the others, and people can still read those.
   */
  #updateGist(sessionId, { limit = GIST_ITEMS, behind } = {}) {
    const { messages } = this.#get('SELECT count(*) AS messages FROM items WHERE session_id = ?', sessionId)
    const newest = this.#all('SELECT current, json FROM items WHERE session_id = ? ORDER BY seq DESC LIMIT ?', sessionId, limit).reverse()
    const { gist } = this.#get('SELECT gist FROM sessions WHERE id = ?', sessionId)
    return this.#saveGist(sessionId, gistOf(newest.map(({ json }) => JSON.parse(json)), {
      currentFrom: newest.filter(({ current }) => !current).length, messages, before: gist && JSON.parse(gist), behind
    }))
  }

  /** With the item it is made up to: that and `messages` tell later whether it still is about what is there. */
  #saveGist(sessionId, gist) {
    const { upTo } = this.#get('SELECT max(seq) AS upTo FROM items WHERE session_id = ?', sessionId)
    this.#run('UPDATE sessions SET gist = ? WHERE id = ?', JSON.stringify({ ...gist, upTo }), sessionId)
    return gist
  }

  /** The newest items, or those just before `before`; oldest first. */
  readItems(sessionId, { before = Number.MAX_SAFE_INTEGER, limit }) {
    const rows = this.#all('SELECT seq, json FROM items WHERE session_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?', sessionId, before, limit)
    return rows.reverse().map(({ seq, json }) => ({ seq, ...JSON.parse(json) }))
  }

  /**
   * Of these items in a person's own sessions, those that something was left out of: a program from before asks for them, to leave that out as well.
   * @param {{ hostId: string, sessionIds: string[], sourceIds: string[] } | null} [only] sessions that this computer counts for, these, and those that are called like this on it
   */
  itemsWithoutSecrets(ownerId, ids, only = null) {
    // CROSS: in this order, or SQLite goes through everything this person has.
    const asked = this.#all(`SELECT i.json FROM json_each($ids) asked CROSS JOIN items i ON i.id = asked.value CROSS JOIN sessions s ON s.id = i.session_id
      WHERE s.owner_id = $owner AND ($all OR s.host_id = $host OR s.id IN (SELECT value FROM json_each($sessions)) OR s.source_id IN (SELECT value FROM json_each($sources)))`, {
      $ids: JSON.stringify(ids), $owner: ownerId, $all: only ? 0 : 1, $host: only?.hostId ?? '', $sessions: JSON.stringify(only?.sessionIds ?? []), $sources: JSON.stringify(only?.sourceIds ?? [])
    })
    return asked.filter(({ json }) => json.includes(MARK)).map(({ json }) => JSON.parse(json)).map(({ id, blocks }) => ({ id, blocks }))
  }

  /** What the agent still has in mind: everything since the last compaction. */
  currentItems(sessionId, { earlier = false } = {}) {
    return this.#all('SELECT json FROM items WHERE session_id = ? AND current = ? ORDER BY seq', sessionId, earlier ? 0 : 1).map(({ json }) => JSON.parse(json))
  }

  /** Those with something in them that can stand for what is not there, see left-behind.mjs: few of all, and only these are read. */
  itemsWithMarks(sessionId, marks) {
    return this.#all(`SELECT json FROM items WHERE session_id = ? AND (${marks.map(() => 'instr(json, ?)').join(' OR ')})`, sessionId, ...marks).map(({ json }) => JSON.parse(json))
  }

  // What people did, in `deeds`: one list for all of it. Rows are added and go when they are old, and nothing in them is ever
  // changed but this: what a session is called goes once it is not shared any more (`#leaveOutTitles`). The rows stay.

  /**
   * What an older server wrote down, before there was this list or while the update was taken back, is added to it;
   * the same person doing the same thing with the same session at the same time is the same row, so nothing is
   * there twice. What the older server wrote stays where it is, for when it runs again.
   */
  #takeInOlderDeeds() {
    const isNew = (at, userId, kind, sessionId, text) => `NOT EXISTS (SELECT 1 FROM deeds d WHERE d.at = ${at} AND d.user_id = ${userId} AND d.kind = ${kind} AND d.session_id IS ${sessionId} AND d.text = ${text})`
    this.#run(`
      INSERT INTO deeds (at, user_id, kind, session_id, session_title, text) SELECT * FROM (
        SELECT l.at, l.user_id, '${MANAGING}', NULL, NULL, l.text FROM log l WHERE ${isNew('l.at', 'l.user_id', `'${MANAGING}'`, 'NULL', 'l.text')}
        UNION ALL
        SELECT v.at, v.user_id, v.kind, v.session_id, s.title, '' FROM visits v JOIN sessions s ON s.id = v.session_id WHERE ${isNew('v.at', 'v.user_id', 'v.kind', 'v.session_id', `''`)}
      ) WHERE at >= ? ORDER BY at`, now() - DEEDS_KEPT)
  }

  /** The rows that say what a session is called, each as it is without that. @param {string} which as SQL, of the row `d` */
  #namingRows(which, ...params) {
    return this.#all(`SELECT d.id, d.kind, d.text AS was, d.session_title AS title FROM deeds d WHERE ${which}`, ...params)
      .map(({ kind, ...row }) => ({ ...row, text: SAYS_TITLE.includes(kind) ? withoutTitle(row.was, row.title) : row.was }))
      .filter(({ title, was, text }) => title !== null || was !== text)
  }

  /** A row of the same number takes the place of each of these. */
  #leaveOutTitles(rows) {
    for (const { id, text } of rows) this.#run('INSERT OR REPLACE INTO deeds (id, at, user_id, kind, session_id, session_title, text) SELECT id, at, user_id, kind, session_id, NULL, ? FROM deeds WHERE id = ?', text, id)
  }

  #leaveOutTitlesOf({ id }) {
    this.#leaveOutTitles(this.#namingRows('d.session_id = ?', id))
  }

  /** @param {{ id: string, title: string } | null} [session] the one it was about, if it was about one. What it is called stands there only while it is shared: that can have ended by now */
  #noteDeed(userId, kind, session, text) {
    const title = session && this.isShared(session) ? session.title : null
    this.#run('INSERT INTO deeds (at, user_id, kind, session_id, session_title, text) VALUES (?, ?, ?, ?, ?, ?)', now(), userId, kind, session?.id ?? null, title, text)
  }

  /** @param {string} before with whom it was shared until now; '' if it was not */
  #noteSharing(userId, session, what, before) {
    this.#noteDeed(userId, SHARING, session, before ? `${what}，之前是 ${before}` : what)
  }

  /** What administrators did, and who came back. */
  note(userId, text) {
    this.#noteDeed(userId, MANAGING, null, text)
  }

  /** What somebody did with what is theirs alone: it is kept like the rest, and nobody else gets to read it. */
  noteOwn(userId, text, session = null) {
    this.#noteDeed(userId, OWN, session, text)
  }

  /** The newest of that, as administrators always got to read it, for one of them; of what was done at the same moment the first comes first, as it did then. */
  readLog(userId) {
    return this.#all(`SELECT d.at, u.name, d.text, d.kind, d.session_title AS title FROM deeds d JOIN users u ON u.id = d.user_id WHERE d.kind IN ('${MANAGING}', '${OWN}') AND ${MINE_TO_READ} ORDER BY d.at DESC, d.id LIMIT 50`, { $me: userId })
      .map(({ at, name, text, kind, title }) => ({ at, name, text: kind === MANAGING ? withoutTitle(text, title) : text }))
  }

  /**
   * @param {'view' | 'message' | 'takeover'} kind reading is noted once a day
   * @param {string} [text] what more there is to say of it; never what was said
   * @returns {boolean} whether that was not noted yet
   */
  noteVisit(session, userId, kind, text = '') {
    const isNoted = kind === 'view' && this.#get(`SELECT 1 FROM deeds WHERE session_id = ? AND user_id = ? AND kind = 'view' AND at > ?`, session.id, userId, now() - DAY)
    if (!isNoted) this.#noteDeed(userId, kind, session, text)
    return !isNoted
  }

  /** What somebody did with a message that waited to get into a session: whose it was, and never what it says. */
  noteInQueue(session, userId, text) {
    this.#noteDeed(userId, QUEUEING, session, text)
  }

  /** Who came to a session and what each did there, with when they did it last: what its owner reads. All of them, so that nobody who has a copy is missing. */
  visitsOf(sessionId) {
    return this.#all(`SELECT u.name, d.kind, max(d.at) AS at FROM deeds d JOIN users u ON u.id = d.user_id
      WHERE d.session_id = ? AND d.kind IN (${VISITS.map((kind) => `'${kind}'`).join()}) GROUP BY d.user_id, d.kind ORDER BY at DESC, max(d.id)`, sessionId)
  }

  /**
   * All that people did, the newest first, as far as `userId` may read of it: of sessions, only of those that they may open now. Who installed a skill or took it off, an earlier version wrote down here as well:
   * that is their own affair, so these lines are kept, and shown to nobody.
   * @param {{ userId: string, before?: number, limit: number }} wanted `before`: the `id` of the oldest one that whoever asks has
   */
  readDeeds({ userId, before = null, limit }) {
    return this.#all(`SELECT d.id, d.at, u.name, d.kind, d.session_id AS sessionId, d.session_title AS title, ${CALLED_NOW} AS called, d.text
      FROM deeds d JOIN users u ON u.id = d.user_id WHERE ($before IS NULL OR (d.at, d.id) < (SELECT at, id FROM deeds WHERE id = $before))
        AND NOT (d.kind = 'skill' AND (d.text LIKE '%：安装了第 % 版' OR d.text LIKE '%：换成第 % 版' OR d.text LIKE '%：从电脑上移除了' OR d.text LIKE '%时从电脑上移走了'))
        AND ${MINE_TO_READ} AND ${OPEN_TO_READ}
      ORDER BY d.at DESC, d.id DESC LIMIT $limit`, { $me: userId, $before: before, $limit: limit })
      .map(({ called, ...deed }) => (deed.kind === MANAGING ? { ...deed, sessionId: null, title: null, text: withoutTitle(deed.text, deed.title) } : { ...deed, title: called }))
  }

  /**
   * Who shared a session since then, changed with whom, or had that end, the newest first, as far as `userId` may know of it: of what is here, those that they
   * may open now. Of one that is gone, only that it ended, and only for whoever could open it until then: that stands in the row, by their names, in which there are no such commas and
   * brackets (`cleanName`). What it was called is not known any more.
   * @param {{ userId: string, since: number, limit: number }} wanted
   */
  readSharing({ userId, since, limit }) {
    const { name } = this.findUser(userId)
    const could = ['，之前是 全团队（', `，之前是 ${name}（`, `）、${name}（`]
    return this.#all(`SELECT d.id, d.at, u.name, d.text, iif(s.id IS NULL, NULL, ${CALLED_NOW}) AS title
      FROM deeds d JOIN users u ON u.id = d.user_id LEFT JOIN sessions s ON s.id = d.session_id
      WHERE d.kind = '${SHARING}' AND d.at >= $since AND iif(s.id IS NULL,
        d.text NOT LIKE '共享给 %' AND ((d.user_id = $me AND d.text LIKE '停止共享%') OR EXISTS (SELECT 1 FROM json_each($could) WHERE instr(d.text, value) > 0)), ${VISIBLE})
      ORDER BY d.at DESC, d.id DESC LIMIT $limit`, { $me: userId, $since: since, $could: JSON.stringify(could), $limit: limit })
  }

  /** What was done before `time` is not kept any longer, nor is what an older server wrote down of it. */
  forgetDeedsBefore(time) {
    this.#together(() => {
      for (const table of ['deeds', 'log', 'visits']) this.#run(`DELETE FROM ${table} WHERE at < ?`, time)
    })
  }
}

/** The same without what the session is called. @param {string} text @param {string | null} [title] an older server wrote it into the words alone */
function withoutTitle(text, title) {
  const called = `「${title ?? DELETED.title.exec(text)?.[1]}」`
  return text.startsWith(`把${called}`) ? `把一个会话${text.slice(1 + called.length)}` : text.replace(called, () => '')
}

const outOfSync = () => Object.assign(new Error('会话内容对不上，需要重新同步'), { status: 409, code: 'out_of_sync' })

/** When something was said; 0 if that is not known. */
export function timeOf(item) {
  return Date.parse(item?.at) || 0
}
