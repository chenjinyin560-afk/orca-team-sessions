/**
 * What the bots remember, in tables of their own. A row is given as an object with the names below; in the database they are
 * written with a `_` before each capital. Whether a session that is named here is still there, still shared, and with whom,
 * is never kept here: `store` is asked each time.
 */
import { randomUUID } from 'node:crypto'
import { now } from '../../clock.mjs'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS feishu_bots (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, app_id TEXT UNIQUE, secret TEXT, open_id TEXT, made_by TEXT NOT NULL, made_at INTEGER NOT NULL,
    is_on INTEGER NOT NULL DEFAULT 1, setup TEXT, others TEXT NOT NULL DEFAULT 'ask', others_by TEXT, tells_off INTEGER NOT NULL DEFAULT 1, lacks TEXT, is_own_app INTEGER NOT NULL DEFAULT 0, picture TEXT, picture_from TEXT, pressed_by TEXT, pressed_name TEXT);
  CREATE TABLE IF NOT EXISTS feishu_bot_places (
    id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES feishu_bots ON DELETE CASCADE, kind TEXT NOT NULL, chat_id TEXT, user_id TEXT, open_id TEXT,
    name TEXT NOT NULL DEFAULT '', people INTEGER NOT NULL DEFAULT 0, is_external INTEGER, has_topics INTEGER NOT NULL DEFAULT 1, reply TEXT NOT NULL, style TEXT NOT NULL, head TEXT NOT NULL, color TEXT NOT NULL, strangers INTEGER NOT NULL DEFAULT 1, made_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS feishu_bot_ties (
    id INTEGER PRIMARY KEY AUTOINCREMENT, place_id TEXT NOT NULL REFERENCES feishu_bot_places ON DELETE CASCADE, thread_id TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL, session_title TEXT, session_owner TEXT, tied_by TEXT, hands INTEGER NOT NULL DEFAULT 0, asks_first INTEGER NOT NULL DEFAULT 0, open_to TEXT, UNIQUE (place_id, thread_id));
  CREATE TABLE IF NOT EXISTS feishu_bot_actors (place_id TEXT NOT NULL REFERENCES feishu_bot_places ON DELETE CASCADE, open_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', PRIMARY KEY (place_id, open_id));
  CREATE TABLE IF NOT EXISTS feishu_bot_unnamed (place_id TEXT NOT NULL REFERENCES feishu_bot_places ON DELETE CASCADE, open_id TEXT NOT NULL, name TEXT NOT NULL, removed TEXT NOT NULL, PRIMARY KEY (place_id, open_id));
  CREATE TABLE IF NOT EXISTS feishu_bot_bound (
    id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id TEXT NOT NULL UNIQUE REFERENCES feishu_bots ON DELETE CASCADE, session_id TEXT NOT NULL, session_title TEXT, session_owner TEXT, tied_by TEXT);
  CREATE TABLE IF NOT EXISTS feishu_bot_sessions (
    key TEXT PRIMARY KEY, owner_id TEXT NOT NULL, host_id TEXT NOT NULL, source_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', UNIQUE (owner_id, source_id));
  CREATE UNIQUE INDEX IF NOT EXISTS feishu_bot_groups ON feishu_bot_places (bot_id, chat_id) WHERE kind = 'group';
  CREATE UNIQUE INDEX IF NOT EXISTS feishu_bot_members ON feishu_bot_places (bot_id, user_id) WHERE kind = 'own' AND user_id IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS feishu_bot_strangers ON feishu_bot_places (bot_id, open_id) WHERE kind = 'own' AND open_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS feishu_bot_people (bot_id TEXT NOT NULL REFERENCES feishu_bots ON DELETE CASCADE, open_id TEXT NOT NULL, user_id TEXT, how TEXT, link_no INTEGER, name TEXT NOT NULL DEFAULT '', PRIMARY KEY (bot_id, open_id));
  CREATE TABLE IF NOT EXISTS feishu_bot_not_them (bot_id TEXT NOT NULL REFERENCES feishu_bots ON DELETE CASCADE, open_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (bot_id, open_id, user_id));
  CREATE TABLE IF NOT EXISTS feishu_bot_told_taken (user_id TEXT NOT NULL, by_id TEXT NOT NULL, PRIMARY KEY (user_id, by_id));
  CREATE TABLE IF NOT EXISTS feishu_bot_let_in (session_id TEXT NOT NULL, bot_id TEXT NOT NULL REFERENCES feishu_bots ON DELETE CASCADE, open_id TEXT NOT NULL, by_id TEXT NOT NULL, at INTEGER NOT NULL, only_asks INTEGER NOT NULL, PRIMARY KEY (session_id, bot_id, open_id));
  CREATE TABLE IF NOT EXISTS feishu_bot_chats (place_id TEXT NOT NULL REFERENCES feishu_bot_places ON DELETE CASCADE, thread_id TEXT NOT NULL, answerer TEXT NOT NULL, chat TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (place_id, thread_id, answerer));
  CREATE TABLE IF NOT EXISTS feishu_bot_said (message_id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES feishu_bots ON DELETE CASCADE, ask_id TEXT, session_id TEXT, text TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS feishu_bot_approvals (key TEXT PRIMARY KEY, session_id TEXT NOT NULL, bot_id TEXT NOT NULL REFERENCES feishu_bots ON DELETE CASCADE, open_id TEXT NOT NULL,
    title TEXT NOT NULL, what TEXT NOT NULL, code TEXT, message_id TEXT, chat_id TEXT);
  CREATE TABLE IF NOT EXISTS feishu_bot_tells_all (user_id TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS feishu_bot_heard (id TEXT PRIMARY KEY, at INTEGER NOT NULL, bot_id TEXT, event TEXT);
  CREATE TABLE IF NOT EXISTS feishu_bot_asks (
    id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES feishu_bots ON DELETE CASCADE, place_id TEXT NOT NULL, chat_id TEXT, message_id TEXT NOT NULL, thread_id TEXT, open_id TEXT NOT NULL, user_id TEXT, name TEXT NOT NULL, at INTEGER NOT NULL,
    words TEXT NOT NULL, quoted TEXT, brought TEXT, session_id TEXT, session_title TEXT, owner_id TEXT, how TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', way TEXT, after_seq INTEGER, answer TEXT, steps TEXT, took INTEGER,
    ticket_no TEXT, ticket_link TEXT, to_id TEXT, to_name TEXT, wrong TEXT, wrong_by TEXT, wrong_done INTEGER NOT NULL DEFAULT 0, thread_made TEXT, orca_chat TEXT, reply_id TEXT, card_id TEXT, until INTEGER,
    link_no INTEGER, tie_id INTEGER, open_to TEXT, is_allowed INTEGER NOT NULL DEFAULT 0, may_act INTEGER NOT NULL DEFAULT 0, queued_as TEXT, back TEXT, back_by TEXT);
  CREATE INDEX IF NOT EXISTS feishu_bot_asks_by_bot ON feishu_bot_asks (bot_id, at);
  CREATE INDEX IF NOT EXISTS feishu_bot_asks_open ON feishu_bot_asks (how);
`

/**
 * @typedef {object} Bot one app of Feishu's
 * @property {string} id
 * @property {string} name
 * @property {string | null} appId null until somebody has agreed in Feishu that it is made
 * @property {string | null} secret locked, see secrets.mjs
 * @property {string | null} openId what Feishu calls the bot itself, by which it knows that somebody means it
 * @property {string} madeBy
 * @property {number} madeAt
 * @property {boolean} isOn
 * @property {'confirm' | 'refused' | 'expired' | 'check' | 'admin' | 'hello' | 'group' | 'answer' | null} setup the next thing until it is in use: somebody confirms it in Feishu,
 *   which they may refuse or be too late for; it is looked at; the company's administrator allows it; somebody says a word to it; it comes into a group and somebody answers there; it has answered there once
 * @property {string} others what becomes of a person who writes to it and has no session: `ask`, `no`, or the id of a session
 * @property {string | null} othersBy
 * @property {boolean} tellsOff whether it says that something was not brought, as a computer is off
 * @property {string | null} lacks what the app is not allowed to do and should be, as a list in JSON; null as long as Feishu has not said it
 * @property {boolean} isOwnApp somebody had the app before, and set it up by hand
 * @property {string | null} pressedBy, pressedName who agreed in Feishu that it is made, as long as nobody knows whether that was whoever wanted it here; the name is null until Feishu was asked for it, and '' where it does not say it
 */
/**
 * @typedef {object} Place where somebody speaks with a bot: a group, or the private chat of one person
 * @property {string} id
 * @property {string} botId
 * @property {'group' | 'own'} kind
 * @property {string | null} chatId
 * @property {string | null} userId of a private chat: who that is in the team
 * @property {string | null} openId of a private chat: what Feishu calls them
 * @property {string} name
 * @property {number} people
 * @property {boolean | null} isExternal of a group: whether people of other companies are in it; null as long as Feishu has not said
 * @property {number | null} leftAt since when nobody answers there any more, as its owner disconnected it: what was asked there is deleted once that can no longer be taken back
 * @property {boolean} outsideOk that it answers there also with those in it: as its owner has said, or as it answered there before they came
 * @property {number} seenAt until when the owner of the bot has read what was asked there
 * @property {boolean} hasTopics false once Feishu has said that a group has none
 * @property {boolean} follows nobody was chosen for just this place, and whoever answers for the bot does here, too
 * @property {number | null} tieId, sessionId who answers there, in the whole place or in the topic that was asked for (`placeIn`): a session by its id, or what `answerers.mjs` calls another.
 *   Each time that this changes, `tieId` is another number, and never one of before
 * @property {string | null} sessionTitle, sessionOwner as they were when it was tied, for when it is gone
 * @property {string | null} tiedBy
 * @property {'thread' | 'quote'} reply
 * @property {'plain' | 'steps' | 'stream'} style
 * @property {string} head what stands over an answer after whose agent it is; and `headAt`, when its owner wrote it, null where nobody has
 * @property {string} color
 * @property {boolean | null} canAct whether the agent may do something there, or only answers; and `actBy`, who said so: that holds for a session of theirs alone. null where nobody has said it
 * @property {boolean} actAll of a group: for everybody in it; else for its owner and those whom they have named (`actorsOf`). In a private chat it is for whoever's it is
 */
/**
 * @typedef {object} Ask one question to a bot, and what became of it
 * @property {string} how
 *   `no`: a server of before waited for the owner to say yes. `held`: for whoever asked to choose a session. `off`: it was not brought, as the
 *   computer is off.
 *   `line`: it waits behind others. `sending`, `going`: it is on its way; it is in the session, or at a copy of it (`way`), and the answer is not there yet.
 *   `ok`: answered. `unsent`: likewise, but it does not stand in Feishu yet. `left`: not to be answered, `why` says it.
 *   `unsure`: it may be in the session. `failed`: it is not
 * @property {string} detail with `failed`: the very reason, and what can be done about it; for whoever's agent it is
 * @property {number | null} linkNo by which sign-in whoever asked counted as a member then, see `link`; null for anybody else
 * @property {number | null} tieId by which tie it went to whoever answers; null where somebody chose that for this question alone.
 * @property {boolean} isAllowed whoever answers it has said yes to this one
 * @property {string | null} queuedAs its name in the queue of Orca's chat, while it waits there
 * @property {string | null} quoted what they had quoted with it, for whoever answers
 * @property {string | null} brought the words as they were put into the session
 * @property {number | null} afterSeq the last thing in the session when it was brought
 * @property {string | null} toName whose session it went to
 * @property {string | null} threadMade the topic that the answer began; `orcaChat`: the chat of an Orca Bot in which it was answered
 * @property {string | null} replyId the message with the answer; `cardId` as well, if that is one that grows
 */
const ROWS = {
  bots: ['id', 'name', 'appId', 'secret', 'openId', 'madeBy', 'madeAt', 'isOn', 'setup', 'others', 'othersBy', 'tellsOff', 'lacks', 'isOwnApp', 'pressedBy', 'pressedName', 'company'],
  places: ['id', 'botId', 'kind', 'chatId', 'userId', 'openId', 'name', 'people', 'isExternal', 'hasTopics', 'reply', 'style', 'head', 'headAt', 'color', 'canAct', 'actAll', 'actBy', 'outsideOk', 'leftAt', 'seenAt', 'madeAt'],
  asks: ['id', 'botId', 'placeId', 'chatId', 'messageId', 'threadId', 'openId', 'userId', 'name', 'at', 'words', 'quoted', 'brought', 'sessionId', 'sessionTitle', 'ownerId', 'how', 'why', 'detail', 'way', 'afterSeq', 'answer', 'steps', 'took', 'toName', 'threadMade', 'orcaChat', 'replyId', 'cardId', 'until', 'linkNo', 'tieId', 'isAllowed', 'queuedAs']
}
const TABLES = { bots: 'feishu_bots', places: 'feishu_bot_places', asks: 'feishu_bot_asks' }
const YES_OR_NO = new Set(['isOn', 'tellsOff', 'isExternal', 'hasTopics', 'follows', 'canAct', 'actAll', 'outsideOk', 'isOwnApp', 'isAllowed'])
const columnOf = (name) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
const listed = (table) => ROWS[table].map((name) => `${columnOf(name)} AS ${name}`).join(', ')
const written = (value) => (typeof value === 'boolean' ? Number(value) : value)
/** A place with whoever answers there: `t`, chosen for just this one, else `d`, who answers for the bot. The numbers of the two are never the same. */
const PLACES = `SELECT ${ROWS.places.map((name) => `p.${columnOf(name)} AS ${name}`).join(', ')}, coalesce(t.id, -d.id) AS tieId, t.id IS NULL AND d.id IS NOT NULL AS follows,
  iif(t.id IS NULL, d.session_id, t.session_id) AS sessionId, iif(t.id IS NULL, d.session_title, t.session_title) AS sessionTitle, iif(t.id IS NULL, d.session_owner, t.session_owner) AS sessionOwner,
  iif(t.id IS NULL, d.tied_by, t.tied_by) AS tiedBy
  FROM feishu_bot_places p LEFT JOIN feishu_bot_bound d ON d.bot_id = p.bot_id LEFT JOIN feishu_bot_ties t ON`
const TIED = '(SELECT id FROM feishu_bot_ties WHERE place_id = p.id AND thread_id = ?)'

const BOUND = 'id, bot_id AS botId, session_id AS sessionId, session_title AS sessionTitle, session_owner AS sessionOwner, tied_by AS tiedBy'

const DAY = 86_400_000
/** How long an answer is known, so that somebody can quote it; and that something was heard. */
const [ASKS_KEPT, HEARD_KEPT] = [30 * DAY, 2 * DAY]
/** What still waits for somebody, or for an answer. */
export const OPEN = ['no', 'held', 'line', 'sending', 'going', 'unsent']
const IS_OVER = `how NOT IN (${OPEN.map((how) => `'${how}'`).join()})`
/** What is in a session itself, or may be: the answer is looked for behind `after_seq` there. */
const IN_SESSION = `way = 'session' AND after_seq > 0 AND how IN ('sending', 'going', 'unsure')`
/** The sessions that answer somewhere, or that a question is with. */
const ANSWERING = `SELECT session_id FROM feishu_bot_ties UNION SELECT session_id FROM feishu_bot_bound UNION SELECT session_id FROM feishu_bot_asks WHERE session_id IS NOT NULL AND (how = 'unsure' OR NOT (${IS_OVER}))`

/** So many cards are known of one chat. */
const MOST_CARDS = 10
/** What a table of an older version of this server does not have yet. What was asked before this one is counted as read. */
const added = () => [['feishu_bot_places', 'seen_at', `INTEGER NOT NULL DEFAULT ${now()}`], ['feishu_bot_ties', 'asks_first', 'INTEGER NOT NULL DEFAULT 0'], ['feishu_bot_ties', 'open_to', 'TEXT'], ['feishu_bot_places', 'can_act', 'INTEGER'], ['feishu_bot_places', 'act_all', 'INTEGER NOT NULL DEFAULT 0'], ['feishu_bot_places', 'act_by', 'TEXT'], ['feishu_bot_places', 'outside_ok', 'INTEGER NOT NULL DEFAULT 0'], ['feishu_bot_places', 'left_at', 'INTEGER'], ['feishu_bot_places', 'head_at', 'INTEGER'], ['feishu_bots', 'company', 'TEXT'], ['feishu_bot_people', 'is_outside', 'INTEGER NOT NULL DEFAULT 0'], ['feishu_bot_people', 'cards', 'TEXT'], ['feishu_bot_asks', 'detail', `TEXT NOT NULL DEFAULT ''`]]

/** @param {import('../../store.mjs').Store} store @param {() => void} [onChange] hears that somebody may see something new: of a bot, a place, or a question */
export function createRecords(store, onChange = () => {}) {
  const { get, all, run, together } = store.tables(SCHEMA)
  for (const [table, column, type] of added()) if (!get('SELECT 1 FROM pragma_table_info(?) WHERE name = ?', table, column)) run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  // A server of before told it anew each time that it was started: whom it told has it among what waits for them.
  if (get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'inbox'`)) run(`INSERT OR IGNORE INTO feishu_bot_told_taken SELECT user_id, substr(key, -36) FROM inbox WHERE key LIKE 'feishu taken %'`)
  // A server of before had everybody read what the session is called, in groups and in private, without its owner having said so. Whoever wrote something else over the answers has said so.
  run(`UPDATE feishu_bot_places SET head = '' WHERE head = '{会话名}' AND head_at IS NULL AND NOT (kind = 'own' AND user_id IS (SELECT made_by FROM feishu_bots WHERE id = bot_id))`)
  // A server of before kept what was to be brought once the computer is there: whoever asked sends it once more.
  run(`UPDATE feishu_bot_asks SET how = 'off' WHERE how IN ('later', 'stale')`)
  // A server of before wrote down what a session is called that is only on its owner's computer: that is theirs alone.
  run(`UPDATE feishu_bot_sessions SET title = '' WHERE title <> ''`)
  for (const table of ['feishu_bot_ties', 'feishu_bot_asks']) run(`UPDATE ${table} SET session_title = '' WHERE session_id LIKE 'here:%' AND session_title <> ''`)
  // Nor does it stand here once a session is not shared any more. Those of the server have no word before their number.
  for (const table of ['feishu_bot_ties', 'feishu_bot_bound', 'feishu_bot_asks']) {
    for (const { id } of all(`SELECT DISTINCT session_id AS id FROM ${table} WHERE session_title <> '' AND session_id NOT LIKE '%:%'`)) if (!store.isShared({ id })) run(`UPDATE ${table} SET session_title = '' WHERE session_id = ?`, id)
  }
  run(`UPDATE feishu_bot_approvals SET title = '', what = '' WHERE title <> '' OR what <> ''`) // nobody is asked in Feishu any more to allow something
  const read = (row) => row && Object.fromEntries(Object.entries(row).map(([name, value]) => [name, YES_OR_NO.has(name) && value !== null ? value === 1 : value]))
  const find = (table, rest, ...params) => all(`SELECT ${listed(table)} FROM ${TABLES[table]} ${rest}`, ...params).map(read)
  const places = (rest, ...params) => all(`${PLACES} t.place_id = p.id AND t.thread_id = '' ${rest}`, ...params).map(read)
  const one = (table) => (id) => (table === 'places' ? places('WHERE p.id = ?', id) : find(table, 'WHERE id = ?', id))[0]

  function add(table, row) {
    const names = ROWS[table].filter((name) => row[name] !== undefined)
    run(`INSERT INTO ${TABLES[table]} (${names.map(columnOf).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, ...names.map((name) => written(row[name])))
    onChange()
    return one(table)(row.id)
  }
  /** Only what is named in `part` becomes another. @returns the row as it is now */
  function cardsFor(botId, openId) {
    return JSON.parse(get('SELECT cards FROM feishu_bot_people WHERE bot_id = ? AND open_id = ?', botId, openId)?.cards ?? '[]')
  }

  /** Everything in a session has one number here, and on its owner's computer another one: there it is the how manieth it is. What is looked for goes on being looked for behind the same thing. @param {(number: number) => number} other */
  function renumber(sessionId, other) {
    for (const { id, number } of all(`SELECT id, after_seq AS number FROM feishu_bot_asks WHERE session_id = ? AND ${IN_SESSION}`, sessionId)) run('UPDATE feishu_bot_asks SET after_seq = ? WHERE id = ?', other(number), id)
  }

  function change(table, id, part) {
    const names = ROWS[table].filter((name) => part[name] !== undefined)
    if (names.length > 0) run(`UPDATE ${TABLES[table]} SET ${names.map((name) => `${columnOf(name)} = ?`).join(', ')} WHERE id = ?`, ...names.map((name) => written(part[name])), id)
    onChange()
    return one(table)(id)
  }

  return {
    together,

    bot: one('bots'), addBot: (row) => add('bots', { id: randomUUID(), madeAt: now(), ...row }), changeBot: (id, part) => change('bots', id, part),
    bots: () => find('bots', 'ORDER BY made_at'),
    botOfApp: (appId) => find('bots', 'WHERE app_id = ?', appId)[0],
    /** Kept apart from the rest, as it is large. `from`: the address that it was fetched from. */
    pictureOf: (id) => get('SELECT picture, picture_from AS "from" FROM feishu_bots WHERE id = ?', id),
    keepPicture(id, picture, from) {
      run('UPDATE feishu_bots SET picture = ?, picture_from = ? WHERE id = ?', picture, from, id)
      onChange()
    },
    dropBot(id) {
      together(() => {
        run('DELETE FROM feishu_bot_heard WHERE bot_id = ? AND event IS NOT NULL', id)
        run('DELETE FROM feishu_bots WHERE id = ?', id)
      })
    },

    place: one('places'), addPlace: (row) => add('places', { id: randomUUID(), madeAt: now(), ...row }), changePlace: (id, part) => change('places', id, part),
    /** Groups first, in the order in which the bot came into them. */
    placesOf: (botId) => places(`WHERE p.bot_id = ? ORDER BY p.kind = 'own', p.made_at`, botId),
    allPlaces: () => places(''),
    group: (botId, chatId) => places(`WHERE p.kind = 'group' AND p.bot_id = ? AND p.chat_id = ?`, botId, chatId)[0],
    ownOfUser: (botId, userId) => places(`WHERE p.kind = 'own' AND p.bot_id = ? AND p.user_id = ?`, botId, userId)[0],
    ownOfPerson: (botId, openId) => places(`WHERE p.kind = 'own' AND p.bot_id = ? AND p.open_id = ?`, botId, openId)[0],
    /** A place as it is for one topic: with whoever answers in that, and where nobody was chosen for it, in the whole place. */
    placeIn: (id, threadId) => all(`${PLACES} t.id = coalesce(${TIED}, ${TIED}) WHERE p.id = ?`, threadId ?? '', '', id).map(read)[0],
    dropPlace: (id) => run('DELETE FROM feishu_bot_places WHERE id = ?', id),

    /** From now on, this one answers in a place, or in one topic of it, and whoever did before does not. @param {{ sessionId: string, sessionTitle: string | null, sessionOwner: string | null, tiedBy: string | null }} who */
    tie(placeId, threadId, { sessionId, sessionTitle, sessionOwner, tiedBy }) {
      run('INSERT OR REPLACE INTO feishu_bot_ties (place_id, thread_id, session_id, session_title, session_owner, tied_by) VALUES (?, ?, ?, ?, ?, ?)', placeId, threadId ?? '', sessionId, sessionTitle, sessionOwner, tiedBy)
      onChange()
    },
    untie(placeId, threadId = null) {
      run('DELETE FROM feishu_bot_ties WHERE place_id = ? AND thread_id = ?', placeId, threadId ?? '')
      onChange()
    },
    untieAll: (placeId) => run('DELETE FROM feishu_bot_ties WHERE place_id = ?', placeId),
    tieRow: (placeId, threadId = null) => get('SELECT * FROM feishu_bot_ties WHERE place_id = ? AND thread_id = ?', placeId, threadId ?? ''),
    /** As it was, with its number: what still waits by it goes on. @param {string} placeId @param {object | undefined} row as `tieRow` gave it; none where nobody answered */
    putBack(placeId, row) {
      run(`DELETE FROM feishu_bot_ties WHERE place_id = ? AND thread_id = ''`, placeId)
      if (row) run(`INSERT INTO feishu_bot_ties (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row))
      onChange()
    },
    /** What this server calls a session that this person shares, by what it is called on their computer; undefined for any other: its own table, only read. */
    sharedAs(ownerId, sourceId) {
      const session = get('SELECT id FROM sessions WHERE owner_id = ? AND source_id = ?', ownerId, sourceId)
      return store.isShared(session) ? session.id : undefined
    },
    /** Those that answer somewhere and that this server has something of. */
    tiedHere: () => all(`SELECT id, owner_id AS ownerId, host_id AS hostId, source_id AS sourceId FROM sessions WHERE id IN (${ANSWERING})`),
    /** A session that is only on its owner's computer. @param {string} before what its key begins with @returns {string} its key, the same one each time */
    keepHere(before, { ownerId, hostId, sourceId }) {
      run('INSERT INTO feishu_bot_sessions (key, owner_id, host_id, source_id) VALUES (?, ?, ?, ?) ON CONFLICT (owner_id, source_id) DO UPDATE SET host_id = excluded.host_id', `${before}${randomUUID()}`, ownerId, hostId, sourceId)
      return get('SELECT key FROM feishu_bot_sessions WHERE owner_id = ? AND source_id = ?', ownerId, sourceId).key
    },
    /**
     * A session that is only on its owner's computer goes by another name there, as its chat was rewound. What is worked on there goes on by the
     * numbers that it has: what was said before stands in the new file as it stood in the other one.
     * @returns {string | null} its key; null for one that is not noted here, or where the one that it is by now is noted for itself
     */
    goesOnIn({ ownerId, hostId, before, now }) {
      const { key } = get('SELECT key FROM feishu_bot_sessions WHERE owner_id = ? AND host_id = ? AND source_id = ?', ownerId, hostId, before) ?? {}
      if (!key || get('SELECT 1 FROM feishu_bot_sessions WHERE owner_id = ? AND source_id = ?', ownerId, now)) return null
      run('UPDATE feishu_bot_sessions SET source_id = ? WHERE key = ?', now, key)
      onChange()
      return key
    },
    here: (key) => get('SELECT key, owner_id AS ownerId, host_id AS hostId, source_id AS sourceId FROM feishu_bot_sessions WHERE key = ?', key),
    /** Those of this person's that answer somewhere. */
    heresOf: (ownerId) => all('SELECT key FROM feishu_bot_sessions s WHERE owner_id = ? AND (EXISTS (SELECT 1 FROM feishu_bot_ties WHERE session_id = s.key) OR EXISTS (SELECT 1 FROM feishu_bot_bound WHERE session_id = s.key))', ownerId).map(({ key }) => key),
    /** What this person's are called on their computer, wherever they answer. */
    namesHere: (ownerId) => all('SELECT source_id AS sourceId FROM feishu_bot_sessions WHERE owner_id = ?', ownerId).map(({ sourceId }) => sourceId),
    /** Some of them are shared by now: wherever one is noted, it is that session from here on, and what waits for it or is worked on there goes on. */
    joinShared() {
      const both = all('SELECT h.key, s.id FROM feishu_bot_sessions h JOIN sessions s ON s.owner_id = h.owner_id AND s.source_id = h.source_id').filter(({ id }) => store.isShared({ id }))
      for (const { key, id } of both) together(() => {
        renumber(key, (nth) => get('SELECT coalesce(max(seq), 0) AS seq FROM (SELECT seq FROM items WHERE session_id = ? ORDER BY seq LIMIT ?)', id, nth).seq)
        run('UPDATE feishu_bot_ties SET session_id = ? WHERE session_id = ?', id, key)
        run('UPDATE feishu_bot_bound SET session_id = ? WHERE session_id = ?', id, key)
        run('UPDATE feishu_bot_asks SET session_id = ? WHERE session_id = ?', id, key)
        run('UPDATE feishu_bot_said SET session_id = ? WHERE session_id = ?', id, key)
        run('DELETE FROM feishu_bot_sessions WHERE key = ?', key)
      })
      if (both.length > 0) onChange()
    },

    /** A session goes away from this server, as its owner does not share it any more: where it answers it goes on, as one that is only on their computer, and so does what waits for it or is worked on there. What was said in it is still here now. */
    leavesServer(before, { id, ...at }) {
      run(`UPDATE feishu_bot_asks SET session_title = '' WHERE session_id = ? AND session_title <> ''`, id)
      if (!get(`SELECT 1 WHERE ? IN (${ANSWERING})`, id)) return
      const key = this.keepHere(before, at)
      for (const table of ['feishu_bot_ties', 'feishu_bot_bound']) run(`UPDATE ${table} SET session_id = ?, session_title = '' WHERE session_id = ?`, key, id)
      renumber(id, (seq) => get('SELECT count(*) AS nth FROM items WHERE session_id = ? AND seq <= ?', id, seq).nth)
      run('UPDATE feishu_bot_asks SET session_id = ? WHERE session_id = ?', key, id)
      run('UPDATE feishu_bot_said SET session_id = ? WHERE session_id = ?', key, id)
      onChange()
    },
    /** What was asked and answered in a place goes with whoever answered there. */
    forgetAsked(placeId) {
      run(`DELETE FROM feishu_bot_asks WHERE place_id = ? AND ${IS_OVER}`, placeId)
      onChange()
    },

    /** Whom the owner has named there, who may have the agent do something. */
    actorsOf: (placeId) => all('SELECT open_id AS openId, name FROM feishu_bot_actors WHERE place_id = ? ORDER BY name', placeId),
    isActor: (placeId, openId) => get('SELECT 1 FROM feishu_bot_actors WHERE place_id = ? AND open_id = ?', placeId, openId) !== undefined,
    /** @param {{ openId: string, name: string }[]} people all of them, from now on */
    addActor(placeId, { openId, name }) {
      run('INSERT INTO feishu_bot_actors VALUES (?, ?, ?) ON CONFLICT DO NOTHING', placeId, openId, name)
      run('DELETE FROM feishu_bot_unnamed WHERE place_id = ? AND open_id = ?', placeId, openId)
    },
    dropActor: (placeId, openId) => run('DELETE FROM feishu_bot_actors WHERE place_id = ? AND open_id = ?', placeId, openId),
    /** Who may not have it do something there any more, as somebody was removed from the team whom nobody could tell from them: until its owner has read that. `removed`: who that was. */
    unnamedIn: (placeId) => all('SELECT open_id AS openId, name, removed FROM feishu_bot_unnamed WHERE place_id = ? ORDER BY name, open_id', placeId),
    forgetUnnamed: (placeId) => run('DELETE FROM feishu_bot_unnamed WHERE place_id = ?', placeId),
    setActors(placeId, people) {
      together(() => {
        run('DELETE FROM feishu_bot_actors WHERE place_id = ?', placeId)
        for (const { openId, name } of people) run('INSERT INTO feishu_bot_actors VALUES (?, ?, ?) ON CONFLICT DO NOTHING', placeId, openId, name)
      })
      onChange()
    },

    /** Who answers for a bot, wherever nobody else was chosen. */
    boundTo: (botId) => get(`SELECT ${BOUND} FROM feishu_bot_bound WHERE bot_id = ?`, botId),
    allBound: () => all(`SELECT ${BOUND} FROM feishu_bot_bound`),
    /** Each time with another number, as for a tie. @param {{ sessionId: string, sessionTitle: string | null, sessionOwner: string | null, tiedBy: string }} who */
    bind(botId, { sessionId, sessionTitle, sessionOwner, tiedBy }) {
      run('INSERT OR REPLACE INTO feishu_bot_bound (bot_id, session_id, session_title, session_owner, tied_by) VALUES (?, ?, ?, ?, ?)', botId, sessionId, sessionTitle, sessionOwner, tiedBy)
      onChange()
    },
    unbind(botId) {
      run('DELETE FROM feishu_bot_bound WHERE bot_id = ?', botId)
      onChange()
    },
    /** As it was, with its number: what still waits by it goes on. @param {object | undefined} row as `boundRow` gave it */
    putBoundBack(botId, row) {
      run('DELETE FROM feishu_bot_bound WHERE bot_id = ?', botId)
      if (row) run(`INSERT INTO feishu_bot_bound (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row))
      onChange()
    },
    boundRow: (botId) => get('SELECT * FROM feishu_bot_bound WHERE bot_id = ?', botId),

    ask: one('asks'), addAsk: (row) => add('asks', { id: randomUUID(), at: now(), ...row }), changeAsk: (id, part) => change('asks', id, part),
    /** The newest first. */
    asksOf: (botId, limit) => find('asks', 'WHERE bot_id = ? ORDER BY at DESC, rowid DESC LIMIT ?', botId, limit),
    asksIn: (placeId, limit) => find('asks', 'WHERE place_id = ? ORDER BY at DESC, rowid DESC LIMIT ?', placeId, limit),
    /** Those since then that nobody has answered, or of which nobody knows it, the newest first; and nothing of what was asked. */
    notAnswered: (botId, since) => all(`SELECT at, how, why FROM feishu_bot_asks WHERE bot_id = ? AND at >= ? AND how IN ('failed', 'unsure', 'off') ORDER BY at DESC, rowid DESC`, botId, since),
    /** The last question of each place, by its id. @returns {Map<string, Ask>} */
    lastAsks: (botId) => new Map(find('asks', 'WHERE rowid IN (SELECT rowid FROM (SELECT rowid, row_number() OVER (PARTITION BY place_id ORDER BY at DESC, rowid DESC) AS nth FROM feishu_bot_asks WHERE bot_id = ?) WHERE nth = 1)', botId).map((ask) => [ask.placeId, ask])),
    /** How many others have asked in each place since the owner of the bot looked there last. */
    unseen: (botId, ownerId) => new Map(all('SELECT p.id, count(*) AS count FROM feishu_bot_asks a JOIN feishu_bot_places p ON p.id = a.place_id WHERE a.bot_id = ? AND a.at > p.seen_at AND a.user_id IS NOT ? GROUP BY p.id', botId, ownerId).map(({ id, count }) => [id, count])),
    asksThat: (...hows) => find('asks', 'WHERE how IN (SELECT value FROM json_each(?)) ORDER BY at, rowid', JSON.stringify(hows)),
    /** What was said last in the same place, or the same topic, and was answered, the oldest first. The question whose answer began a topic is in that one, too. */
    lastAnswered: (placeId, sessionId, threadId, limit) => find('asks', `WHERE place_id = ? AND session_id = ? AND (thread_id IS ? OR thread_made = ?) AND how = 'ok' ORDER BY at DESC, rowid DESC LIMIT ?`, placeId, sessionId, threadId, threadId, limit).reverse(),

    /** How many answers of anybody's agent this person had from the bot. */
    answersFor: (botId, openId) => get(`SELECT count(*) AS count FROM feishu_bot_asks WHERE bot_id = ? AND open_id = ? AND how = 'ok'`, botId, openId).count,
    /** Whether the same was quoted to the same session in the same topic before: it knows that. */
    wasQuoted: ({ id, threadId, quoted }, sessionId) => threadId !== null && get(`SELECT 1 FROM feishu_bot_asks WHERE id <> ? AND thread_id = ? AND session_id = ? AND quoted = ? AND how IN ('ok', 'going')`, id, threadId, sessionId, quoted) !== undefined,

    person: (botId, openId) => get('SELECT bot_id AS botId, open_id AS openId, user_id AS userId, how, link_no AS linkNo, name, is_outside AS isOutside FROM feishu_bot_people WHERE bot_id = ? AND open_id = ?', botId, openId),
    /** Whether they are of another company than the bot. */
    noteOutside: (botId, openId, isOutside) => run('INSERT INTO feishu_bot_people (bot_id, open_id, is_outside) VALUES (?, ?, ?) ON CONFLICT (bot_id, open_id) DO UPDATE SET is_outside = excluded.is_outside', botId, openId, Number(isOutside)),
    /** As which people Feishu knows a member of the team, one for each bot that knows them, and `how` that is known: see people.mjs. */
    linksOf: (userId) => all('SELECT bot_id AS botId, open_id AS openId, how, name FROM feishu_bot_people WHERE user_id = ?', userId),
    nameOne: (botId, openId, name) => run('INSERT INTO feishu_bot_people (bot_id, open_id, name) VALUES (?, ?, ?) ON CONFLICT (bot_id, open_id) DO UPDATE SET name = excluded.name', botId, openId, name),
    /** From now on, this person in Feishu is that member of the team, and nobody else is for this bot. That has a number, which is another one after they have signed out in between. @param {'made' | 'agreed' | 'email'} how */
    link(botId, openId, userId, how) {
      together(() => {
        run('UPDATE feishu_bot_people SET user_id = NULL WHERE bot_id = ? AND user_id = ? AND open_id <> ?', botId, userId, openId)
        const { last } = get('SELECT coalesce(max(link_no), 0) AS last FROM feishu_bot_people WHERE bot_id = ?', botId)
        run('INSERT INTO feishu_bot_people (bot_id, open_id, user_id, how, link_no) VALUES (?, ?, ?, ?, ?) ON CONFLICT (bot_id, open_id) DO UPDATE SET link_no = CASE WHEN user_id IS excluded.user_id THEN link_no ELSE excluded.link_no END, user_id = excluded.user_id, how = excluded.how', botId, openId, userId, how, last + 1)
      })
    },
    unlink: (userId) => run('UPDATE feishu_bot_people SET user_id = NULL WHERE user_id = ?', userId),

    /** This person in Feishu has said that they are not that member: an address alone does not connect the two again. */
    noteNotThem: (botId, openId, userId) => run('INSERT INTO feishu_bot_not_them VALUES (?, ?, ?) ON CONFLICT DO NOTHING', botId, openId, userId),
    isNotThem: (botId, openId, userId) => get('SELECT 1 FROM feishu_bot_not_them WHERE bot_id = ? AND open_id = ? AND user_id = ?', botId, openId, userId) !== undefined,
    /** This member was told that another one says that their account in Feishu is theirs: once, whichever bot it was, and however often this server is started anew. */
    noteToldTaken: (userId, byId) => run('INSERT INTO feishu_bot_told_taken VALUES (?, ?) ON CONFLICT DO NOTHING', userId, byId),
    isToldTaken: (userId, byId) => get('SELECT 1 FROM feishu_bot_told_taken WHERE user_id = ? AND by_id = ?', userId, byId) !== undefined,
    /** They have agreed in Feishu themselves after all. */
    dropNotThem: (botId, openId, userId) => run('DELETE FROM feishu_bot_not_them WHERE bot_id = ? AND open_id = ? AND user_id = ?', botId, openId, userId),

    /** Whom an owner had let into a session of theirs from Feishu, to have it do something, before people could be named: see `nameThoseOfBefore` in places.mjs. */
    letInto: (sessionId, botId) => all('SELECT l.open_id AS openId, p.name FROM feishu_bot_let_in l JOIN feishu_bot_people p ON p.bot_id = l.bot_id AND p.open_id = l.open_id WHERE l.session_id = ? AND l.bot_id = ? AND l.only_asks = 0', sessionId, botId),
    /** The members of the team whom a bot knows. */
    knownTo: (botId) => all('SELECT user_id AS userId, open_id AS openId, name FROM feishu_bot_people WHERE bot_id = ? AND user_id IS NOT NULL', botId),

    /** An Orca Bot has a chat of its own for each topic, and for each place that has none. */
    chatFor: (placeId, threadId, answerer) => get('SELECT chat FROM feishu_bot_chats WHERE place_id = ? AND thread_id = ? AND answerer = ?', placeId, threadId ?? '', answerer)?.chat,
    keepChat: (placeId, threadId, answerer, chat) => run('INSERT INTO feishu_bot_chats VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET chat = excluded.chat, at = excluded.at', placeId, threadId ?? '', answerer, chat, now()),

    /** The next question begins another one. */
    dropChat: (placeId, threadId, answerer) => run('DELETE FROM feishu_bot_chats WHERE place_id = ? AND thread_id = ? AND answerer = ?', placeId, threadId ?? '', answerer),

    /** A message of the bot itself. When somebody quotes it, Feishu does not say what is in a card. */
    noteSaid: ({ messageId, botId, askId = null, sessionId = null, text = '' }) => messageId && run('INSERT INTO feishu_bot_said VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', messageId, botId, askId, sessionId, text, now()),
    said: (messageId) => get('SELECT message_id AS messageId, bot_id AS botId, ask_id AS askId, session_id AS sessionId, text FROM feishu_bot_said WHERE message_id = ?', messageId),

    /**
     * All of what somebody wrote, before Feishu is told that it was heard: it does not bring it again after that, whatever becomes of this server.
     * @returns {boolean} whether this is the first time: Feishu can bring the same thing again, also after the server was started anew
     */
    hear: (id, botId, event) => run('INSERT INTO feishu_bot_heard (id, at, bot_id, event) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', id, now(), botId, JSON.stringify(event)).changes > 0,
    /** It is a question by now, or was answered in a word: the words are not kept twice. */
    handled: (id) => run('UPDATE feishu_bot_heard SET event = NULL WHERE id = ?', id),
    unhandled: (botId) => all('SELECT event FROM feishu_bot_heard WHERE bot_id = ? AND event IS NOT NULL ORDER BY at, rowid', botId).map(({ event }) => JSON.parse(event)),

    /** What stands in the chat of this person as that of a member, whom they count as: that they do, and what this member can choose. For the day that it turns out to be somebody else; the last few are enough. */
    noteCard(botId, openId, { chatId, messageId }) {
      run('UPDATE feishu_bot_people SET cards = ? WHERE bot_id = ? AND open_id = ?', JSON.stringify([...cardsFor(botId, openId), { chatId, messageId }].slice(-MOST_CARDS)), botId, openId)
    },
    /** All of these, which are looked after elsewhere from now on. @returns {{ chatId: string, messageId: string }[]} */
    takeCards(botId, openId) {
      const cards = cardsFor(botId, openId)
      run('UPDATE feishu_bot_people SET cards = NULL WHERE bot_id = ? AND open_id = ?', botId, openId)
      return cards
    },
    unlinkOne: (botId, openId) => run('UPDATE feishu_bot_people SET user_id = NULL WHERE bot_id = ? AND open_id = ?', botId, openId),

    /** What a session says, from after a moment on, as far as it is there: the server's own table, only read. */
    itemsAfter: (sessionId, seq, limit) => all('SELECT seq, json FROM items WHERE session_id = ? AND seq > ? ORDER BY seq LIMIT ?', sessionId, seq, limit).map((row) => ({ seq: row.seq, ...JSON.parse(row.json) })),
    lastSeq: (sessionId) => get('SELECT coalesce(max(seq), 0) AS seq FROM items WHERE session_id = ?', sessionId).seq,

    forgetOld() {
      run('DELETE FROM feishu_bot_heard WHERE at < ?', now() - HEARD_KEPT)
      run(`DELETE FROM feishu_bot_asks WHERE at < ? AND ${IS_OVER}`, now() - ASKS_KEPT)
      run('DELETE FROM feishu_bot_said WHERE at < ?', now() - ASKS_KEPT)
      run('DELETE FROM feishu_bot_sessions WHERE NOT EXISTS (SELECT 1 FROM feishu_bot_ties WHERE session_id = key) AND NOT EXISTS (SELECT 1 FROM feishu_bot_asks WHERE session_id = key) AND NOT EXISTS (SELECT 1 FROM feishu_bot_bound WHERE session_id = key)')
    },

    /** Somebody left the team: Feishu's name for them stands for nobody any more. Their own bots are deleted before this. */
    forgetMember(userId) {
      together(() => {
        // They can be in a group in Feishu still where a colleague has named them, or let them in with a server of before. Any of whom nobody
        // here knows who they are can be them: so only those stay named who are known for somebody else.
        const others = `SELECT bot_id, open_id FROM feishu_bot_people WHERE user_id IS NOT NULL AND user_id <> ?`
        const unknown = `NOT IN (SELECT bot_id, open_id FROM feishu_bot_people WHERE user_id IS NOT NULL)`
        const { name } = store.findUser(userId)
        run(`INSERT OR REPLACE INTO feishu_bot_unnamed SELECT a.place_id, a.open_id, a.name, ? FROM feishu_bot_actors a JOIN feishu_bot_places g ON g.id = a.place_id WHERE (g.bot_id, a.open_id) ${unknown}`, name)
        run(`INSERT OR REPLACE INTO feishu_bot_unnamed SELECT id, open_id, '', ? FROM feishu_bot_places WHERE kind = 'own' AND user_id IS NULL AND can_act`, name)
        run(`DELETE FROM feishu_bot_actors WHERE ((SELECT bot_id FROM feishu_bot_places WHERE id = place_id), open_id) NOT IN (${others})`, userId)
        run(`UPDATE feishu_bot_places SET can_act = 0 WHERE kind = 'own' AND user_id IS NULL AND can_act`)
        run(`DELETE FROM feishu_bot_let_in WHERE (bot_id, open_id) NOT IN (${others})`, userId)
        run('UPDATE feishu_bot_people SET user_id = NULL WHERE user_id = ?', userId)
        run('DELETE FROM feishu_bot_not_them WHERE user_id = ?', userId)
        run('DELETE FROM feishu_bot_told_taken WHERE ? IN (user_id, by_id)', userId)
        run('DELETE FROM feishu_bot_sessions WHERE owner_id = ?', userId)
        run('DELETE FROM feishu_bot_bound WHERE tied_by = ?', userId)
        run('DELETE FROM feishu_bot_tells_all WHERE user_id = ?', userId)
        run(`DELETE FROM feishu_bot_places WHERE kind = 'own' AND user_id = ?`, userId)
      })
      onChange()
    }
  }
}
