/**
 * What older servers had stored of sessions that nobody shares, from when they stored some by themselves, or kept a copy when
 * its owner stopped sharing; and what people left behind whom they removed from the team. Now a session is here because somebody
 * in the team shares it, and for no other reason, so these are to go. It can be all that is left of a session, though. So none
 * goes by itself: `clear-stored.mjs` lists them for whoever runs the server, and has those deleted that are named to it, one by
 * one. Nothing of what is asked for is written down.
 *
 * Two kinds stay: those that their owner shared with people who have all left, and those of which that cannot be told.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { now } from './clock.mjs'
import { copyMeanwhile, dropHalf, reading } from './copy-beside.mjs'
import { Refusal } from './http.mjs'
import { listFrom } from './shares.mjs'
import { UNSHARED } from './store.mjs'
import { unasked } from './unasked.mjs'

/** Beside the data: where this server listens, and a word that only it and whoever can read that folder know. */
export const KEY_FILE = 'clear-stored.key'
const DAY = 86_400_000
/** How long a computer is waited for that is asked about a file. */
const ASKS = 15_000
/** The computer itself did not answer, whichever session it was asked about. */
const SILENT = ['offline', 'timeout']
/** What the program on a computer says of a session whose file is not there. */
const NO_FILE = /没有找到这个会话的文件/

/** With whom a session is shared is written down since some moment, of which the first such row is from: of what is older, nobody knows whether its owner ever shared it. */
const SHARED_ONCE = `EXISTS (SELECT 1 FROM deeds d WHERE d.session_id = s.id AND d.kind = 'share')`
const KNOWN_SINCE = `(SELECT min(at) FROM deeds WHERE kind = 'share')`
const STORED = `SELECT s.id, s.owner_id AS ownerId, u.name AS owner, s.host_id AS hostId, s.source_id AS sourceId, u.left_at AS leftAt, NOT ${UNSHARED} AS isShared,
    CASE WHEN u.left_at IS NOT NULL THEN 'leaver' WHEN s.decided_at IS NULL THEN 'never' WHEN s.visibility = 'private' THEN 'stopped' WHEN ${SHARED_ONCE} THEN 'left' WHEN s.created_at >= ${KNOWN_SINCE} THEN 'never' ELSE 'unsure' END AS kind
  FROM sessions s JOIN users u ON u.id = s.owner_id WHERE ${UNSHARED} OR u.left_at IS NOT NULL ORDER BY u.name, s.created_at`
