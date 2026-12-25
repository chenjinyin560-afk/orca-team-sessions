/**
 * What the server remembers of Feishu Project: who is to be told of which iteration, and as much of the defects in it as
 * telling needs. That is a defect's number, title and status, whose turn it is, and what kind of change happened when and
 * by whom; never what it says, nor what was said in a comment. The one exception: where a bot answers for an iteration
 * in a group, the last comment of each open defect in there is kept, as people ask the bot for that.
 *
 * The server has no login for Feishu Project, and cannot look for itself who may see a defect (`sees`): everybody's own
 * computer lists them with its person's own login. That it names a number proves nothing, as anybody can: how a defect is
 * now is told only to those who came to the same by themselves, see `takeOne` in reading.mjs. They belong to its `line`.
 * That holds for a week, and ends at once when they sign out, sign in as somebody else, are refused, or do not have it on
 * their list any more.
 */
import { now } from '../../clock.mjs'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS feishu_project_people (user_id TEXT PRIMARY KEY REFERENCES users, key TEXT NOT NULL, name TEXT NOT NULL, lark TEXT NOT NULL DEFAULT '', login TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS feishu_project_logins (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users, key TEXT NOT NULL, is_over INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS feishu_project_subs (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users, kind TEXT NOT NULL, space TEXT NOT NULL, iteration TEXT NOT NULL, name TEXT NOT NULL, link TEXT NOT NULL,
    is_on INTEGER NOT NULL, on_at INTEGER NOT NULL, options TEXT NOT NULL, chat TEXT, address TEXT, sign_key TEXT, is_inner INTEGER NOT NULL DEFAULT 0,
    last_at INTEGER, last_count INTEGER, last_text TEXT, last_is_unsure INTEGER NOT NULL DEFAULT 0, failed_since INTEGER, failed_why TEXT, tries INTEGER NOT NULL DEFAULT 0, next_at INTEGER);
  CREATE INDEX IF NOT EXISTS feishu_project_subs_by_iteration ON feishu_project_subs (iteration);
  CREATE TABLE IF NOT EXISTS feishu_project_iterations (id TEXT PRIMARY KEY, space TEXT NOT NULL, first_at INTEGER NOT NULL, read_at INTEGER NOT NULL, is_done INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS feishu_project_lists (user_id TEXT NOT NULL REFERENCES users, iteration TEXT NOT NULL, listed_at INTEGER NOT NULL, whole_at INTEGER NOT NULL, PRIMARY KEY (user_id, iteration));
  CREATE TABLE IF NOT EXISTS feishu_project_sees (user_id TEXT NOT NULL REFERENCES users, number TEXT NOT NULL, line TEXT NOT NULL, iteration TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, number));
  CREATE TABLE IF NOT EXISTS feishu_project_defects (
    number TEXT PRIMARY KEY, line TEXT NOT NULL, space TEXT NOT NULL, iterations TEXT NOT NULL, title TEXT NOT NULL, state TEXT NOT NULL, is_done INTEGER NOT NULL, is_back INTEGER NOT NULL, severity TEXT NOT NULL,
    waits TEXT NOT NULL, fixers TEXT NOT NULL, reporter TEXT, link TEXT NOT NULL, updated_at INTEGER NOT NULL, listed_at INTEGER NOT NULL,
    records_at INTEGER NOT NULL, records_for INTEGER NOT NULL, comments_at INTEGER NOT NULL, lease TEXT NOT NULL DEFAULT '', reading_for INTEGER NOT NULL DEFAULT 0, reading_until INTEGER NOT NULL DEFAULT 0, last TEXT);
  CREATE TABLE IF NOT EXISTS feishu_project_changes (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, number TEXT NOT NULL, line TEXT NOT NULL, iterations TEXT NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL, found_at INTEGER NOT NULL,
    who TEXT, from_state TEXT NOT NULL DEFAULT '', to_state TEXT NOT NULL DEFAULT '', whom TEXT NOT NULL, asked TEXT NOT NULL, waits TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS feishu_project_changes_by_time ON feishu_project_changes (at);
  CREATE TABLE IF NOT EXISTS feishu_project_told (sub_id TEXT NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (sub_id, seq));
  CREATE TABLE IF NOT EXISTS feishu_project_going (sub_id TEXT NOT NULL, seq INTEGER NOT NULL, until INTEGER NOT NULL, PRIMARY KEY (sub_id, seq));
  CREATE TABLE IF NOT EXISTS feishu_project_work (number TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users, mark TEXT NOT NULL, agent TEXT NOT NULL, source_id TEXT, state TEXT NOT NULL, at INTEGER NOT NULL, said_at INTEGER NOT NULL, PRIMARY KEY (number, user_id));
  CREATE TABLE IF NOT EXISTS feishu_project_inner (host TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users, at INTEGER NOT NULL);
`

const DAY = 86_400_000
/** Of what happened, longer than anybody looks back; of a defect that nobody lists any more, until its iteration is long over. */
const [CHANGES_KEPT, DEFECTS_KEPT] = [30 * DAY, 90 * DAY]
/** That a login is over is remembered for whatever was on its way when it ended. */
const OVER_KEPT = DAY
/** That somebody's computer listed a defect lets them hear of it for so long: who is away for some days still has their group told. */
export const SEEN_FOR = 7 * DAY

const json = (text, otherwise = null) => (text ? JSON.parse(text) : otherwise)
/** A defect that is carried on is in more than one iteration: `iterations` has them all, as JSON. What happened to it belongs to those that it was in then. */
const within = (table) => `EXISTS (SELECT 1 FROM json_each(${table}.iterations) WHERE value = $iteration)`
const CHANGE = `SELECT c.seq, c.id, c.number, c.what, c.at, c.found_at AS foundAt, c.who, c.from_state AS fromState, c.to_state AS toState, c.whom, c.waits,
  d.title, d.link, d.space, d.severity, d.fixers, d.is_done AS isDone FROM feishu_project_changes c JOIN feishu_project_defects d ON d.number = c.number AND d.line = c.line`
/** Whoever may hear of a defect now. */
const SEEN = `SELECT s.user_id AS userId FROM feishu_project_sees s JOIN feishu_project_defects d ON d.number = s.number AND d.line = s.line WHERE s.number = ? AND s.at >= ?`
const SUB = `SELECT s.*, u.name AS userName, p.key AS userKey FROM feishu_project_subs s JOIN users u ON u.id = s.user_id LEFT JOIN feishu_project_people p ON p.user_id = s.user_id WHERE u.left_at IS NULL`

/** @typedef {{ key: string, name: string }} InFeishu */
/** @typedef {ReturnType<typeof projectTables>} ProjectTables */

/** @param {(schema: string) => import('../../store.mjs').Tables} tables */
export function projectTables(tables) {
  const { get, all, run, together } = tables(SCHEMA)

  const subFrom = (row) => ({
    id: row.id, userId: row.user_id, userName: row.userName, userKey: row.userKey, kind: row.kind, space: row.space, iteration: row.iteration, name: row.name, link: row.link,
    isOn: row.is_on === 1, onAt: row.on_at, ...json(row.options), mode: json(row.options).mode === 'fix' ? 'fix' : 'tell', chat: row.chat, address: row.address, signKey: row.sign_key, isInner: row.is_inner === 1,
    lastAt: row.last_at, lastCount: row.last_count, lastText: row.last_text, isUnsure: row.last_is_unsure === 1, failedSince: row.failed_since, failedWhy: row.failed_why, tries: row.tries, nextAt: row.next_at
  })
  const changeFrom = (row) => ({ ...row, isDone: row.isDone === 1, who: json(row.who), whom: json(row.whom), waits: json(row.waits), fixers: json(row.fixers) })
  const defectFrom = (row) => row && ({
    number: row.number, line: row.line, space: row.space, iterations: json(row.iterations), title: row.title, state: row.state, isDone: row.is_done === 1, isBack: row.is_back === 1, severity: row.severity,
    waits: json(row.waits), fixers: json(row.fixers), reporter: json(row.reporter), link: row.link, updatedAt: row.updated_at, listedAt: row.listed_at,
    recordsAt: row.records_at, recordsFor: row.records_for, commentsAt: row.comments_at, readingUntil: row.reading_until,
    // `{}`: its comments were read, and there are none.
    last: json(row.last)?.by ? json(row.last) : null, hasWords: row.last !== null
  })

  return {
    together,

    // ----- people -----
    /** Who a member of the team is in Feishu Project, as their own computer says, and by which login of theirs. */
    notePerson: (userId, { key, name, login }, at) => run(`INSERT INTO feishu_project_people (user_id, key, name, login, at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET key = excluded.key, name = excluded.name, login = excluded.login, at = excluded.at`, userId, key, name, login, at),
    /** One time that somebody is signed in, on one computer. What it lists counts only while it goes on; one that is over stays so, and says no more than that. */
    login: (id) => {
      const row = get('SELECT user_id AS userId, key, is_over AS isOver FROM feishu_project_logins WHERE id = ?', id)
      return row && { ...row, isOver: row.isOver === 1 }
    },
    noteLogin: (id, userId, key, at) => run('INSERT INTO feishu_project_logins (id, user_id, key, at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET at = excluded.at', id, userId, key, at),
    endLogin: (id, userId, at) => run(`INSERT INTO feishu_project_logins (id, user_id, key, is_over, at) VALUES (?, ?, '', 1, ?) ON CONFLICT (id) DO UPDATE SET is_over = 1, key = '', at = excluded.at WHERE user_id = excluded.user_id`, id, userId, at),
    endLoginsOf: (userId, at) => run(`UPDATE feishu_project_logins SET is_over = 1, key = '', at = ? WHERE user_id = ? AND is_over = 0`, at, userId),
    person: (userId) => get('SELECT key, name, login FROM feishu_project_people WHERE user_id = ?', userId),
    forgetPerson: (userId) => run('DELETE FROM feishu_project_people WHERE user_id = ?', userId),
    people: () => all('SELECT p.user_id AS userId, p.key, p.name FROM feishu_project_people p JOIN users u ON u.id = p.user_id WHERE u.left_at IS NULL'),

    // ----- who is told -----
    subsOf: (iteration) => all(`${SUB} AND s.iteration = ? ORDER BY s.on_at`, iteration).map(subFrom),
    subsOn: () => all(`${SUB} AND s.is_on = 1`).map(subFrom),
    removeSub: (id) => together(() => {
      for (const table of ['told', 'going']) run(`DELETE FROM feishu_project_${table} WHERE sub_id = ?`, id)
      run('DELETE FROM feishu_project_subs WHERE id = ?', id)
    }),
    subsOfPerson: (userId) => all(`${SUB} AND s.user_id = ?`, userId).map(subFrom),
    sub: (id) => all(`${SUB} AND s.id = ?`, id).map(subFrom)[0],
    addSub: ({ id, userId, kind, space, iteration, name, link, options, chat = null, address = null, signKey = null, isInner = false, onAt }) => run(`INSERT INTO feishu_project_subs
      (id, user_id, kind, space, iteration, name, link, is_on, on_at, options, chat, address, sign_key, is_inner) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
    id, userId, kind, space, iteration, name, link, onAt, JSON.stringify(options), chat, address, signKey, isInner ? 1 : 0),
    editSub: (id, { isOn, onAt, options, chat }) => run('UPDATE feishu_project_subs SET is_on = ?, on_at = ?, options = ?, chat = ? WHERE id = ?', isOn ? 1 : 0, onAt, JSON.stringify(options), chat, id),
    /** `isUnsure`: nobody knows whether it got there. */
    noteSent: (id, { at, count, text, isUnsure = false }) => run('UPDATE feishu_project_subs SET last_at = ?, last_count = ?, last_text = ?, last_is_unsure = ?, failed_since = NULL, failed_why = NULL, tries = 0, next_at = NULL WHERE id = ?', at, count, text, isUnsure ? 1 : 0, id),
    /** `nextAt`: null when it is not tried again by itself. */
    noteFailed: (id, { at, why, nextAt }) => run('UPDATE feishu_project_subs SET failed_since = coalesce(failed_since, ?), failed_why = ?, tries = tries + 1, next_at = ? WHERE id = ?', at, why, nextAt, id),
    tryAgain: (id) => run('UPDATE feishu_project_subs SET tries = 0, next_at = 0 WHERE id = ?', id),
    /** What somebody set up who has left ends at once. */
    endSubsOf: (userId) => run('UPDATE feishu_project_subs SET is_on = 0, address = NULL, sign_key = NULL WHERE user_id = ?', userId),
    innerHosts: () => all('SELECT host FROM feishu_project_inner').map(({ host }) => host),
    allowInner: (host, userId, at) => run('INSERT INTO feishu_project_inner (host, user_id, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', host, userId, at),

    // ----- what the computers read -----
    iteration: (id) => get('SELECT id, space, first_at AS firstAt, read_at AS readAt, is_done AS isDone FROM feishu_project_iterations WHERE id = ?', id),
    noteIteration: (id, space, at, isDone) => run(`INSERT INTO feishu_project_iterations (id, space, first_at, read_at, is_done) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET read_at = max(read_at, excluded.read_at), is_done = CASE WHEN ? THEN excluded.is_done ELSE is_done END`, id, space, at, at, isDone ? 1 : 0, isDone === null ? 0 : 1),
    listOf: (userId, iteration) => get('SELECT listed_at AS listedAt, whole_at AS wholeAt FROM feishu_project_lists WHERE user_id = ? AND iteration = ?', userId, iteration),
    noteList: (userId, iteration, at, isWhole) => run(`INSERT INTO feishu_project_lists (user_id, iteration, listed_at, whole_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, iteration) DO UPDATE SET listed_at = excluded.listed_at, whole_at = CASE WHEN ? THEN excluded.whole_at ELSE whole_at END`, userId, iteration, at, at, isWhole ? 1 : 0),
    /** The next time that their computer looks, it lists all of an iteration; without one, of each. */
    forgetList: (userId, iteration = null) => run('DELETE FROM feishu_project_lists WHERE user_id = ? AND iteration = coalesce(?, iteration)', userId, iteration),
    noteSeen: (userId, { number, line, iteration }, at) => run(`INSERT INTO feishu_project_sees (user_id, number, line, iteration, at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id, number) DO UPDATE SET line = excluded.line, iteration = excluded.iteration, at = excluded.at`, userId, number, line, iteration, at),
    /** They do not see any defects now: of an iteration, none but these; without one, none at all. */
    endSeen: (userId, iteration = null, but = []) => run('DELETE FROM feishu_project_sees WHERE user_id = ? AND iteration = coalesce(?, iteration) AND number NOT IN (SELECT value FROM json_each(?))', userId, iteration, JSON.stringify(but)),
    endSeenOf: (userId, number) => run('DELETE FROM feishu_project_sees WHERE user_id = ? AND number = ?', userId, number),
    sees: (userId, number) => get(`${SEEN} AND s.user_id = ?`, number, now() - SEEN_FOR, userId) !== undefined,
    whoSees: (number) => all(SEEN, number, now() - SEEN_FOR).map(({ userId }) => userId),
    /** `from`: for a defect that was not known: what happened since then is still to be read; null: nothing is. A list tells the time of a change to the second: one within the second that `from` is in may be news. */
    noteDefect: (one, { line, space, iterations, at, from }) => run(`INSERT INTO feishu_project_defects
      (number, line, space, iterations, title, state, is_done, is_back, severity, waits, fixers, reporter, link, updated_at, listed_at, records_at, records_for, comments_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (number) DO UPDATE SET space = excluded.space, iterations = excluded.iterations, title = excluded.title, state = excluded.state, is_done = excluded.is_done, is_back = excluded.is_back,
        severity = excluded.severity, waits = excluded.waits, fixers = excluded.fixers, reporter = excluded.reporter, link = excluded.link, updated_at = excluded.updated_at, listed_at = excluded.listed_at
        WHERE excluded.updated_at >= updated_at`,
    one.number, line, space, JSON.stringify(iterations), one.title, one.state, one.isDone ? 1 : 0, one.isBack ? 1 : 0, one.severity, JSON.stringify(one.waits), JSON.stringify(one.fixers), one.reporter ? JSON.stringify(one.reporter) : null,
    one.link, one.updatedAt, at, from ?? at, from === null || one.updatedAt < from - (from % 1_000) ? one.updatedAt : 0, from ?? at),
    forgetDefect: (number) => run('DELETE FROM feishu_project_defects WHERE number = ?', number),
    defect: (number) => defectFrom(get('SELECT * FROM feishu_project_defects WHERE number = ?', number)),
    defectsEnding: (digits) => all(`SELECT * FROM feishu_project_defects WHERE number LIKE '%' || ? ORDER BY updated_at DESC LIMIT 50`, digits).map(defectFrom),
    openDefects: () => all('SELECT * FROM feishu_project_defects WHERE is_done = 0 ORDER BY updated_at DESC').map(defectFrom),
    defectsOf: (iteration) => all(`SELECT d.* FROM feishu_project_defects d WHERE ${within('d')} ORDER BY d.updated_at DESC`, { $iteration: iteration }).map(defectFrom),
    /** `lease`: a name for this one reading. */
    beginReading: (number, { lease, updatedAt, until }) => run('UPDATE feishu_project_defects SET lease = ?, reading_for = ?, reading_until = ? WHERE number = ?', lease, updatedAt, until, number),
    /** How far it was read by whoever has the lease: what comes so late that somebody else has it by now says nothing about that. */
    noteRead: (number, lease, { records, comments, last }) => run(`UPDATE feishu_project_defects SET reading_until = 0,
      records_at = coalesce(?, records_at), records_for = CASE WHEN ? IS NULL THEN records_for ELSE reading_for END, comments_at = coalesce(?, comments_at), last = coalesce(?, last), lease = '' WHERE number = ? AND lease = ?`,
    records ?? null, records ?? null, comments ?? null, last ? JSON.stringify(last) : null, number, lease),
    noteLast: (number, last) => run('UPDATE feishu_project_defects SET last = ? WHERE number = ?', JSON.stringify(last), number),
    /** @returns whether nobody had read it before. What was read in another line of the defect belongs to this one by that, as nobody makes up the same. */
    addChange: ({ id, number, line, iterations, what, at, foundAt, by = null, from = '', to = '', whom = [], waits }) => run(`INSERT INTO feishu_project_changes
      (id, number, line, iterations, what, at, found_at, who, from_state, to_state, whom, asked, waits) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?) ON CONFLICT (id) DO UPDATE SET line = excluded.line, waits = excluded.waits WHERE line != excluded.line`,
    id, number, line, JSON.stringify(iterations), what, at, foundAt, by ? JSON.stringify(by) : null, from, to, JSON.stringify(whom), JSON.stringify(waits)).changes > 0,

    // ----- what happened, and who knows -----
    changesOf: (iteration, since) => all(`${CHANGE} WHERE ${within('c')} AND c.at >= $since ORDER BY c.at DESC LIMIT 200`, { $iteration: iteration, $since: since }).map(changeFrom),
    /**
     * Those that this one was not told of, the oldest first, and that are not on their way into a session just now. What is not for it at all (`isFor`)
     * is never told, and stays among them: so what whoever set it up does not see, or what is not about them, is left out here, before they are counted.
     * Of a comment Feishu tells the time to the second only: one of the second in which this was turned on counts, as it does when it is read.
     */
    untold: ({ id, iteration, userId, userKey, everyones }, since) => all(`${CHANGE} WHERE ${within('c')} AND c.at >= CASE c.what WHEN 'comment' THEN $since - $since % 1000 ELSE $since END AND NOT EXISTS (SELECT 1 FROM feishu_project_told t WHERE t.sub_id = $sub AND t.seq = c.seq)
      AND NOT EXISTS (SELECT 1 FROM feishu_project_going g WHERE g.sub_id = $sub AND g.seq = c.seq AND g.until > $now)
      AND EXISTS (SELECT 1 FROM feishu_project_sees s WHERE s.user_id = $user AND s.number = c.number AND s.line = d.line AND s.at >= $seen)
      AND ($all OR instr(c.waits || d.fixers || c.whom, $key) > 0) ORDER BY c.at LIMIT 200`,
    { $iteration: iteration, $since: since, $sub: id, $now: now(), $user: userId, $seen: now() - SEEN_FOR, $all: everyones ? 1 : 0, $key: `"key":"${userKey}"` }).map(changeFrom),
    changeCalled: (id) => get('SELECT seq FROM feishu_project_changes WHERE id = ?', id)?.seq,
    noteTold: (subId, seq, at) => run('INSERT INTO feishu_project_told (sub_id, seq, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', subId, seq, at).changes > 0,
    /** Of what has happened so far, this one is told nothing but these. */
    passOver: (subId, but) => run(`INSERT INTO feishu_project_told (sub_id, seq, at) SELECT $sub, c.seq, $now FROM feishu_project_changes c JOIN feishu_project_subs s ON s.id = $sub
      WHERE EXISTS (SELECT 1 FROM json_each(c.iterations) WHERE value = s.iteration) AND c.seq NOT IN (SELECT value FROM json_each($but)) ON CONFLICT DO NOTHING`, { $sub: subId, $now: now(), $but: JSON.stringify(but) }),
    /** An Orca is about to bring it into a session, and has until then for it. @returns whether it is the only one, and it was not told */
    beginTelling: (subId, seq, until) => get('SELECT 1 FROM feishu_project_told WHERE sub_id = ? AND seq = ?', subId, seq) === undefined
      && run('INSERT INTO feishu_project_going (sub_id, seq, until) VALUES (?, ?, ?) ON CONFLICT (sub_id, seq) DO UPDATE SET until = excluded.until WHERE until <= ?', subId, seq, until, now()).changes > 0,
    isGoing: (subId, seq) => get('SELECT 1 FROM feishu_project_going WHERE sub_id = ? AND seq = ? AND until > ?', subId, seq, now()) !== undefined,
    /** Nothing that is on its way for it may still go in: another session was chosen. */
    endTellingOf: (subId) => run('DELETE FROM feishu_project_going WHERE sub_id = ?', subId),
    endTelling: (subId, seq) => run('DELETE FROM feishu_project_going WHERE sub_id = ? AND seq = ?', subId, seq),
    lastTold: (subId) => get('SELECT max(at) AS at, count(*) AS count FROM feishu_project_told WHERE sub_id = $id AND at >= (SELECT max(at) FROM feishu_project_told WHERE sub_id = $id) - 60000', { $id: subId }),

    // ----- agents at work -----
    /** `mark`: how the defect is by now, as that person's computer sees it, see host/feishu/seen-mark.mjs. */
    noteWork: (userId, { number, mark, agent, sourceId, state }, at) => run(`INSERT INTO feishu_project_work (number, user_id, mark, agent, source_id, state, at, said_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (number, user_id) DO UPDATE SET mark = excluded.mark, agent = excluded.agent, source_id = excluded.source_id, state = excluded.state, said_at = excluded.said_at`, number, userId, mark, JSON.stringify(agent), sourceId, state, at, at),
    workOn: (number) => all(`SELECT w.number, w.user_id AS userId, u.name AS userName, w.mark, w.agent, w.source_id AS sourceId, w.state, w.at, w.said_at AS saidAt, s.id AS sharedId, s.title
      FROM feishu_project_work w JOIN users u ON u.id = w.user_id JOIN sessions s ON s.owner_id = w.user_id AND s.source_id = w.source_id
      WHERE w.number = ? AND u.left_at IS NULL ORDER BY w.at DESC`, number).map((row) => ({ ...row, agent: json(row.agent) })),

    /** Of a session that its owner does not share, or not any more, nothing stays here. */
    forgetUnshared: () => run(`DELETE FROM feishu_project_work WHERE NOT EXISTS (SELECT 1 FROM sessions s WHERE s.owner_id = feishu_project_work.user_id AND s.source_id = feishu_project_work.source_id AND s.visibility != 'private')`),

    tidy() {
      const at = now()
      run('DELETE FROM feishu_project_going WHERE until < ?', at)
      run('DELETE FROM feishu_project_told WHERE seq IN (SELECT seq FROM feishu_project_changes WHERE at < ?)', at - CHANGES_KEPT)
      run('DELETE FROM feishu_project_changes WHERE at < ?', at - CHANGES_KEPT)
      run('DELETE FROM feishu_project_sees WHERE at < ?', at - SEEN_FOR)
      run('DELETE FROM feishu_project_defects WHERE listed_at < ? AND NOT EXISTS (SELECT 1 FROM feishu_project_changes c WHERE c.number = feishu_project_defects.number)', at - DEFECTS_KEPT)
      run('DELETE FROM feishu_project_work WHERE said_at < ?', at - CHANGES_KEPT)
      run('DELETE FROM feishu_project_logins WHERE at < CASE WHEN is_over = 1 THEN ? ELSE ? END', at - OVER_KEPT, at - CHANGES_KEPT)
    }
  }
}
