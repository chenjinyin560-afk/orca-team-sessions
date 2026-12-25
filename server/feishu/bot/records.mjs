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
  CREATE TABLE IF NOT EXISTS feishu_bot_sessions (
    key TEXT PRIMARY KEY, owner_id TEXT NOT NULL, host_id TEXT NOT NULL, source_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', UNIQUE (owner_id, source_id));
  CREATE UNIQUE INDEX IF NOT EXISTS feishu_bot_groups ON feishu_bot_places (bot_id, chat_id) WHERE kind = 'group';
  CREATE UNIQUE INDEX IF NOT EXISTS feishu_bot_members ON feishu_bot_places (bot_id, user_id) WHERE kind = 'own' AND user_id IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS feishu_bot_strangers ON feishu_bot_places (bot_id, open_id) WHERE kind = 'own' AND open_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS feishu_bot_people (bot_id TEXT NOT NULL REFERENCES feishu_bots ON DELETE CASCADE, open_id TEXT NOT NULL, user_id TEXT, how TEXT, link_no INTEGER, name TEXT NOT NULL DEFAULT '', PRIMARY KEY (bot_id, open_id));
  CREATE TABLE IF NOT EXISTS feishu_bot_not_them (bot_id TEXT NOT NULL REFERENCES feishu_bots ON DELETE CASCADE, open_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (bot_id, open_id, user_id));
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
 * @property {string | null} lacks what the app is not allowed to do and should be, as a list in JSON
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
 * @property {boolean} hasTopics false once Feishu has said that a group has none
 * @property {number | null} tieId, sessionId who answers there, in the whole place or in the topic that was asked for (`placeIn`): a session by its id, or what `answerers.mjs` calls another.
 *   Each time that this changes, `tieId` is another number, and never one of before
 * @property {string | null} sessionTitle, sessionOwner as they were when it was tied, for when it is gone
 * @property {string | null} tiedBy
 * @property {string | null} openTo with whom that session was shared when it was tied; null as well where it was the whole team, in a version before this one
 * @property {'thread' | 'quote'} reply
 * @property {'plain' | 'steps' | 'stream'} style
 * @property {string} head
 * @property {string} color
 * @property {boolean} hands whether the agent may do something for whoever asks there, or only answers
 * @property {boolean} asksFirst of a group where a copy answers that can only look: whether the owner is asked about somebody they did not let in; else everybody there gets an answer
 * @property {boolean} strangers the same where the agent can do something: whether the owner is asked; else such a one is told no
 */
/**
 * @typedef {object} Ask one question to a bot, and what became of it
 * @property {string} how
 *   `no`: it waits for the owner of the session to say yes. `held`: for whoever asked to choose a session. `off`: it was not brought, as the
 *   computer is off. `later`: it is to be brought once that is there. `stale`: that took so long that somebody has to say it again.
 *   `line`: it waits behind others. `sending`, `going`: it is on its way; it is in the session, or at a copy of it (`way`), and the answer is not there yet.
 *   `ok`, `ticket`: answered. `unsent`: likewise, but it does not stand in Feishu yet. `left`: not to be answered, `why` says it.
 *   `unsure`: it may be in the session. `failed`: it is not
 * @property {string} detail with `failed`: the very reason, and what can be done about it; for whoever's agent it is
 * @property {number | null} linkNo by which sign-in whoever asked counted as a member then, see `link`; null for anybody else
 * @property {number | null} tieId by which tie it went to whoever answers; null where somebody chose that for this question alone. `openTo`: with whom that session was shared then
 * @property {boolean} isAllowed whoever answers it has said yes to this one
 * @property {boolean} mayAct it was brought to a group's agent as one that may do something for whoever asks there
 * @property {string | null} queuedAs its name in the queue of Orca's chat, while it waits there
 * @property {string | null} back, backBy what somebody who knows better answers in their own name, from when they said so until it stands in Feishu
 * @property {string | null} quoted what they had quoted with it, for whoever answers
 * @property {string | null} brought the words as they were put into the session
 * @property {number | null} afterSeq the last thing in the session when it was brought
 * @property {string | null} toId, toName who is asked when the answer is wrong
 * @property {string | null} threadMade the topic that the answer began; `orcaChat`: the chat of an Orca Bot in which it was answered
 * @property {string | null} replyId the message with the answer; `cardId` as well, if that is one that grows
 */
const ROWS = {
  bots: ['id', 'name', 'appId', 'secret', 'openId', 'madeBy', 'madeAt', 'isOn', 'setup', 'others', 'othersBy', 'tellsOff', 'lacks', 'isOwnApp', 'pressedBy', 'pressedName'],
  places: ['id', 'botId', 'kind', 'chatId', 'userId', 'openId', 'name', 'people', 'isExternal', 'hasTopics', 'reply', 'style', 'head', 'color', 'strangers', 'madeAt'],
  asks: ['id', 'botId', 'placeId', 'chatId', 'messageId', 'threadId', 'openId', 'userId', 'name', 'at', 'words', 'quoted', 'brought', 'sessionId', 'sessionTitle', 'ownerId', 'how', 'why', 'detail', 'way', 'afterSeq', 'answer', 'steps', 'took', 'ticketNo', 'ticketLink', 'toId', 'toName', 'wrong', 'wrongBy', 'wrongDone', 'threadMade', 'orcaChat', 'replyId', 'cardId', 'until', 'linkNo', 'tieId', 'openTo', 'isAllowed', 'mayAct', 'queuedAs', 'back', 'backBy']
}
const TABLES = { bots: 'feishu_bots', places: 'feishu_bot_places', asks: 'feishu_bot_asks' }
const YES_OR_NO = new Set(['isOn', 'tellsOff', 'isExternal', 'hasTopics', 'hands', 'asksFirst', 'strangers', 'wrongDone', 'isOwnApp', 'isAllowed', 'mayAct'])
const columnOf = (name) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
const listed = (table) => ROWS[table].map((name) => `${columnOf(name)} AS ${name}`).join(', ')
const written = (value) => (typeof value === 'boolean' ? Number(value) : value)
/** A place with whoever answers there, `t`. */
const PLACES = `SELECT ${ROWS.places.map((name) => `p.${columnOf(name)} AS ${name}`).join(', ')}, t.id AS tieId, t.session_id AS sessionId, t.session_title AS sessionTitle,
  t.session_owner AS sessionOwner, t.tied_by AS tiedBy, coalesce(t.hands, 0) AS hands, coalesce(t.asks_first, 0) AS asksFirst, t.open_to AS openTo FROM feishu_bot_places p LEFT JOIN feishu_bot_ties t ON`
const TIED = '(SELECT id FROM feishu_bot_ties WHERE place_id = p.id AND thread_id = ?)'

const CARD = 'key, session_id AS sessionId, bot_id AS botId, open_id AS openId, title, what, code, message_id AS messageId, chat_id AS chatId'

const DAY = 86_400_000
/** How long an answer is known, so that somebody can quote it or say that it is wrong; and that something was heard. */
const [ASKS_KEPT, HEARD_KEPT] = [30 * DAY, 2 * DAY]
/** What still waits for somebody, or for an answer. */
export const OPEN = ['no', 'held', 'later', 'line', 'sending', 'going', 'unsent']

/** What a table of an older version of this server does not have yet. */
const ADDED = [['feishu_bot_ties', 'asks_first', 'INTEGER NOT NULL DEFAULT 0'], ['feishu_bot_ties', 'open_to', 'TEXT'], ['feishu_bot_asks', 'detail', `TEXT NOT NULL DEFAULT ''`]]

/** @param {import('../../store.mjs').Store} store @param {() => void} [onChange] hears that somebody may see something new: of a bot, a place, or a question */
export function createRecords(store, onChange = () => {}) {
  const { get, all, run, together } = store.tables(SCHEMA)
  for (const [table, column, type] of ADDED) if (!get('SELECT 1 FROM pragma_table_info(?) WHERE name = ?', table, column)) run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  // A server of before wrote down what a session is called that is only on its owner's computer: that is theirs alone.
  run(`UPDATE feishu_bot_sessions SET title = '' WHERE title <> ''`)
  for (const table of ['feishu_bot_ties', 'feishu_bot_asks']) run(`UPDATE ${table} SET session_title = '' WHERE session_id LIKE 'here:%' AND session_title <> ''`)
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
    placesWith: (sessionId) => places('WHERE t.session_id = ?', sessionId),
    group: (botId, chatId) => places(`WHERE p.kind = 'group' AND p.bot_id = ? AND p.chat_id = ?`, botId, chatId)[0],
    ownOfUser: (botId, userId) => places(`WHERE p.kind = 'own' AND p.bot_id = ? AND p.user_id = ?`, botId, userId)[0],
    ownOfPerson: (botId, openId) => places(`WHERE p.kind = 'own' AND p.bot_id = ? AND p.open_id = ?`, botId, openId)[0],
    /** A place as it is for one topic: with whoever answers in that, and where nobody was chosen for it, in the whole place. */
    placeIn: (id, threadId) => all(`${PLACES} t.id = coalesce(${TIED}, ${TIED}) WHERE p.id = ?`, threadId ?? '', '', id).map(read)[0],
    dropPlace: (id) => run('DELETE FROM feishu_bot_places WHERE id = ?', id),

    /** From now on, this one answers in a place, or in one topic of it, and whoever did before does not. @param {{ sessionId: string, sessionTitle: string | null, sessionOwner: string | null, tiedBy: string | null, openTo?: string | null, hands?: boolean, asksFirst?: boolean }} who */
    tie(placeId, threadId, { sessionId, sessionTitle, sessionOwner, tiedBy, openTo = null, hands = false, asksFirst = false }) {
      run('INSERT OR REPLACE INTO feishu_bot_ties (place_id, thread_id, session_id, session_title, session_owner, tied_by, open_to, hands, asks_first) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', placeId, threadId ?? '', sessionId, sessionTitle, sessionOwner, tiedBy, openTo, Number(hands), Number(asksFirst))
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
    /** What its owner has said about whoever answers in the whole place. @param {{ hands?: boolean, asksFirst?: boolean }} said */
    changeTie(placeId, { hands = null, asksFirst = null }) {
      run(`UPDATE feishu_bot_ties SET hands = coalesce(?, hands), asks_first = coalesce(?, asks_first) WHERE place_id = ? AND thread_id = ''`, written(hands), written(asksFirst), placeId)
      onChange()
    },

    /** What this server calls a session of this person's, by what it is called on their computer; undefined for one that it does not have: its own table, only read. */
    sharedAs: (ownerId, sourceId) => get('SELECT id FROM sessions WHERE owner_id = ? AND source_id = ?', ownerId, sourceId)?.id,
    /** A session that is only on its owner's computer. @param {string} before what its key begins with @returns {string} its key, the same one each time */
    keepHere(before, { ownerId, hostId, sourceId }) {
      run('INSERT INTO feishu_bot_sessions (key, owner_id, host_id, source_id) VALUES (?, ?, ?, ?) ON CONFLICT (owner_id, source_id) DO UPDATE SET host_id = excluded.host_id', `${before}${randomUUID()}`, ownerId, hostId, sourceId)
      return get('SELECT key FROM feishu_bot_sessions WHERE owner_id = ? AND source_id = ?', ownerId, sourceId).key
    },
    here: (key) => get('SELECT key, owner_id AS ownerId, host_id AS hostId, source_id AS sourceId FROM feishu_bot_sessions WHERE key = ?', key),
    /** Those of this person's that answer in a group. */
    heresOf: (ownerId) => all(`SELECT key FROM feishu_bot_sessions s WHERE owner_id = ? AND EXISTS (SELECT 1 FROM feishu_bot_ties t JOIN feishu_bot_places p ON p.id = t.place_id WHERE t.session_id = s.key AND p.kind = 'group')`, ownerId).map(({ key }) => key),
    /** What this person's are called on their computer, wherever they answer. */
    namesHere: (ownerId) => all('SELECT source_id AS sourceId FROM feishu_bot_sessions WHERE owner_id = ?', ownerId).map(({ sourceId }) => sourceId),
    /** Some of them are shared by now: wherever one is noted, it is that session from here on, and what waits for it goes on. */
    joinShared() {
      const both = all('SELECT h.key, s.id, s.visibility FROM feishu_bot_sessions h JOIN sessions s ON s.owner_id = h.owner_id AND s.source_id = h.source_id')
      for (const { key, id, visibility } of both) together(() => {
        run('UPDATE feishu_bot_ties SET session_id = ?, open_to = ? WHERE session_id = ?', id, visibility, key)
        run('UPDATE feishu_bot_asks SET session_id = ?, open_to = ? WHERE session_id = ?', id, visibility, key)
        run('UPDATE OR IGNORE feishu_bot_let_in SET session_id = ? WHERE session_id = ?', id, key)
        run('UPDATE feishu_bot_said SET session_id = ? WHERE session_id = ?', id, key)
        run('UPDATE feishu_bots SET others = ? WHERE others = ?', id, key)
        run('DELETE FROM feishu_bot_sessions WHERE key = ?', key)
      })
      if (both.length > 0) onChange()
    },

    ask: one('asks'), addAsk: (row) => add('asks', { id: randomUUID(), at: now(), ...row }), changeAsk: (id, part) => change('asks', id, part),
    /** The newest first. */
    asksOf: (botId, limit) => find('asks', 'WHERE bot_id = ? ORDER BY at DESC, rowid DESC LIMIT ?', botId, limit),
    asksIn: (placeId, limit) => find('asks', 'WHERE place_id = ? ORDER BY at DESC, rowid DESC LIMIT ?', placeId, limit),
    /** What somebody answers in their own name, and what does not stand in Feishu yet. */
    asksWithBack: () => find('asks', 'WHERE back IS NOT NULL AND wrong_done = 0'),
    asksThat: (...hows) => find('asks', 'WHERE how IN (SELECT value FROM json_each(?)) ORDER BY at, rowid', JSON.stringify(hows)),
    /** Whose answer somebody said is wrong, and who has not done anything about it yet. */
    wrongFor: (userId) => find('asks', 'WHERE wrong IS NOT NULL AND wrong_done = 0 AND to_id = ? ORDER BY at DESC', userId),
    /** What was said last in the same place, or the same topic, and was answered, the oldest first. The question whose answer began a topic is in that one, too. */
    lastAnswered: (placeId, sessionId, threadId, limit) => find('asks', `WHERE place_id = ? AND session_id = ? AND (thread_id IS ? OR thread_made = ?) AND how = 'ok' ORDER BY at DESC, rowid DESC LIMIT ?`, placeId, sessionId, threadId, threadId, limit).reverse(),

    /** How many answers of anybody's agent this person had from the bot. */
    answersFor: (botId, openId) => get(`SELECT count(*) AS count FROM feishu_bot_asks WHERE bot_id = ? AND open_id = ? AND how = 'ok'`, botId, openId).count,
    /** Whether the same was quoted to the same session in the same topic before: it knows that. */
    wasQuoted: ({ id, threadId, quoted }, sessionId) => threadId !== null && get(`SELECT 1 FROM feishu_bot_asks WHERE id <> ? AND thread_id = ? AND session_id = ? AND quoted = ? AND how IN ('ok', 'going')`, id, threadId, sessionId, quoted) !== undefined,

    person: (botId, openId) => get('SELECT bot_id AS botId, open_id AS openId, user_id AS userId, how, link_no AS linkNo, name FROM feishu_bot_people WHERE bot_id = ? AND open_id = ?', botId, openId),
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
    /** They have agreed in Feishu themselves after all. */
    dropNotThem: (botId, openId, userId) => run('DELETE FROM feishu_bot_not_them WHERE bot_id = ? AND open_id = ? AND user_id = ?', botId, openId, userId),

    /**
     * Somebody who may not write into this session may ask it, as its owner has said. `onlyAsks`: that was said where it only answers. It lets
     * nobody have it do something; and saying it once more takes back nothing that was allowed before.
     */
    letIn: (sessionId, botId, openId, byId, onlyAsks) => run('INSERT INTO feishu_bot_let_in (session_id, bot_id, open_id, by_id, at, only_asks) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET by_id = excluded.by_id, at = excluded.at, only_asks = min(only_asks, excluded.only_asks)', sessionId, botId, openId, byId, now(), Number(onlyAsks)),
    isLetIn: (sessionId, botId, openId, canAct = false) => get('SELECT 1 FROM feishu_bot_let_in WHERE session_id = ? AND bot_id = ? AND open_id = ? AND only_asks <= ?', sessionId, botId, openId, canAct ? 0 : 1) !== undefined,
    /** Those who may have it do something. */
    letInto: (sessionId) => all('SELECT l.open_id AS openId, p.name FROM feishu_bot_let_in l JOIN feishu_bot_people p ON p.bot_id = l.bot_id AND p.open_id = l.open_id WHERE l.session_id = ? AND l.only_asks = 0', sessionId),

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

    /** The cards that ask an owner to allow a step, as long as it is waited for. The first time all of one is given, then where it is. */
    keepCard({ key, sessionId, botId, openId, title, what, code = null, messageId, chatId = null }) {
      if (messageId) run('UPDATE feishu_bot_approvals SET message_id = ?, chat_id = ? WHERE key = ?', messageId, chatId, key)
      else run('INSERT INTO feishu_bot_approvals (key, session_id, bot_id, open_id, title, what, code) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', key, sessionId, botId, openId, title, what, code)
    },
    cardOut: (key) => get(`SELECT ${CARD} FROM feishu_bot_approvals WHERE key = ?`, key),
    cardsOut: () => all(`SELECT ${CARD} FROM feishu_bot_approvals`),
    /** Whether its owner has this session answer in Feishu: in a group, or in their own chat or a topic of it. */
    answersInFeishu: (sessionId, ownerId) => get(`SELECT 1 FROM feishu_bot_ties t JOIN feishu_bot_places p ON p.id = t.place_id WHERE t.session_id = ? AND (p.kind = 'group' OR p.user_id = ?)`, sessionId, ownerId) !== undefined,
    /** Whether a member wants to be told in Feishu also when any other session of theirs waits for them. */
    tellsAll: (userId) => get('SELECT 1 FROM feishu_bot_tells_all WHERE user_id = ?', userId) !== undefined,
    setTellsAll(userId, isOn) {
      run(isOn ? 'INSERT INTO feishu_bot_tells_all VALUES (?) ON CONFLICT DO NOTHING' : 'DELETE FROM feishu_bot_tells_all WHERE user_id = ?', userId)
      onChange()
    },
    dropCard: (key) => run('DELETE FROM feishu_bot_approvals WHERE key = ?', key),
    /** The members of the team whom a bot knows. */
    linkedMembers: () => all('SELECT DISTINCT user_id AS id FROM feishu_bot_people WHERE user_id IS NOT NULL').map(({ id }) => id),
    unlinkOne: (botId, openId) => run('UPDATE feishu_bot_people SET user_id = NULL WHERE bot_id = ? AND open_id = ?', botId, openId),

    /** The last things in a session, the oldest first: the server's own table, only read. */
    newestItems: (sessionId, limit) => all('SELECT json FROM items WHERE session_id = ? ORDER BY seq DESC LIMIT ?', sessionId, limit).reverse().map(({ json }) => JSON.parse(json)),
    /** What a session says, from after a moment on, as far as it is there: the server's own table, only read. */
    itemsAfter: (sessionId, seq, limit) => all('SELECT seq, json FROM items WHERE session_id = ? AND seq > ? ORDER BY seq LIMIT ?', sessionId, seq, limit).map((row) => ({ seq: row.seq, ...JSON.parse(row.json) })),
    lastSeq: (sessionId) => get('SELECT coalesce(max(seq), 0) AS seq FROM items WHERE session_id = ?', sessionId).seq,

    forgetOld() {
      run('DELETE FROM feishu_bot_heard WHERE at < ?', now() - HEARD_KEPT)
      run(`DELETE FROM feishu_bot_asks WHERE at < ? AND how NOT IN (${OPEN.map((how) => `'${how}'`).join()})`, now() - ASKS_KEPT)
      run('DELETE FROM feishu_bot_said WHERE at < ?', now() - ASKS_KEPT)
      run('DELETE FROM feishu_bot_sessions WHERE NOT EXISTS (SELECT 1 FROM feishu_bot_ties WHERE session_id = key) AND NOT EXISTS (SELECT 1 FROM feishu_bot_asks WHERE session_id = key) AND NOT EXISTS (SELECT 1 FROM feishu_bots WHERE others = key)')
    },

    /** Somebody left the team: Feishu's name for them stands for nobody any more. A bot of theirs is stopped and stays theirs: nobody else gets to see it, and it is there when they come back. */
    forgetMember(userId) {
      together(() => {
        // They can be in a group in Feishu still, where a colleague has let them have an agent do something. Any of whom nobody here knows who they
        // are can be them: so only of those who are known for somebody else it stays. Of the others the owner is asked once more.
        run('DELETE FROM feishu_bot_let_in WHERE (bot_id, open_id) NOT IN (SELECT bot_id, open_id FROM feishu_bot_people WHERE user_id IS NOT NULL AND user_id <> ?)', userId)
        run(`DELETE FROM feishu_bot_ties WHERE place_id IN (SELECT id FROM feishu_bot_places WHERE kind = 'own' AND user_id IS NULL)`) // by that yes alone somebody answers there; else they would hear unasked that the session is gone
        run('UPDATE feishu_bot_people SET user_id = NULL WHERE user_id = ?', userId)
        run('DELETE FROM feishu_bot_not_them WHERE user_id = ?', userId)
        run('DELETE FROM feishu_bot_sessions WHERE owner_id = ?', userId)
        run('DELETE FROM feishu_bot_tells_all WHERE user_id = ?', userId)
        run(`DELETE FROM feishu_bot_places WHERE kind = 'own' AND user_id = ?`, userId)
        run('UPDATE feishu_bots SET is_on = 0, pressed_by = NULL, pressed_name = NULL WHERE made_by = ?', userId)
      })
    }
  }
}