const GOES = ['never', 'stopped', 'leaver']
/** Of each of these sessions, how much of it there is. */
const CONTENT = `SELECT s.id, (SELECT count(*) || ' ' || max(i.seq) FROM items i WHERE i.session_id = s.id) AS content FROM sessions s WHERE s.id IN (SELECT value FROM json_each(?))`
/** What it is called there and where it is typed. */
const numberOf = ({ id }) => id.slice(0, 8)
const hashOf = (words) => createHash('sha256').update(String(words)).digest()

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, remove: (session: object, how?: { why?: string }) => void, recheck: (session: object) => void, log: (line: string) => void }} server `remove`, `recheck`: as when its owner stops sharing it */
export function createStoredBefore({ store, live, remove, recheck, log }) {
  const key = randomBytes(32).toString('hex')
  const file = store.file()
  const keyFile = file && path.join(path.dirname(file), KEY_FILE)
  const tables = store.tables('')
  const stored = () => tables.all(STORED)
  /** The copy that is being made. */
  let copying = null
  unasked(log, () => file && dropHalf(file))
  return {
    routes: [
      ['POST', '/api/stored', { open: true }, async ({ body }) => {
        requireKey(body)
        return {
          stored: (await look(stored())).map((one) => ({
            number: numberOf(one), owner: one.owner, kind: one.kind, file: one.file, goes: GOES.includes(one.kind),
            ...(one.leftAt !== null && { leftDays: Math.floor((now() - one.leftAt) / DAY), isShared: one.isShared === 1 })
          }))
        }
      }],
      ['POST', '/api/stored/delete', { open: true }, async ({ body }) => {
        requireKey(body)
        return clear([...new Set(listFrom(body.numbers).map(String))], body.maybeOnlyCopy === true)
      }]
    ],
    /** @param {{ address: string, port: number }} at */
    listens: ({ address, port }) => unasked(log, () => keyFile && writeFileSync(keyFile, JSON.stringify({ address, port, key }), { mode: 0o600 })),
    async stop() {
      unasked(log, () => keyFile && rmSync(keyFile, { force: true }))
      copying?.stop()
      await copying?.copied.catch(() => {})
    }
  }

  function requireKey({ key: said }) {
    if (!timingSafeEqual(hashOf(said), hashOf(key))) throw new Refusal(403, 'forbidden', '这一步只能在服务器那台机器上运行 clear-stored.mjs 来做')
  }

  /** `file`: `there` on one of its owner's computers; `gone` from the one that it was brought from; else nobody knows. */
  async function look(sessions) {
    const [there, gone] = [new Set(), new Set()]
    const computers = [...new Set(sessions.map(({ ownerId }) => ownerId))].flatMap((ownerId) => store.hostsOf(ownerId).map(({ id }) => ({ id, theirs: sessions.filter((one) => one.ownerId === ownerId) })))
    await Promise.all(computers.map(({ id, theirs }) => ask(id, theirs, there, gone)))
    return sessions.map((one) => ({ ...one, file: there.has(one.id) ? 'there' : gone.has(one.id) ? 'gone' : 'unknown' }))
  }

  /** One after the other: for each of them, a computer goes through all the files that it has. One that is silent is not waited for once more. */
  async function ask(hostId, sessions, there, gone) {
    for (const one of sessions) {
      try {
        await live.call(`host:${hostId}`, 'session.state', { sessionId: one.sourceId }, { timeout: ASKS })
        there.add(one.id)
      } catch ({ code, message }) {
        if (SILENT.includes(code)) return
        if (NO_FILE.test(message) && hostId === one.hostId) gone.add(one.id)
      }
    }
  }

  async function clear(numbers, maybeOnlyCopy) {
    const nothing = (why) => new Refusal(409, 'not_done', `${why}。一个都没有删`)
    const chosen = stored().filter((one) => GOES.includes(one.kind) && numbers.includes(numberOf(one)))
    const others = numbers.filter((number) => chosen.filter((one) => numberOf(one) === number).length !== 1)
    if (numbers.length === 0 || others.length > 0) throw nothing(`对不上能删的编号：${others.join('、') || '没有写'}`)
    const unsure = (await look(chosen)).filter(({ file }) => file !== 'there').map(numberOf)
    if (unsure.length > 0 && !maybeOnlyCopy) throw nothing(`${unsure.join('、')} 的原文件找不到，或者不知道在不在，服务器上这份可能是唯一的一份。真要删，最后加上 --maybe-only-copy`)
    const copy = await copied(nothing)
    // Nothing comes between from here on.
    const changed = changedSince(copy, chosen).map(numberOf)
    if (changed.length > 0) {
      rmSync(copy, { force: true })
      throw nothing(`${changed.join('、')} 刚刚变了`)
    }
    const sessions = chosen.map(({ id }) => store.getSession(id))
    store.inOneStep(() => sessions.forEach((session) => remove(session, { why: '管服务器的人从服务器删除' })))
    sessions.forEach(recheck)
    log(`以前留下的会话，删掉了 ${chosen.length} 个。删以前的全部数据在 ${copy}`)
    return { deleted: chosen.map(numberOf), copy }
  }

  async function copied(nothing) {
    if (copying) throw nothing('别处也在删，正在存备份。等它做完再列一次')
    try {
      copying = copyMeanwhile(file, 'clearing')
      return await copying.copied
    } catch (error) {
      throw nothing(`备份没有存成：${error.message}`)
    } finally {
      copying = null
    }
  }

  /** While all was copied, or computers were asked, its owner can have shared one, or somebody deleted it, or something came to it that is not in the copy. */
  function changedSince(copy, chosen) {
    const ids = JSON.stringify(chosen.map(({ id }) => id))
    const contentsOf = (rows) => new Map(rows.map(({ id, content }) => [id, content]))
    const [had, has] = [reading(copy, (data) => contentsOf(data.prepare(CONTENT).all(ids))), contentsOf(tables.all(CONTENT, ids))]
    const kinds = new Map(stored().map(({ id, kind }) => [id, kind]))
    return chosen.filter(({ id, kind }) => kinds.get(id) !== kind || !had.has(id) || had.get(id) !== has.get(id))
  }
}
