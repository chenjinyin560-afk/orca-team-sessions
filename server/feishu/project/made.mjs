/**
 * The defects that somebody made for something: a mistake that keeps coming back, or what an agent found. `about` says
 * what for, and of one thing there is one defect, whoever makes it. Another block of the server hears here when such a
 * defect is done or came back: `madeDefects(needs).whenDefect((made) => …)`.
 */
import { now } from '../../clock.mjs'
import { unasked } from '../../unasked.mjs'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS feishu_project_made (about TEXT PRIMARY KEY, number TEXT NOT NULL, space TEXT NOT NULL, iteration TEXT NOT NULL, title TEXT NOT NULL, link TEXT NOT NULL, waits TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users, at INTEGER NOT NULL, stage TEXT NOT NULL DEFAULT 'open');
  CREATE INDEX IF NOT EXISTS feishu_project_made_by_number ON feishu_project_made (number);
`
/** One for each server: every block that asks gets the same. */
const all = new WeakMap()

/**
 * @typedef {object} Made as `Made` of src/feishu/project/protocol.ts
 * @property {string} about @property {string} number @property {string} space @property {string} title @property {string} link @property {string} state
 * @property {'open' | 'again' | 'closed'} stage @property {{ key: string, name: string }[]} waits @property {{ id: string, name: string }} by @property {number} at
 */

/** @param {Pick<import('../../blocks.mjs').Needs, 'store' | 'log'>} needs */
export function madeDefects({ store, log }) {
  if (!all.has(store)) all.set(store, create(store, log))
  return all.get(store)
}

function create(store, log) {
  const { get, all: list, run } = store.tables(SCHEMA)
  /** @type {((made: Made) => void)[]} */
  const listeners = []
  const SELECT = `SELECT m.*, u.name AS userName, d.title AS titleNow, d.state, d.waits AS waitsNow FROM feishu_project_made m JOIN users u ON u.id = m.user_id LEFT JOIN feishu_project_defects d ON d.number = m.number`
  const madeFrom = (row) => ({
    about: row.about, number: row.number, space: row.space, title: row.titleNow ?? row.title, link: row.link, state: row.state ?? '', stage: row.stage,
    waits: JSON.parse(row.waitsNow ?? row.waits), by: { id: row.user_id, name: row.userName }, at: row.at
  })
  return {
    /** @returns {Made | null} */
    madeFor(about) {
      const row = get(`${SELECT} WHERE m.about = ?`, about)
      return row ? madeFrom(row) : null
    },
    /** Of two who make one at the same moment, the first counts. */
    note: (userId, { about, number, space, iteration, title, link, waits }) => run(`INSERT INTO feishu_project_made (about, number, space, iteration, title, link, waits, user_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      about, number, space, iteration, title, link, JSON.stringify(waits), userId, now()),
    /** The iterations in which one of them is still open: they are looked at, though nobody may be told of them. */
    iterations: () => list(`SELECT DISTINCT iteration, space FROM feishu_project_made WHERE stage != 'closed'`),
    /** Each time that one is done, or came back. @param {(made: Made) => void} listener */
    whenDefect: (listener) => { listeners.push(listener) },
    /** A defect was read: whoever it was made for hears when that is something new. */
    seen({ number, isDone, isBack }) {
      const stage = isDone ? 'closed' : isBack ? 'again' : 'open'
      const changed = list(`UPDATE feishu_project_made SET stage = ? WHERE number = ? AND stage != ? RETURNING about`, stage, number, stage)
      if (stage === 'open') return
      // After what this is a part of is written: what somebody else does about it is no part of that, and nobody waits for it.
      for (const { about } of changed) setImmediate(() => listeners.forEach((listener) => unasked(log, () => listener(this.madeFor(about)))))
    }
  }
}
