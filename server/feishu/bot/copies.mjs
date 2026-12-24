/**
 * Answers from a copy of a session that can only look: what a group gets as long as nobody has said that its people may
 * have the agent do something, and what anybody outside the team gets. The session itself does not notice, goes on with its
 * work, and knows nothing of what was asked. The computer that the session is on makes the copy, for one question each
 * time, and throws it away (`host/feishu/read-only.mjs`); how surely it cannot change anything depends on the agent, see
 * `readOnlyWay` in rules.mjs.
 */
import { quotable } from '../../../host/quotable.mjs'
import { SAYS } from './words.mjs'

/** To read all of a long session and look something up takes a while. */
const LIMIT = 6 * 60_000
/** It tries its agent's program once, for that. */
const REACH_LIMIT = 40_000
/** As many of the last questions in the same place as go along: the copy of now does not know what another one said. */
const RECENT = 4
const WORDS = { notStarted: '这条没有送进去', unsure: '不知道答了没有' }
const [MOST_ANSWER, MOST_DETAIL] = [20_000, 1_000]

/** @param {{ live: import('../../live.mjs').Live, records: ReturnType<typeof import('./records.mjs').createRecords> }} server */
export function createCopies({ live, records }) {
  /** The questions that a computer has begun to answer; one after the other there. */
  const begun = new Set()
  return { ask: askCopy, reach, hasBegun: (askId) => begun.has(askId) }

  /** Before somebody connects a session of theirs: whether a copy of it looks things up in its folder, on the computer that it is on. @returns {Promise<{ reads: boolean | null }>} null while that computer does not say it */
  async function reach({ at }) {
    const said = await live.call(`host:${at.hostId}`, 'feishu.reach', { sessionId: at.sourceId }, { timeout: REACH_LIMIT }).catch(() => null)
    return { reads: typeof said?.reads === 'boolean' ? said.reads : null }
  }

  /**
   * @param {object} ask @param {import('./answerers.mjs').Answerer} answerer a session, whether this server has it or not @param {string} name who asks @param {() => void} mayStart throws if it is not to be answered any more
   * @returns {Promise<{ text: string, uses: object[] }>} fails with `offline` when the computer is away, with `old_program` when its program is
   *   from before it could do this, and else with words for whoever asked, and in `detail` with what only the owner reads
   */
  async function askCopy(ask, { key, owner, at }, name, mayStart) {
    const recent = records.lastAnswered(ask.placeId, key, ask.threadId, RECENT).map(({ name: who, words, answer }) => ({ who: quotable(who), words: quotable(words), answer: quotable(answer.slice(0, 1_500)) }))
    try {
      const said = await live.call(`host:${at.hostId}`, 'feishu.answer', { sessionId: at.sourceId, from: name, text: ask.brought, recent }, { timeout: LIMIT, words: WORDS, mayStart: () => { mayStart(); begun.add(ask.id) } })
      if (said?.failed) throw Object.assign(new Error(String(said.failed.message)), { code: 'failed', detail: String(said.failed.detail ?? '').slice(0, MOST_DETAIL) })
      const text = String(said?.text ?? '').trim().slice(0, MOST_ANSWER)
      if (!text) throw Object.assign(new Error(SAYS.noAnswer(owner)), { code: 'failed' })
      return { text, uses: Array.isArray(said.uses) ? said.uses.map(({ name: tool, input }) => ({ name: String(tool), input })) : [] }
    } catch (error) {
      if (/不认识 feishu\.answer/.test(error.message)) throw Object.assign(new Error(`${owner} 电脑上的插件还是旧版，不会只看不改地答。请他更新插件`), { code: 'old_program' })
      throw error
    } finally {
      begun.delete(ask.id)
    }
  }
}
