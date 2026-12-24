/**
 * 照这条查一遍: a session of somebody's does what an entry says, on their computer, and says whether it still holds. That is the best
 * proof there is; and still it only stands beside the entry, until an administrator has pressed. An agent reads what others wrote, and
 * one that was led astray by it would lead those of the whole team astray if it could change what they are given.
 */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { whyNotSafe } from './safe.mjs'
import { DID_IT } from './use.mjs'

const HOUR = 3_600_000
/** A session that was closed, or that forgot to say what came of it. */
const TAKES_AT_MOST = 2 * HOUR

/** @param {{ tables: import('./tables.mjs').Tables, store: import('../store.mjs').Store, entries: ReturnType<typeof import('./entries.mjs').createEntries>, use: ReturnType<typeof import('./use.mjs').createUse> }} parts */
export function createTrials({ tables, store, entries, use }) {

  /** @returns {{ state: 'going' | 'ok' | 'bad', by: string, at: number, why: string, do: string, good: string } | null} `do`, `good`: how the entry should read, as far as the session found out */
  function of(id) {
    const row = tables.get('SELECT state, user_id AS userId, at, json FROM knowledge_trials WHERE entry_id = ?', id)
    if (!row || (row.state === 'going' && now() - row.at > TAKES_AT_MOST)) return null
    return { state: row.state, by: store.findUser(row.userId)?.name ?? '', at: row.at, ...JSON.parse(row.json) }
  }

  function put(id, state, user, more = {}) {
    tables.run(`INSERT INTO knowledge_trials (entry_id, state, user_id, at, json) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (entry_id) DO UPDATE SET state = excluded.state, user_id = excluded.user_id, at = excluded.at, json = excluded.json`, id, state, user.id, now(), JSON.stringify({ why: '', do: '', good: '', ...more }))
  }
  const words = (value, most) => String(value ?? '').trim().slice(0, most)

  const began = (user, id) => void put(entries.one(id).id, 'going', user)

  /** By the word of the session that did it. @returns {string} what its agent is to read */
  function ended(user, id, { holds, why, act, good, sessionId = null }) {
    const entry = entries.one(id)
    if (entry.state === 'no') throw new Refusal(410, 'gone', `#${id} 已经撤下了`)
    // How it should read is put in with one press: so it is looked at like anything else that an agent found.
    const isFit = !whyNotSafe([act, good], { byAgent: true })
    put(entry.id, holds ? 'ok' : 'bad', user, { why: words(why, 300), ...(isFit && { do: words(act, 800), good: words(good, 240) }) })
    use.forgetEmpty(entry.id, user.id) // the same session, now also with what is wrong
    use.vote({ entryId: entry.id, userId: user.id, sessionId, how: holds ? 'useful' : 'wrong', why: `${DID_IT}${words(why, 280) && `：${words(why, 280)}`}` })
    return holds ? `记下了：照 #${id} 做了一遍，还对。` : `记下了：#${id} 不对了，会给管理员看。`
  }

  const forget = (id) => void tables.run('DELETE FROM knowledge_trials WHERE entry_id = ?', id)

  return { of, began, ended, forget }
}
